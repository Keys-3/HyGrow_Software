from pathlib import Path
import sys
import tempfile
import unittest

from gradle_release import build


class GradleReleaseTests(unittest.TestCase):
    def run_fixture(self, failures, error, exit_code=1):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            counter = root / 'counter'
            fixture = root / 'gradle.py'
            fixture.write_text(
                'from pathlib import Path\nimport sys\n'
                f'p = Path({str(counter)!r})\n'
                'count = int(p.read_text()) + 1 if p.exists() else 1\n'
                'p.write_text(str(count))\n'
                f'print({error!r} if count <= {failures} else "BUILD SUCCESSFUL")\n'
                'print("ARGS", sys.argv[1:])\n'
                f'sys.exit({exit_code} if count <= {failures} else 0)\n',
                encoding='utf-8',
            )
            log = root / 'build.log'
            status = build([sys.executable, str(fixture)], log, delay=0)
            return status, int(counter.read_text()), log.read_text(encoding='utf-8')

    def test_plugin_download_retries_with_dependency_refresh(self):
        status, attempts, log = self.run_fixture(1, 'could not resolve plugin artifact foojay')
        self.assertEqual((status, attempts), (0, 2))
        self.assertIn('--refresh-dependencies', log)
        self.assertIn('BUILD SUCCESSFUL', log)

    def test_compilation_failure_keeps_exit_status_without_retry(self):
        status, attempts, log = self.run_fixture(5, 'Compilation failed: unresolved reference', 7)
        self.assertEqual((status, attempts), (7, 1))
        self.assertNotIn('--refresh-dependencies', log)

    def test_repeated_network_failures_stop_after_three_attempts(self):
        status, attempts, log = self.run_fixture(5, 'Could not GET "https://plugins.gradle.org/artifact"')
        self.assertEqual((status, attempts), (1, 3))
        self.assertEqual(log.count('Android build attempt'), 3)

    def test_success_does_not_retry(self):
        self.assertEqual(self.run_fixture(0, '')[:2], (0, 1))


if __name__ == '__main__':
    unittest.main()
