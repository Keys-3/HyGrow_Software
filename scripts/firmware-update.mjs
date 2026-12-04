import { parseArgs } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';

const production = 'https://hygrow-india.duckdns.org';
const usage = `Usage
  node scripts/firmware-update.mjs status --device esp32-0123456789ab
  node scripts/firmware-update.mjs install --device esp32-0123456789ab --version 3.2.8 [--channel stable|test] [--wait]

Set HYGROW_OWNER_TOKEN or both HYGROW_OWNER_EMAIL and HYGROW_OWNER_PASSWORD in the environment.
HYGROW_API_ORIGIN defaults to ${production}. Test firmware must be published as an exact GitHub prerelease.`;

const { values, positionals } = parseArgs({ allowPositionals: true, options: {
  device: { type: 'string' }, version: { type: 'string' }, channel: { type: 'string', default: 'stable' },
  wait: { type: 'boolean' }, help: { type: 'boolean' },
} });

async function main() {
  if (values.help) { process.stdout.write(usage + '\n'); return; }
  const [action] = positionals;
  if (positionals.length !== 1 || (action !== 'status' && action !== 'install') || !/^esp32-[a-f0-9]{12}$/.test(values.device || '') ||
      !['stable', 'test'].includes(values.channel) ||
      (action === 'install' ? !/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(values.version || '') : !!values.version || !!values.wait || values.channel !== 'stable')) {
    throw new Error(usage);
  }

  const url = new URL(process.env.HYGROW_API_ORIGIN || production);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('HYGROW_API_ORIGIN must be an HTTPS origin.');
  }
  let token = process.env.HYGROW_OWNER_TOKEN;
  let ownSession = false;
  async function request(path, method = 'GET', body) {
    const response = await fetch(url.origin + path, { method, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(15_000),
      headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || !result) throw new Error(result?.message || result?.error || `HyGrow API returned HTTP ${response.status}.`);
    return result;
  }
  if (!token) {
    const { HYGROW_OWNER_EMAIL: email, HYGROW_OWNER_PASSWORD: password } = process.env;
    if (!email || !password) throw new Error('Supply an owner account session or its login through the environment.');
    ({ token } = await request('/api/account/login', 'POST', { email, password }));
    ownSession = true;
  }
  if (!/^[a-z0-9_-]{43}$/i.test(token || '')) throw new Error('HyGrow did not provide a valid account session.');

  const devicesPath = '/api/device-setup/devices';
  const path = `${devicesPath}/${values.device}/firmware`;
  const log = status => process.stdout.write(JSON.stringify({ deviceId: values.device, ...status }) + '\n');
  try {
    if (action === 'status') { log(await request(path)); return; }
    const { devices } = await request(devicesPath);
    const board = devices?.find(device => device.deviceId === values.device);
    if (!Number.isSafeInteger(board?.ownershipEpoch) || board.ownershipEpoch < 1) throw new Error('This device is not paired to the signed-in account.');
    let status = await request(path, 'POST', { version: values.version, ownershipEpoch: board.ownershipEpoch, channel: values.channel });
    log(status);
    if (status.job?.version !== values.version) throw new Error('A different firmware update is already in progress.');
    if (!values.wait) return;
    const deadline = Date.now() + 6 * 60_000;
    while (['queued', 'downloading'].includes(status.job?.state) && Date.now() < deadline) {
      await delay(6000);
      const next = await request(path);
      if (next.job?.version !== status.job.version || next.job?.state !== status.job.state) log(next);
      status = next;
    }
    if (status.job?.version !== values.version || status.job?.state !== 'installed') {
      throw new Error(`Update status is ${status.job?.state || 'unavailable'}. Check status again for this device.`);
    }
  } finally {
    if (ownSession) await request('/api/account/logout', 'POST').catch(() => {});
  }
}

main().catch(error => {
  process.stderr.write(error.message + '\n');
  process.exitCode = 1;
});
