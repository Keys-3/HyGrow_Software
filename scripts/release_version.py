"""Set a maintainer-selected software version and decide whether a push releases it."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
APP_PATH = 'Frontend/app.json'
APP = ROOT / APP_PATH
VERSION_PATTERN = re.compile(r'(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)')


def parse_version(value):
    match = VERSION_PATTERN.fullmatch(value)
    if not match:
        raise ValueError('Enter a software version in major.minor.patch format, for example 1.5.0.')
    return tuple(map(int, match.groups()))


def app_version(config):
    value = config['expo']['version']
    parse_version(value)
    return value


def build_numbers(config):
    expo = config['expo']
    return int(expo.get('android', {}).get('versionCode', 1)), int(expo.get('ios', {}).get('buildNumber', 1))


def git(*args):
    return subprocess.check_output(['git', *args], cwd=ROOT, text=True).strip()


def release_tags(exclude=None):
    tags = {}
    for line in git('for-each-ref', '--format=%(refname:strip=2)%00%(contents:subject)', 'refs/tags').splitlines():
        tag, _, subject = line.partition('\0')
        if not tag.startswith('v') or not VERSION_PATTERN.fullmatch(tag[1:]) or tag == exclude:
            continue
        try:
            metadata = json.loads(subject)
        except ValueError:
            metadata = {}
        tags[tag[1:]] = metadata.get('build_number', 0) if isinstance(metadata, dict) else 0
    return tags


def maximum_build(config, tags):
    # Historical automatic releases fell back to their tag count if build metadata was missing.
    return max(*build_numbers(config), len(tags) + 1, *(number for number in tags.values() if type(number) is int))


def change_version(path, version, tags):
    source = path.read_text(encoding='utf-8')
    config = json.loads(source)
    current = app_version(config)
    highest = max([current, *tags], key=parse_version)
    if parse_version(version) <= parse_version(highest):
        raise ValueError(f'Choose a version greater than {highest}.')
    number = maximum_build(config, tags) + 1
    if number > 9999:
        raise ValueError('The shared native build number exceeds iOS’s four-digit limit.')
    expo = config['expo']
    expo['version'] = version
    updated = re.sub(r'(?m)^(    "version": )"[^"]+"', lambda match: match[1] + json.dumps(version), source, count=1)
    for platform, key, value in [('android', 'versionCode', number), ('ios', 'buildNumber', str(number))]:
        section = expo.setdefault(platform, {})
        property_text = f'"{key}": {json.dumps(value)}'
        if key in section:
            updated = re.sub(rf'(?m)^      "{key}": [^,\n]+', '      ' + property_text, updated, count=1)
        else:
            updated = updated.replace(f'    "{platform}": {{\n', f'    "{platform}": {{\n      {property_text},\n', 1)
        section[key] = value
    try:
        preserves_manifest = json.loads(updated) == config
    except ValueError:
        preserves_manifest = False
    if not preserves_manifest:
        updated = json.dumps(config, indent=2) + '\n'
    with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=path.parent, delete=False) as output:
        output.write(updated)
    Path(output.name).replace(path)
    return number


def release_decision(before, after, tags):
    current, chosen = app_version(before), app_version(after)
    if chosen == current:
        if build_numbers(after) != build_numbers(before):
            raise ValueError('Change the software version when changing native build numbers.')
        return False
    highest = max([current, *tags], key=parse_version)
    if parse_version(chosen) <= parse_version(highest):
        raise ValueError(f'Choose a software release version greater than {highest}.')
    android, ios = build_numbers(after)
    if android != ios or not maximum_build(before, tags) < android <= 9999:
        raise ValueError('Use Change software version in dev.ps1 to set matching, increasing native build numbers.')
    return True


def configuration_hash(config):
    build_config = json.loads(json.dumps(config))
    expo = build_config['expo']
    expo.pop('version', None)
    expo.get('android', {}).pop('versionCode', None)
    expo.get('ios', {}).pop('buildNumber', None)
    return hashlib.sha256(json.dumps(build_config, sort_keys=True).encode()).hexdigest()


def check_push(before_revision, revision):
    before = json.loads(git('show', f'{before_revision}:{APP_PATH}'))
    after = json.loads(git('show', f'{revision}:{APP_PATH}'))
    version = app_version(after)
    tag = f'v{version}'
    tags = release_tags()
    if version != app_version(before) and version in tags:
        if git('rev-parse', f'{tag}^{{commit}}') != revision:
            raise ValueError(f'{tag} already points to a different commit.')
        # Allow rerunning the same release push after its tag was published.
        tags.pop(version)
    release = release_decision(before, after, tags)
    with open(os.environ['GITHUB_OUTPUT'], 'a', encoding='utf-8') as output:
        output.write(f'release={str(release).lower()}\ntag={tag}\nconfig_hash={configuration_hash(after)}\n')
    print(f'Releasing {tag} from {revision}.' if release else f'Software version {version} is unchanged. Release jobs skipped.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command', required=True)
    commands.add_parser('current')
    change = commands.add_parser('set')
    change.add_argument('version')
    check = commands.add_parser('check-push')
    check.add_argument('before')
    check.add_argument('revision')
    args = parser.parse_args()
    try:
        if args.command == 'check-push':
            check_push(args.before, args.revision)
        elif args.command == 'current':
            config = json.loads(APP.read_text(encoding='utf-8'))
            version = app_version(config)
            print(f'Current software version: {version}')
            highest = max(release_tags(), key=parse_version, default=version)
            if parse_version(highest) > parse_version(version):
                print(f'Highest GitHub release tag: v{highest}')
        else:
            build = change_version(APP, args.version, release_tags())
            print(f'Software version set to {args.version} (native build {build}).')
    except (ValueError, KeyError, OSError, subprocess.CalledProcessError) as error:
        parser.exit(1, f'{error}\n')


if __name__ == '__main__':
    main()
