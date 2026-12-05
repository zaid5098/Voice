"""Package the tested dist with Netlify's static-file routing and header rules."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tomllib
import zipfile

config = tomllib.loads(Path("netlify.toml").read_text())
dist = Path("dist")
out = Path("release-artifact")
out.mkdir(exist_ok=False)
with zipfile.ZipFile(out / "site.zip", "w", zipfile.ZIP_DEFLATED) as bundle:
    for path in sorted(dist.rglob("*")):
        if path.is_file():
            bundle.write(path, path.relative_to(dist))
    bundle.writestr("_redirects", "".join(
        f"{r['from']} {r['to']} {r['status']}\n" for r in config["redirects"]))
    bundle.writestr("_headers", "".join(
        r["for"] + "\n" + "".join(f"  {key}: {value}\n" for key, value in r["values"].items())
        for r in config["headers"]))
key = os.getenv("VITE_SUPABASE_PUBLISHABLE_KEY", "")
(out / "manifest.json").write_text(json.dumps({
    "commit": subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip(),
    "base": os.getenv("COMPATIBILITY_BASE", ""),
    "supabase_url": os.getenv("VITE_SUPABASE_URL", ""),
    "public_key_sha256": hashlib.sha256(key.encode()).hexdigest(),
    "site_sha256": hashlib.sha256((out / "site.zip").read_bytes()).hexdigest()
}, indent=2))
