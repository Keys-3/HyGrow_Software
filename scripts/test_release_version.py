import copy
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import release_version as versioning


class ReleaseVersionTests(unittest.TestCase):
    def setUp(self):
        self.config = {'expo': {'version': '1.1.1', 'android': {'package': 'com.hygrow'},
                               'ios': {'bundleIdentifier': 'com.hygrow'}}}
        self.tags = {'1.4.8': 64}

    def test_mobile_identifiers_match_the_native_entry_points(self):
        frontend = Path(__file__).resolve().parents[1] / 'Frontend'
        app = json.loads((frontend / 'app.json').read_text(encoding='utf-8'))['expo']
        identifier = 'com.hygrow'
        self.assertEqual(app['ios']['bundleIdentifier'], identifier)
        self.assertEqual(app['android']['package'], identifier)
        android = frontend / 'android' / 'app'
        gradle = (android / 'build.gradle').read_text(encoding='utf-8')
        for key in ('namespace', 'applicationId'):
            self.assertIn(f"{key} '{identifier}'", gradle)
        sources = android / 'src/main/java' / identifier.replace('.', '/')
        for filename in ('MainActivity.kt', 'MainApplication.kt'):
            code = (sources / filename).read_text(encoding='utf-8')
            self.assertIn(f'package {identifier}', code.splitlines())

    def test_unchanged_configuration_skips_releases_even_before_the_first_manual_bump(self):
        after = copy.deepcopy(self.config)
        after['expo']['name'] = 'HyGrow'
        self.assertFalse(versioning.release_decision(self.config, after, self.tags))

    def test_native_numbers_cannot_change_on_their_own(self):
        after = copy.deepcopy(self.config)
        after['expo']['android']['versionCode'] = 12
        with self.assertRaisesRegex(ValueError, 'changing native build numbers'):
            versioning.release_decision(self.config, after, self.tags)

    def test_chosen_version_must_exceed_existing_tags(self):
        with tempfile.TemporaryDirectory() as root:
            app = Path(root) / 'app.json'
            app.write_text(json.dumps(self.config), encoding='utf-8')
            for rejected in ['1.4.8', '1.2.0', 'v1.4.9', '1.04.9', '1.4.9-rc.1']:
                with self.subTest(version=rejected), self.assertRaises(ValueError):
                    versioning.change_version(app, rejected, self.tags)
            self.assertEqual(json.loads(app.read_text()), self.config)

    def test_manual_choice_updates_both_native_build_numbers_and_skips_cache_invalidation(self):
        with tempfile.TemporaryDirectory() as root:
            app = Path(root) / 'app.json'
            app.write_text(json.dumps(self.config), encoding='utf-8')
            self.assertEqual(versioning.change_version(app, '1.4.10', self.tags), 65)
            updated = json.loads(app.read_text())
        self.assertTrue(versioning.release_decision(self.config, updated, self.tags))
        self.assertEqual(updated['expo']['version'], '1.4.10')
        self.assertEqual(updated['expo']['android'], {'versionCode': 65, 'package': 'com.hygrow'})
        self.assertEqual(updated['expo']['ios'], {'buildNumber': '65', 'bundleIdentifier': 'com.hygrow'})
        self.assertEqual(versioning.configuration_hash(self.config), versioning.configuration_hash(updated))

    def test_gate_only_releases_the_version_in_the_pushed_commits(self):
        with tempfile.TemporaryDirectory() as root:
            checkout = Path(root)
            app = checkout / versioning.APP_PATH
            output = checkout / 'github-output'
            app.parent.mkdir()

            def git(*args):
                return subprocess.check_output(['git', *args], cwd=checkout, text=True).strip()

            git('init', '--quiet')
            git('config', 'user.name', 'Version check')
            git('config', 'user.email', 'test@example.invalid')
            app.write_text(json.dumps(self.config), encoding='utf-8')
            git('add', str(app))
            git('commit', '--quiet', '-m', 'Initial version')
            before = git('rev-parse', 'HEAD')
            git('tag', '-a', 'v1.4.8', '-m', json.dumps({'build_number': 64}))
            with patch.object(versioning, 'ROOT', checkout), patch.dict(os.environ, {'GITHUB_OUTPUT': str(output)}):
                versioning.check_push(before, before)
                self.assertIn('release=false', output.read_text())
                versioning.change_version(app, '1.4.9', versioning.release_tags())
                git('commit', '--quiet', '-am', 'Release 1.4.9')
                after = git('rev-parse', 'HEAD')
                versioning.check_push(before, after)
                self.assertIn('release=true\ntag=v1.4.9', output.read_text())
                self.assertEqual(git('tag'), 'v1.4.8')
                git('tag', 'v1.4.9', before)
                with self.assertRaisesRegex(ValueError, 'different commit'):
                    versioning.check_push(before, after)
                git('tag', '--force', 'v1.4.9', after)
                versioning.check_push(before, after)


if __name__ == '__main__':
    unittest.main()
