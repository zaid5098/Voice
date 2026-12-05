"""Owner workstation only. Keep all receipts and backups outside the checkout."""
import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import tempfile
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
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
    require(private_file(path.with_suffix(".sha256")).read_text().strip() == digest(private_file(path)),
            "Backup checksum mismatch")
    toc = run("pg_restore", "--list", path)
    for table in ["auth users", "public businesses", "public business_members", "public business_profiles",
                  "public agency_roles", "app_private demo_controls", "supabase_migrations schema_migrations"]:
        require("TABLE DATA " + table + " " in toc, "Backup missing " + table)
    subprocess.run(["pg_restore", "--exit-on-error", "--file=/dev/null", path], check=True)


def create_backup(uri, archive):
    stamp = str(time.time_ns())
    partial = archive.with_name("backup-" + stamp + ".partial")
    # Keep prior verified backups. An incomplete dump is never the current archive.
    subprocess.run(["pg_dump", "-Fc", "--dbname", uri, "--file", partial,
                    *["--schema=" + schema for schema in ("public", "auth", "app_private", "supabase_migrations")]],
                   check=True)
    checksum = partial.with_suffix(".sha256")
    checksum.write_text(digest(partial))
    verify_backup(partial)
    if archive.exists():
        previous = archive.with_stem("pre-upgrade-" + stamp)
        archive.rename(previous)
        archive.with_suffix(".sha256").rename(previous.with_suffix(".sha256"))
    partial.rename(archive)
    checksum.rename(archive.with_suffix(".sha256"))


def private_file(path):
    mode = path.lstat()
    require(stat.S_ISREG(mode.st_mode) and mode.st_uid == os.getuid() and
            stat.S_IMODE(mode.st_mode) == 0o600, "Use an owner-owned regular 0600 file")
    return path


def connection(cfg, passfile, ca):
    ref, role = cfg["project_ref"], cfg["database_role"]
    require(re.fullmatch(r"[a-z]{20}", ref) and re.fullmatch(r"[a-z_][a-z0-9_]*", role), "Invalid project or role")
    host = cfg["database_host"]
    if cfg["database_connection"] == "session":
        require(re.fullmatch(r"aws-[0-9]+-[a-z0-9]+(?:-[a-z0-9]+)+\.pooler\.supabase\.com", host),
                "Use the exact AWS Session pooler hostname from Supabase Connect")
        user = role + "." + ref
    else:
        require(cfg["database_connection"] == "direct" and host == "db." + ref + ".supabase.co",
                "Direct host must match the project")
        user = role
    lines = private_file(passfile).read_text().splitlines()
    require(len(lines) == 1 and lines[0].startswith(f"{host}:5432:postgres:{user}:") and
            bool(lines[0].split(":", 4)[4]), "PGPASSFILE must contain only the exact release target")
    # Eliminate inherited PGHOSTADDR, PGSERVICE and similar overrides.
    for name in list(os.environ):
        if name.startswith("PG") or name.startswith("SUPABASE_"):
            del os.environ[name]
    os.environ["PGPASSFILE"] = str(passfile)
    os.environ["PGSSLROOTCERT"] = str(ca)
    params = urlencode(dict(sslmode="verify-full", sslrootcert=str(ca), connect_timeout=15))
    return f"postgresql://{user}@{host}:5432/postgres?{params}"


def verification(uri):
    snapshot = run("psql", "-XAtq", "--dbname", uri, "-v", "ON_ERROR_STOP=1", "-f", "scripts/release/verify.sql")
    require(re.fullmatch("[a-f0-9]{64}", snapshot), "Database verification did not return a fingerprint")
    return snapshot


