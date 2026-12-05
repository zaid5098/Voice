"""Exercise the owner's CLI dry-run/apply sequence only on a disposable CI stack."""
import json
import os
from pathlib import Path
import subprocess
from urllib.parse import urlsplit

status = json.loads(subprocess.check_output(["supabase", "status", "-o", "json"]))
url = urlsplit(status["DB_URL"])
if url.hostname != "127.0.0.1" or url.port != 54322 or not Path.cwd().name.startswith("tmp."):
    raise SystemExit("Disposable local CI directory and loopback database required")
os.umask(0o077)
password_file = Path.cwd() / "local.pgpass"
password_file.write_text(f"{url.hostname}:{url.port}:postgres:{url.username}:{url.password}\n")
os.environ["PGPASSFILE"] = str(password_file)
uri = f"postgresql://{url.username}@127.0.0.1:{url.port}/postgres?sslmode=disable"
version = "99991231235959"
folder = Path("supabase/migrations")
migration = folder / (version + "_fictional_release_probe.sql")
assert not migration.exists()
migration.write_text("select 1;\n")
query = ["docker", "exec", os.environ["VOICE_QA_DB"], "psql", "-U", "postgres", "-XAtc",
         "select version from supabase_migrations.schema_migrations order by version"]
before = subprocess.check_output(query, text=True).splitlines()
paths = sorted(p.name[:14] for p in folder.glob("*.sql"))
assert before == paths[:-1], "Incremental history differs from candidate"
push = ["supabase", "db", "push", "--skip-vault", "--remote=" + uri]
subprocess.run([*push, "--dry-run"], check=True)
assert subprocess.check_output(query, text=True).splitlines() == before, "Dry run changed history"
subprocess.run([*push, "--yes"], check=True)
assert subprocess.check_output(query, text=True).splitlines() == paths, "Approved test push failed"
print("Disposable CLI dry run and approved append verified")
