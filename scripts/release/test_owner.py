import hashlib
import json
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

    def test_failed_migration_or_verification_blocks_publication(self):
        for failed_step in ["apply", "verify"]:
            with self.subTest(step=failed_step), patch.object(owner, "netlify") as netlify, \
                    patch.object(owner, "history"), patch.object(owner.subprocess, "run") as sql:
                failure = subprocess.CalledProcessError(1, failed_step)
                sql.side_effect = [failure] if failed_step == "apply" else [None, failure]
                with self.assertRaises(subprocess.CalledProcessError):
                    owner.complete_release("local", ["001"], ["001"], ["verify"], "site", "old",
                                           None, None, "", "")
                netlify.assert_not_called()

    def test_site_change_after_migration_blocks_publication(self):
        with patch.object(owner, "netlify", return_value={"published_deploy": {"id": "different"}}) as api, \
                patch.object(owner, "history"), patch.object(owner.subprocess, "run"), self.assertRaises(SystemExit):
            owner.complete_release("local", [], [], ["verify"], "site", "old", None, None, "", "")
        api.assert_called_once_with("sites/site")

    def test_publication_records_rollback_target_and_checks_site(self):
        with tempfile.TemporaryDirectory() as directory:
            bundle = Path(directory) / "site.zip"
            bundle.write_bytes(b"fictional artifact")
            receipt = Path(directory) / "release.json"
            responses = [{"published_deploy": {"id": "old"}}, {"id": "new"},
                         {"state": "ready"}, {"published_deploy": {"id": "new"}}]
            with patch.object(owner, "netlify", side_effect=responses) as api, \
                    patch.object(owner, "history") as history, patch.object(owner.subprocess, "run") as sql, \
                    patch.object(owner, "health") as health:
                owner.complete_release("local", ["001"], [], ["verify"], "test-site", "old",
                                       bundle, receipt, "https://example.test", "fixture")
            history.assert_called_once_with("local", ["001"], complete=True)
            sql.assert_called_once_with(["verify"], check=True)
            api.assert_any_call("sites/test-site/deploys", "POST", bundle.read_bytes())
            self.assertEqual(json.loads(receipt.read_text())["previous"], "old")
            health.assert_called_once_with("https://example.test", "fixture")

    def test_authorization_must_match_and_be_interactive(self):
        cfg = dict(environment="production", project_ref="local", authorized_commit="")
        with self.assertRaises(SystemExit):
            owner.confirm(cfg, "candidate", "release")
        cfg["authorized_commit"] = "candidate"
        with patch.object(owner.sys.stdin, "isatty", return_value=False), self.assertRaises(SystemExit):
            owner.confirm(cfg, "candidate", "release")


if __name__ == "__main__":
    unittest.main()
