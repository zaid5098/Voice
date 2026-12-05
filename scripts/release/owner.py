"""Owner workstation only. Keep all receipts and backups outside the checkout."""
import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, Request, build_opener
from uuid import UUID
import zipfile

REPO = "zaid5098/Voice"


def run(*args):
    return subprocess.check_output(args, text=True).strip()


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def request(url, method="GET", data=None, token=None):
    headers = {}
    if token:
        headers["Authorization"] = "Bearer " + token
    if data:
        headers["Content-Type"] = "application/zip"
    req = Request(url, data=data, method=method, headers=headers)
    return build_opener(NoRedirect()).open(req, timeout=60)


def netlify(endpoint, method="GET", data=None):
    with request("https://api.netlify.com/api/v1/" + endpoint, method, data,
                 os.environ["NETLIFY_AUTH_TOKEN"]) as result:
        return json.load(result)


def verify_backup(path):
    require(path.is_file() and path.with_suffix(".sha256").read_text().strip() == digest(path),
            "Backup checksum mismatch")
    toc = run("pg_restore", "--list", path)
    for table in ["auth users", "public businesses", "public business_members",
                  "app_private demo_controls", "supabase_migrations schema_migrations"]:
        require("TABLE DATA " + table + " " in toc, "Backup missing " + table)
    subprocess.run(["pg_restore", "--exit-on-error", "--file=/dev/null", path], check=True)


def history(uri, versions, complete=False):
    recorded = run("psql", "-XAt", "--dbname", uri, "-v", "ON_ERROR_STOP=1", "-c",
                   "select version from supabase_migrations.schema_migrations order by version").splitlines()
    require(recorded and recorded == versions[:len(recorded)], "Target migration history diverged")
    pending = versions[len(recorded):]
    require(not complete or not pending, "Pending migrations remain")
    print("Pending migrations:", ", ".join(pending) or "none", flush=True)
    return pending


