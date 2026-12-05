"""Reject edits, removals and out-of-order additions relative to the deployed baseline."""
import re
import subprocess
import sys
from pathlib import Path

base = sys.argv[1]
root = "supabase/migrations/"
old = subprocess.check_output(["git", "ls-tree", "-r", "--name-only", base, root], text=True).splitlines()
current = sorted(str(path) for path in Path(root).iterdir())
if current[:len(old)] != old:
    sys.exit("Migration history changed or a new migration precedes the baseline")
versions = set()
for name in current:
    match = re.fullmatch(root + r"(\d{14})_[a-z0-9_]+\.sql", name)
    if not match or match[1] in versions:
        sys.exit("Invalid or duplicate migration version: " + name)
    versions.add(match[1])
    if name in old and subprocess.check_output(["git", "show", base + ":" + name]) != Path(name).read_bytes():
        sys.exit("Edited migration: " + name)
for name in current[len(old):]:
    print("Pending relative to base:", name)
print(f"{len(old)} immutable migrations checked; {len(current)-len(old)} pending relative to base.")
