import hashlib
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
import zipfile

import update_preflight as updater


class UpdateSafetyTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        for name in ('natural-TTS SAPI.exe', 'deployment.ps1', 'unins000.exe'):
            (self.root / name).write_bytes(b'baseline')
        (self.root / 'management.py').write_text("VERSION = '4.0.0-dev.8'\n")
        (self.root / 'vendor').mkdir()
        (self.root / 'vendor/model.bin').write_bytes(b'model')
        (self.root / 'data').mkdir()
        (self.root / 'data/personal.json').write_text('{"keep":true}')
        self.metadata = dict(version='4.0.0-dev.9', baseline=dict(version='4.0.0-dev.8', python=list(sys.version_info[:3])),
                             resources=[dict(path='model.bin', size=5, sha256=hashlib.sha256(b'model').hexdigest())], files=['management.py'])

    @patch.object(updater.subprocess, 'run')
    def test_valid_baseline_backup_excludes_data(self, run):
        run.return_value.returncode = 0
        updater.check(self.root, self.metadata)
        output = updater.backup(self.root, self.metadata)
        with zipfile.ZipFile(output) as archive:
            self.assertEqual(archive.namelist(), ['management.py'])
            self.assertIn(b'dev.8', archive.read('management.py'))
        self.assertEqual((self.root / 'data/personal.json').read_text(), '{"keep":true}')

    @patch.object(updater.subprocess, 'run')
    def test_corrupt_resource_rejected_without_backup(self, run):
        run.return_value.returncode = 0
        (self.root / 'vendor/model.bin').write_bytes(b'wrong')
        with self.assertRaisesRegex(RuntimeError, 'resource mismatch'):
            updater.check(self.root, self.metadata)
        self.assertFalse((self.root / 'update-backups').exists())

    @patch.object(updater.subprocess, 'run')
    def test_running_studio_rejected(self, run):
        run.return_value.returncode = 2
        with self.assertRaisesRegex(RuntimeError, 'tray menu'):
            updater.check(self.root, self.metadata)

    def test_downgrade_and_old_baseline_rejected(self):
        for value in ('4.0.0-dev.10', '4.0.0-dev.2', '3.0.0-dev.1'):
            with self.subTest(value=value):
                (self.root / 'management.py').write_text('VERSION = ' + repr(value))
                with self.assertRaises(RuntimeError):
                    updater.check(self.root, self.metadata)


if __name__ == '__main__':
    unittest.main()
