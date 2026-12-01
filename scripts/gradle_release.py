"""Retry Gradle dependency downloads while preserving compilation failures."""
from pathlib import Path
import re
import subprocess
import sys
import time


DEPENDENCY_FAILURE = re.compile(
    r"could not resolve plugin artifact|could not (?:GET|HEAD) ['\"]https?://|"
    r"received status code (?:429|5\d\d)|connect timed out|read timed out",
    re.IGNORECASE,
)


def build(command, log_path, attempts=3, delay=20):
    log_path = Path(log_path)
    log_path.parent.mkdir(parents=True, exist_ok=True)
    with log_path.open('w', encoding='utf-8') as log:
        for attempt in range(1, attempts + 1):
            current = command + (['--refresh-dependencies'] if attempt > 1 else [])
            heading = f'Android build attempt {attempt}/{attempts}\n'
            print(heading, end='', flush=True)
            log.write(heading)
            output = []
            with subprocess.Popen(current, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                  text=True, encoding='utf-8', errors='replace') as process:
                for line in process.stdout:
                    print(line, end='', flush=True)
                    log.write(line)
                    output.append(line)
                status = process.wait()
            log.flush()
            if status == 0:
                return 0
            if attempt == attempts or not DEPENDENCY_FAILURE.search(''.join(output)):
                return status
            print(f'Dependency download failed; retrying in {delay}s.', flush=True)
            time.sleep(delay)
    return status


if __name__ == '__main__':
    if len(sys.argv) < 3:
        raise SystemExit('Usage: gradle_release.py LOG_PATH COMMAND [ARGS...]')
    raise SystemExit(build(sys.argv[2:], sys.argv[1]))
