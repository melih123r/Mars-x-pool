"""Exercise provisioning with fake adb; never accesses a real phone."""
import contextlib
import io
from pathlib import Path
import runpy
import subprocess
import tempfile
import unittest
from unittest.mock import patch

SCRIPT = Path(__file__).resolve().parents[1] / 'scripts/provision-private-phone.py'

class ProvisionTest(unittest.TestCase):
    def provision(self, version, usb=True):
        calls = []
        key = b'psx_test_credential_only'
        def adb(command, **kwargs):
            calls.append((command, kwargs.get('input')))
            if 'get-devpath' in command:
                output = b'usb:1-1' if usb else b'192.0.2.1:5555'
            elif 'dumpsys' in command:
                output = b'  versionName=' + version.encode() + b'\n'
            else:
                output = b''
            return subprocess.CompletedProcess(command, 0, stdout=output, stderr=b'')
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'key'
            path.write_bytes(key)
            path.chmod(0o600)
            with patch('sys.argv', [str(SCRIPT), '--serial', 'TEST', '--key-file', str(path)]), patch('subprocess.run', side_effect=adb), contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
                try:
                    runpy.run_path(str(SCRIPT), run_name='__main__')
                    accepted = True
                except SystemExit:
                    accepted = False
        return accepted, calls, key

    def test_private_versions_provision_via_stdin_only(self):
        for version in ('0.9.4-network-pilot-private', '0.9.5-network-pilot-private'):
            with self.subTest(version=version):
                accepted, calls, key = self.provision(version)
                self.assertTrue(accepted)
                self.assertEqual(sum(data == key for _, data in calls), 1)
                self.assertTrue(all(key.decode() not in ' '.join(command) for command, _ in calls))

    def test_other_builds_never_receive_key(self):
        for version in ('0.9.5-network-pilot', '0.9.5-network-pilot-private-extra', '0.9.6-network-pilot-private', ''):
            with self.subTest(version=version):
                accepted, calls, _ = self.provision(version)
                self.assertFalse(accepted)
                self.assertFalse(any(data is not None for _, data in calls))
                self.assertFalse(any('force-stop' in command for command, _ in calls))

    def test_network_transport_rejected(self):
        accepted, calls, _ = self.provision('0.9.5-network-pilot-private', usb=False)
        self.assertFalse(accepted)
        self.assertFalse(any(data is not None for _, data in calls))

if __name__ == '__main__':
    unittest.main()