def health(url, expected):
    with request(url + "/login") as response:
        require(hashlib.sha256(response.read()).hexdigest() == expected, "Published HTML mismatch")
        require(response.headers.get("X-Frame-Options") == "DENY", "Missing site security header")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["plan", "backup", "verify-backup", "release", "rollback", "health"])
    parser.add_argument("target", type=Path)
    parser.add_argument("commit")
    parser.add_argument("--run-id", type=int)
    args = parser.parse_args()
    os.umask(0o077)
    root = Path(run("git", "rev-parse", "--show-toplevel")).resolve()
    os.chdir(root)
    path = args.target.resolve()
    require(not path.is_relative_to(root) and path.stat().st_mode & 0o077 == 0
            and path.stat().st_uid == os.getuid(), "Use a private owner-controlled target file")
    cfg = json.loads(path.read_text())
    ref, sha = cfg["project_ref"], args.commit
    site = str(UUID(cfg["site_id"]))
    url = cfg["site_url"]
    require(re.fullmatch(r"[a-z]{20}", ref) and re.fullmatch(r"https://[a-z0-9-]+\.netlify\.app", url),
            "Invalid target")
    require(cfg["environment"] in ("staging", "production") and re.fullmatch("[a-f0-9]{40}", sha),
            "Invalid release identity")
    state = Path(cfg["private_state_directory"]).resolve()
    require(not state.is_relative_to(root), "Private state must be outside checkout")
    state.mkdir(mode=0o700, parents=True, exist_ok=True)
    require(state.stat().st_uid == os.getuid() and state.stat().st_mode & 0o077 == 0, "Private state required")
    # All releases use one dedicated owner machine and state directory.
    lock = (state / "release.lock").open("a")
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    require(run("git", "rev-parse", "HEAD") == sha and not run("git", "status", "--porcelain"),
            "Clean checkout of the exact candidate required")
    folder = state / ref / sha
    folder.mkdir(parents=True, exist_ok=True)
    archive = folder / "pre-upgrade.dump"
    receipt = folder / "release.json"
    if args.action == "verify-backup":
        verify_backup(archive)
        return
    if args.action == "health":
        health(url, json.loads(receipt.read_text())["index_sha256"])
        return
    host = "db." + ref + ".supabase.co"
    role = cfg["database_role"]
    require(re.fullmatch(r"[a-z_][a-z0-9_]*", role), "Invalid database role")
    require(os.path.isfile(os.environ["PGSSLROOTCERT"]) and os.path.isfile(os.environ["PGPASSFILE"]),
            "Dedicated owner PostgreSQL credential files required")
    uri = f"postgresql://{role}@{host}:5432/postgres?sslmode=verify-full"
    require(run("psql", "-XAt", "-d", uri, "-c", "select current_database() || '/' || current_user")
            == "postgres/" + role, "Unexpected database identity")
    require(run("supabase", "--version").splitlines()[-1].strip() == "3.5.0", "Use the locked CLI version")
    versions = [p.name.split("_")[0] for p in sorted(Path("supabase/migrations").glob("*.sql"))]
    pending = history(uri, versions)
    verify = ["psql", "-X", "-d", uri, "-v", "ON_ERROR_STOP=1", "-f", "scripts/release/verify.sql"]
    subprocess.run(verify, check=True)
    if args.action == "backup" or args.action == "release":
        if archive.exists() and args.action == "release":
            # Preserve prior attempts. Capture a new snapshot inside the owner's write freeze.
            prior = archive.with_stem("pre-upgrade-" + str(time.time_ns()))
            verify_backup(archive)
            archive.rename(prior)
            archive.with_suffix(".sha256").rename(prior.with_suffix(".sha256"))
        if not archive.exists():
            partial = archive.with_suffix(".partial")
            subprocess.run(["pg_dump", "-Fc", "--dbname", uri, "--file", partial,
                            *["--schema=" + s for s in ("public", "auth", "app_private", "supabase_migrations")]],
                           check=True)
            archive.with_suffix(".sha256").write_text(digest(partial))
            partial.rename(archive)
        verify_backup(archive)
        if args.action == "backup":
            return
    site_path = "sites/" + site
    info = netlify(site_path)
    require(info["id"] == site and info["ssl_url"] == url, "Unexpected Netlify target")
    current = info["published_deploy"]["id"]
    base = cfg["previous_commit"]
    require(re.fullmatch("[a-f0-9]{40}", base), "Identify the verified published commit")
    old_paths = run("git", "ls-tree", "-r", "--name-only", base, "supabase/migrations").splitlines()
    old_versions = [Path(p).name.split("_")[0] for p in old_paths]
    applied_count = len(versions) - len(pending)
    require(old_versions and versions[:len(old_versions)] == old_versions and
            applied_count >= len(old_versions), "Database is behind the rehearsed baseline")
    if args.action == "rollback":
        record = json.loads(receipt.read_text())
        require(record["site"] == site and record["published"] == current and
                record["previous"] == cfg["previous_deploy_id"], "Rollback target mismatch")
        confirm(cfg, sha, "rollback")
        netlify(site_path + "/deploys/" + record["previous"] + "/restore", "POST")
        require(netlify(site_path)["published_deploy"]["id"] == record["previous"], "Verify rollback manually")
        return
    require(current == cfg["previous_deploy_id"], "Published baseline changed")
    subprocess.run(["supabase", "db", "push", "--dry-run", "--skip-vault", "--remote=" + uri], check=True)
    if args.action == "plan":
        return
    require(args.run_id and run("gh", "api", f"repos/{REPO}/git/ref/heads/main", "--jq", ".object.sha") == sha,
            "Exact reviewed main HEAD and successful push run required")
    workflow = json.loads(run("gh", "api", f"repos/{REPO}/actions/runs/{args.run_id}"))
    require(workflow["event"] == "push" and workflow["path"] == ".github/workflows/ci.yml" and
            workflow["head_repository"]["full_name"] == REPO and workflow["head_branch"] == "main" and
            workflow["head_sha"] == sha and workflow["conclusion"] == "success", "Wrong CI run")
    with tempfile.TemporaryDirectory(dir=folder) as tmp:
        subprocess.run(["gh", "run", "download", str(args.run_id), "-R", REPO, "-n", "voice-site-" + sha,
                        "-D", tmp], check=True)
        manifest = json.loads((Path(tmp) / "manifest.json").read_text())
        bundle = Path(tmp) / "site.zip"
        require(manifest["commit"] == sha and manifest["base"] == cfg["previous_commit"] and
                manifest["site_sha256"] == digest(bundle) and
                manifest["supabase_url"] == "https://" + ref + ".supabase.co" and
                manifest["public_key_sha256"] not in {hashlib.sha256(value).hexdigest()
                    for value in (b"", b"sb_publishable_fictional_ci_only")} and
                manifest["public_key_sha256"] == cfg["public_key_sha256"], "Artifact targets different release")
        with zipfile.ZipFile(bundle) as site_zip:
            html_hash = hashlib.sha256(site_zip.read("index.html")).hexdigest()
        confirm(cfg, sha, "release")
        complete_release(uri, versions, pending, verify, site, current, bundle, receipt, url, html_hash)


def complete_release(uri, versions, pending, verify, site, current, bundle, receipt, url, html_hash):
    site_path = "sites/" + site
    if pending:
        subprocess.run(["supabase", "db", "push", "--skip-vault", "--remote=" + uri, "--yes"], check=True)
    history(uri, versions, complete=True)
    subprocess.run(verify, check=True)
    require(netlify(site_path)["published_deploy"]["id"] == current, "Site changed during migration")
    deploy = netlify(site_path + "/deploys", "POST", bundle.read_bytes())
    record = dict(site=site, previous=current, published=deploy["id"], index_sha256=html_hash)
    receipt.write_text(json.dumps(record))
    for _ in range(60):
        status = netlify("deploys/" + deploy["id"])["state"]
        if status == "ready":
            break
        require(status != "error", "Deployment failed; inspect Netlify")
        time.sleep(5)
    require(status == "ready", "Deployment readiness timed out")
    require(netlify(site_path)["published_deploy"]["id"] == deploy["id"], "Publication unconfirmed")
    health(url, html_hash)


def confirm(cfg, sha, action):
    phrase = f"{action} {cfg['environment']} {cfg['project_ref']} {sha}"
    require(cfg.get("authorized_commit") == sha and sys.stdin.isatty(), "Separate owner authorization required")
    require(input("Type " + phrase + "\n") == phrase, "Cancelled")


if __name__ == "__main__":
    try:
        main()
    except HTTPError as exc:
        sys.exit(f"Remote check failed (HTTP {exc.code}); inspect provider status privately")
