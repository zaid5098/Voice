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
            checksum.chmod(0o600)
            archive.chmod(0o600)
            with patch.object(owner, "run") as run, self.assertRaises(SystemExit):
                owner.verify_backup(archive)
            run.assert_not_called()
            checksum.write_text(hashlib.sha256(archive.read_bytes()).hexdigest())
            with patch.object(owner, "run", return_value=""), self.assertRaises(SystemExit):
                owner.verify_backup(archive)

    def test_session_route_validates_exact_project_and_rejects_credential_file_modes(self):
        cfg = dict(database_connection="session", project_ref="a" * 20, database_role="postgres",
                   database_host="aws-0-us-east-1.pooler.supabase.com")
        with tempfile.TemporaryDirectory() as directory, patch.dict(owner.os.environ, {"PGHOSTADDR": "invalid"}):
            file = Path(directory) / "pass"
            line = f'{cfg["database_host"]}:5432:postgres:postgres.{cfg["project_ref"]}:fixture'
            file.write_text(line)
            file.chmod(0o644)
            with self.assertRaises(SystemExit):
                owner.connection(cfg, file, Path("test-ca"))
            file.chmod(0o600)
            uri = owner.connection(cfg, file, Path("test-ca"))
            self.assertIn("postgres." + cfg["project_ref"] + "@" + cfg["database_host"] + ":5432", uri)
            self.assertIn("sslmode=verify-full", uri)
            self.assertNotIn("fixture", uri)
            self.assertNotIn("PGHOSTADDR", owner.os.environ)
            file.write_text(line.replace(":5432:", ":6543:"))
            with self.assertRaises(SystemExit):
                owner.connection(cfg, file, Path("test-ca"))
            with self.assertRaises(SystemExit):
                owner.connection(dict(cfg, database_host=cfg["database_host"] + ".invalid"), file, Path("test-ca"))
            file.unlink()
            file.symlink_to(Path(directory) / "invalid")
            with self.assertRaises(SystemExit):
                owner.connection(cfg, file, Path("test-ca"))

    def test_migration_error_or_changed_data_blocks_netlify(self):
        for failed_step in ["apply", "verify"]:
            with self.subTest(step=failed_step), tempfile.TemporaryDirectory() as directory, \
                    patch.object(owner, "netlify") as netlify, patch.object(owner, "history"), \
                    patch.object(owner, "verification", return_value="changed"), \
                    patch.object(owner.subprocess, "run") as sql:
                receipt = Path(directory) / "release.json"
                if failed_step == "apply":
                    sql.side_effect = subprocess.CalledProcessError(1, "apply")
                with self.assertRaises((subprocess.CalledProcessError, SystemExit)):
                    owner.complete_release("local", ["001"], ["001"], "before", "site", "old",
                                           None, receipt, "https://example.test", "fixture", "sha")
                netlify.assert_not_called()
                self.assertEqual(json.loads(receipt.read_text())["phase"], "database")

    def test_upload_is_followed_by_explicit_publish_and_lock(self):
        with tempfile.TemporaryDirectory() as directory:
            bundle = Path(directory) / "site.zip"
            bundle.write_bytes(b"fictional artifact")
            receipt = Path(directory) / "release.json"
            old, new, site = "1" * 24, "2" * 24, "test-site"
            url = "https://example.test"
            old_site = dict(id=site, ssl_url=url, published_deploy={"id": old})
            new_site = dict(old_site, published_deploy={"id": new})
            old_deploy = dict(id=old, site_id=site, locked=True)
            staged = dict(id=new, site_id=site, locked=False, state="ready")
            published = dict(staged, locked=True)
            responses = [old_site, old_deploy, staged, staged, old_site, old_deploy,
                         staged, published, published, new_site, new_site, published]
            with patch.object(owner, "netlify", side_effect=responses) as api, \
                    patch.object(owner, "history") as history, \
                    patch.object(owner, "verification", return_value="same"), patch.object(owner, "health") as health:
                owner.complete_release("local", ["001"], [], "same", site, old, bundle, receipt, url, "fixture", "sha")
            history.assert_called_once_with("local", ["001"], complete=True)
            writes = [call.args for call in api.call_args_list if len(call.args) > 1]
            self.assertEqual(writes, [(f"sites/{site}/deploys?title=Voice+sha", "POST", bundle.read_bytes()),
                                      (f"deploys/{new}/lock", "POST")])
            self.assertEqual(json.loads(receipt.read_text())["phase"], "complete")
            health.assert_called_once_with(url, "fixture")

    def test_lost_upload_response_leaves_recovery_journal(self):
        with tempfile.TemporaryDirectory() as directory:
            bundle = Path(directory) / "site.zip"
            bundle.write_bytes(b"fictional artifact")
            receipt = Path(directory) / "release.json"
            with patch.object(owner, "check_locked_site", return_value="old"), \
                    patch.object(owner, "netlify", side_effect=TimeoutError) as api, \
                    patch.object(owner, "history"), patch.object(owner, "verification", return_value="same"):
                with self.assertRaises(TimeoutError):
                    owner.complete_release("local", [], [], "same", "site", "old",
                                           bundle, receipt, "", "fixture", "sha")
            record = json.loads(receipt.read_text())
            self.assertEqual(record["phase"], "uploading")
            self.assertEqual(record["title"], "Voice sha")
            self.assertNotIn("candidate", record)
            self.assertEqual(api.call_count, 1)

    def test_authorization_must_match_and_be_interactive(self):
        cfg = dict(environment="production", project_ref="local", authorized_commit="")
        with self.assertRaises(SystemExit):
            owner.confirm(cfg, "candidate", "release")
        cfg["authorized_commit"] = "candidate"
        with patch.object(owner.sys.stdin, "isatty", return_value=False), self.assertRaises(SystemExit):
            owner.confirm(cfg, "candidate", "release")


if __name__ == "__main__":
    unittest.main()
