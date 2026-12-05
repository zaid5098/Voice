import hashlib
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import owner


class ReleaseGuards(unittest.TestCase):
    def test_only_exact_history_prefix_accepted(self):
        versions = ["001", "002"]
        with patch.object(owner, "run", return_value="001"):
            self.assertEqual(owner.history("local", versions), ["002"])
            with self.assertRaises(SystemExit):
                owner.history("local", versions, complete=True)
        for history in ["", "002", "001\n999"]:
            with patch.object(owner, "run", return_value=history), self.assertRaises(SystemExit):
                owner.history("local", versions)

    def test_checksum_before_restore_and_missing_sections(self):
        with tempfile.TemporaryDirectory() as directory:
            archive = Path(directory) / "example.dump"
            archive.write_bytes(b"fictional")
            checksum = archive.with_suffix(".sha256")
            checksum.write_text("invalid")
            with patch.object(owner, "run") as run, self.assertRaises(SystemExit):
                owner.verify_backup(archive)
            run.assert_not_called()
            checksum.write_text(hashlib.sha256(archive.read_bytes()).hexdigest())
            with patch.object(owner, "run", return_value=""), self.assertRaises(SystemExit):
                owner.verify_backup(archive)

    def test_pg_restore_failure_propagates(self):
        with self.assertRaises(subprocess.CalledProcessError):
            owner.run("false")

    def test_authorization_must_match_and_be_interactive(self):
        cfg = dict(environment="production", project_ref="local", authorized_commit="")
        with self.assertRaises(SystemExit):
            owner.confirm(cfg, "candidate", "release")
        cfg["authorized_commit"] = "candidate"
        with patch.object(owner.sys.stdin, "isatty", return_value=False), self.assertRaises(SystemExit):
            owner.confirm(cfg, "candidate", "release")


if __name__ == "__main__":
    unittest.main()