def journal(receipt, record, phase):
    record["phase"] = phase
    temporary = receipt.with_suffix(".tmp")
    with temporary.open("w") as stream:
        json.dump(record, stream)
        stream.flush()
        os.fsync(stream.fileno())
    os.replace(temporary, receipt)
    fd = os.open(receipt.parent, os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def published_deploy(site_path, site, url):
    info = netlify(site_path)
    require(info["id"] == site and info["ssl_url"] == url, "Unexpected Netlify target")
    return get_deploy(info["published_deploy"]["id"], site)


def check_locked_site(site_path, site, url):
    deploy = published_deploy(site_path, site, url)
    require(deploy["locked"] is True,
            "Pause auto publishing and verify the current deploy is locked in Netlify")
    return deploy["id"]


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
    parser.add_argument("action", choices=["plan", "backup", "verify-backup", "release", "rollback", "health", "status"])
    parser.add_argument("target", type=Path)
    parser.add_argument("commit")
    parser.add_argument("--run-id", type=int)
    args = parser.parse_args()
    require(not any(name in os.environ for name in ("CODESPACES", "CODESPACE_NAME", "GITHUB_ACTIONS")),
            "Use an owner-managed encrypted release machine. Codespaces is for development and QA.")
    os.umask(0o077)
    root = Path(run("git", "rev-parse", "--show-toplevel")).resolve()
    os.chdir(root)
    path = private_file(args.target.absolute()).resolve()
    require(not path.is_relative_to(root), "Keep the target file outside the checkout")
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
    require(folder.resolve() == folder and folder.stat().st_uid == os.getuid() and
            folder.stat().st_mode & 0o077 == 0, "A private local receipt directory is required")
    archive = folder / "pre-upgrade.dump"
    receipt = folder / "release.json"
    if args.action == "verify-backup":
        verify_backup(archive)
        return
    if args.action == "health":
        health(url, json.loads(receipt.read_text())["index_sha256"])
        return
    site_path = "sites/" + site
    if args.action == "status":
        record = json.loads(private_file(receipt).read_text())
        require(record["site"] == site, "Receipt site mismatch")
        current = published_deploy(site_path, site, url)
        print("Journal phase:", record["phase"], "| current published deploy:", current["id"],
              "| locked:", current["locked"], "| prior deploy:", record["previous"],
              "| uploaded deploy:", record.get("candidate", "unknown"), "| upload title:", record["title"])
        if record.get("candidate"):
            print("Candidate state:", get_deploy(record["candidate"], site)["state"])
        return
    passfile = Path(os.environ["PGPASSFILE"]).absolute()
    ca = Path(os.environ["PGSSLROOTCERT"]).resolve(strict=True)
    require(ca.is_file(), "Supabase CA file required")
    uri = connection(cfg, passfile, ca)
    role = cfg["database_role"]
    require(run("psql", "-XAt", "-d", uri, "-c", "select current_database() || '/' || current_user")
            == "postgres/" + role, "Unexpected database identity")
    require(run("supabase", "--version").splitlines()[-1].strip() == "3.5.0", "Use the locked CLI version")
    versions = [p.name.split("_")[0] for p in sorted(Path("supabase/migrations").glob("*.sql"))]
    pending = history(uri, versions)
    before = verification(uri)
    require(args.action != "release" or not receipt.exists(),
            "An earlier release attempt exists. Run status and reconcile it privately before retrying.")
    if args.action == "backup":
        create_backup(uri, archive)
        return
    current = check_locked_site(site_path, site, url)
    base = cfg["previous_commit"]
    require(re.fullmatch("[a-f0-9]{40}", base), "Identify the verified published commit")
    old_paths = run("git", "ls-tree", "-r", "--name-only", base, "supabase/migrations").splitlines()
    old_versions = [Path(p).name.split("_")[0] for p in old_paths]
    applied_count = len(versions) - len(pending)
    require(old_versions and versions[:len(old_versions)] == old_versions and
            applied_count >= len(old_versions), "Database is behind the rehearsed baseline")
    if args.action == "rollback":
        record = json.loads(receipt.read_text())
        require(record["site"] == site and record.get("candidate") == current and
                cfg["previous_deploy_id"] in (record["previous"], current), "Rollback target mismatch")
        confirm(cfg, sha, "rollback")
        journal(receipt, record, "rolling-back")
        publish_locked(record["previous"], site_path, site, url)
        journal(receipt, record, "rolled-back")
        return
    require(current == cfg["previous_deploy_id"], "Published baseline changed")
    subprocess.run(["supabase", "db", "push", "--dry-run", "--skip-vault", "--remote=" + uri], check=True)
    if args.action == "plan":
        return
    require(run("gh", "api", f"repos/{REPO}/git/ref/heads/main", "--jq", ".object.sha") == sha,
            "Exact reviewed main HEAD required")
    run_id = args.run_id or run("gh", "api",
        f"repos/{REPO}/actions/workflows/ci.yml/runs?branch=main&event=push&status=success&head_sha={sha}",
        "--jq", ".workflow_runs[0].id // empty")
    require(run_id, "Wait for successful Voice CI on this main commit")
    workflow = json.loads(run("gh", "api", f"repos/{REPO}/actions/runs/{run_id}"))
    require(workflow["event"] == "push" and workflow["path"] == ".github/workflows/ci.yml" and
            workflow["head_repository"]["full_name"] == REPO and workflow["head_branch"] == "main" and
            workflow["head_sha"] == sha and workflow["conclusion"] == "success", "Wrong CI run")
    with tempfile.TemporaryDirectory(dir=folder) as tmp:
        subprocess.run(["gh", "run", "download", str(run_id), "-R", REPO, "-n", "voice-site-" + sha,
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
        create_backup(uri, archive)
        require(history(uri, versions) == pending and verification(uri) == before,
                "Database changed before approval completed")
        require(check_locked_site(site_path, site, url) == current, "Site changed before approval completed")
        complete_release(uri, versions, pending, before, site, current, bundle, receipt, url, html_hash, sha)


def get_deploy(deploy_id, site):
    require(re.fullmatch("[a-f0-9]{24}", deploy_id), "Invalid Netlify deploy ID")
    deploy = netlify("deploys/" + deploy_id)
    require(deploy["id"] == deploy_id and deploy["site_id"] == site, "Unexpected Netlify deploy")
    return deploy


def publish_locked(deploy_id, site_path, site, url):
    get_deploy(deploy_id, site)
    # Netlify documents that locking an unpublished deploy publishes it and
    # keeps subsequent deploys unpublished, including for a gated response.
    netlify(f"deploys/{deploy_id}/lock", "POST")
    for _ in range(60):
        deploy = get_deploy(deploy_id, site)
        if deploy.get("locked") and netlify(site_path)["published_deploy"]["id"] == deploy_id:
            require(check_locked_site(site_path, site, url) == deploy_id, "Publication changed")
            return
        time.sleep(5)
    raise SystemExit("Publish and lock unconfirmed. Reconcile using status.")


def complete_release(uri, versions, pending, before, site, current, bundle, receipt, url, html_hash, sha):
    site_path = "sites/" + site
    record = dict(site=site, previous=current, index_sha256=html_hash, title="Voice " + sha,
                  expected_data_sha256=before, pending_migrations=pending)
    journal(receipt, record, "database")
    if pending:
        subprocess.run(["supabase", "db", "push", "--skip-vault", "--remote=" + uri, "--yes"], check=True)
    history(uri, versions, complete=True)
    require(verification(uri) == before, "Business, profile, membership or account data changed")
    require(check_locked_site(site_path, site, url) == current, "Site changed during migration")
    journal(receipt, record, "uploading")
    deploy = netlify(site_path + "/deploys?" + urlencode({"title": record["title"]}), "POST", bundle.read_bytes())
    record["candidate"] = deploy["id"]
    journal(receipt, record, "processing")
    for _ in range(60):
        status = get_deploy(deploy["id"], site)
        require(status["state"] not in {"error", "rejected", "canceled", "cancelled"}, "Deploy failed")
        if status["state"] == "ready":
            break
        time.sleep(5)
    require(status["state"] == "ready", "Deploy processing timed out")
    require(check_locked_site(site_path, site, url) == current, "Upload changed the published deploy")
    journal(receipt, record, "publishing")
    publish_locked(deploy["id"], site_path, site, url)
    health(url, html_hash)
    journal(receipt, record, "complete")


def confirm(cfg, sha, action):
    phrase = f"{action} {cfg['environment']} {cfg['project_ref']} {sha}"
    require(cfg.get("authorized_commit") == sha and sys.stdin.isatty(), "Separate owner authorization required")
    require(input("Type " + phrase + "\n") == phrase, "Cancelled")


if __name__ == "__main__":
    try:
        main()
    except HTTPError as exc:
        sys.exit(f"Remote request failed (HTTP {exc.code}). Check the release journal before retrying.")
    except (URLError, TimeoutError, KeyboardInterrupt):
        sys.exit("Release interrupted or remote response lost. Check the release journal before retrying.")
