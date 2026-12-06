import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

test('production rejects a missing telemetry archive before connecting to storage', () => {
  const directory = mkdtempSync(join(tmpdir(), 'hygrow-server-config-'));
  try {
    const envFile = join(directory, 'server.env');
    writeFileSync(envFile, 'PORT=3000\n');
    const server = fileURLToPath(new URL('../server.js', import.meta.url));
    const result = spawnSync(process.execPath, [server], {
      encoding: 'utf8',
      env: { NODE_ENV: 'production', DOTENV_CONFIG_PATH: envFile },
      timeout: 5000,
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /MONGODB_URI is required for production sensor telemetry/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
