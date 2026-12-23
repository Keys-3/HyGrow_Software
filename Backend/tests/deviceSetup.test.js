import assert from 'node:assert/strict';
import { createDecipheriv, createHash, createHmac } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import { createCoolifyApp } from '../coolifyApp.js';
import { createDeviceSetupRouter } from '../routes/deviceSetup.js';
import { createDeviceSetupService } from '../services/deviceSetup.js';
import { createDeviceCredentials } from '../services/deviceCredentials.js';
import { createDeviceFirmwareService, fetchFirmwareImage, newerFirmware, parseFirmwareRelease, verifiedFirmwareImage } from '../services/deviceFirmware.js';
import { errorHandler } from '../utils/errors.js';
import { authenticated, request } from './helpers.js';

const boardId = 'grow-01';
const bootstrapKey = 'c4'.repeat(32);
const registry = 'deviceRegistry/' + boardId;
const latest = 'devices/' + boardId;
const startTime = Date.parse('2026-11-29T12:00:00Z');
const fixtureCredentials = createDeviceCredentials('a1'.repeat(32), () => startTime);

test('recent telemetry is opt-in and the archive is scoped to the current device membership', async () => {
  const reading = { deviceId: boardId, ownershipEpoch: 3, device_auth_uid: 'device', sampleSequence: 5 };
  const recent = [{ capturedAt: startTime, status: { sampleSequence: 4 } }];
  const db = store({
    [registry]: { ownershipEpoch: 3, authReadyEpoch: 3, firebaseUid: 'device', members: { buyer: { joinedAt: startTime - 1000 } } },
    [latest]: reading,
  });
  let reads = 0;
  const service = createDeviceSetupService(db, { async readRecentTelemetry(snapshot, joinedAt) {
    reads++;
    assert.equal(snapshot.ownershipEpoch, 3);
    assert.equal(joinedAt, startTime - 1000);
    return recent;
  } });
  const app = express();
  app.use(createDeviceSetupRouter({ database: async () => db, authenticate: (req, res, next) => authenticated(req, res, () => { req.user.role = "farmer"; next(); }), service: () => service }));
  const get = suffix => request(app, '/devices/' + boardId + '/latest' + suffix, undefined, { method: 'GET' });
  assert.equal((await get('')).body.recent, undefined);
  assert.equal(reads, 0);
  const withHistory = await get('?recent=1');
  assert.deepEqual(withHistory.body.recent, recent);
  assert.deepEqual(withHistory.body.latest, { ...reading, owner_uid: 'buyer' });
  await assert.rejects(service.latestWithHistory('stranger', boardId), { status: 404 });
  assert.equal(reads, 1);
});

test('the latest-reading route reports server time alongside the owned sample', async () => {
  const app = express();
  const reading = { deviceId: boardId, sampleSequence: 5, lastUpdated: new Date(startTime) };
  app.use(createDeviceSetupRouter({
    database: async () => ({}),
    authenticate: (req, res, next) => authenticated(req, res, () => { req.user.role = "farmer"; next(); }),
    service: () => ({ latest: async (uid, id) => {
      assert.equal(uid, 'buyer');
      assert.equal(id, boardId);
      return reading;
    } }),
  }));
  const requestedAt = Date.now();
  const response = await request(app, '/devices/' + boardId + '/latest', undefined, { method: 'GET' });
  assert.equal(response.status, 200);
  assert.deepEqual(response.body.latest, { ...reading, lastUpdated: reading.lastUpdated.toISOString() });
  assert.ok(response.body.serverTimeMs >= requestedAt && response.body.serverTimeMs <= Date.now());
});
const proof = text => createHmac('sha256', Buffer.from(bootstrapKey, 'hex')).update(text).digest('hex');

function store(initial) {
  const data = new Map(Object.entries(initial));
  let queue = Promise.resolve(), nextId = 0;
  const snapshot = ref => ({
    ref, id: ref.id, exists: data.has(ref.path), data: () => structuredClone(data.get(ref.path)),
  });
  const doc = path => ({ path, id: path.split('/').at(-1), get: async () => snapshot(doc(path)), collection: name => collection(path + '/' + name) });
  const collection = (path, filters = [], field = 'id', order = 'asc', max = Infinity) => ({
    doc: id => doc(path + '/' + (id || 'cycle-' + (++nextId))),
    where: (name, op, value) => collection(path, [...filters, [name, op, value]], field, order, max),
    orderBy: (name, direction) => collection(path, filters, name, direction, max),
    limit: count => collection(path, filters, field, order, count),
    async get() {
      const entries = [...data].filter(([key, value]) =>
        key.startsWith(path + '/') && !key.slice(path.length + 1).includes('/') &&
        filters.every(([name, op, expected]) => op === '==' ? value[name] === expected
          : op === 'array-contains' ? value[name]?.includes(expected) : value[name] <= expected));
      entries.sort((a, b) => (a[1][field] > b[1][field] ? 1 : a[1][field] < b[1][field] ? -1 : 0) * (order === 'desc' ? -1 : 1));
      return { docs: entries.slice(0, max).map(([key]) => snapshot(doc(key))) };
    },
  });
  const runTransaction = callback => {
    const run = queue.then(async () => {
      const writes = [];
      const result = await callback({
        get: async reference => {
          assert.equal(writes.length, 0, 'transaction reads must precede writes');
          return reference.get();
        },
        set: (ref, value) => writes.push(() => data.set(ref.path, structuredClone(value))),
        create: (ref, value) => writes.push(() => {
          assert.equal(data.has(ref.path), false);
          data.set(ref.path, structuredClone(value));
        }),
        update: (ref, value) => writes.push(() => {
          assert.equal(data.has(ref.path), true);
          data.set(ref.path, { ...data.get(ref.path), ...structuredClone(value) });
        }),
      });
      writes.forEach(write => write());
      return result;
    });
    queue = run.catch(() => {});
    return run;
  };
  return { data, collection, runTransaction };
}

const firmwareModel = 'esp32-s3-n16r8';
const hardwareId = 'esp32-00112233abcd';
const stableImage = { version: '3.2.8', size: 65536, sha256: 'ab'.repeat(32) };
const boardReport = { model: firmwareModel, version: '3.2.7' };
const installIntent = { version: stableImage.version, ownershipEpoch: 3 };

function otaFixture({ getLatest = async () => stableImage, getStableRelease = async () => null, getStableHistory = async () => [] } = {}) {
  let time = startTime;
  const board = { uid: 'board-token-uid', deviceId: boardId, ownershipEpoch: 3, hygrowDevice: true };
  const registered = {
    ownershipEpoch: 3, authReadyEpoch: 3, firebaseUid: board.uid, bootstrapKey, lanKey: 'paired',
    hardwareId, firstOwnerUid: 'buyer', members: { buyer: {}, partner: {} },
  };
  const db = store({ [registry]: registered, [latest]: { device_auth_uid: board.uid, ownershipEpoch: 3, firmwareVersion: '3.2.6' } });
  return { board, db, registered, advance: ms => { time += ms; },
    service: createDeviceFirmwareService(db, { now: () => time, getLatest, getStableRelease, getStableHistory }) };
}

test('published firmware metadata requires a stable tag and a valid application asset', () => {
  const asset = { name: 'hygrow-esp32-s3-n16r8.bin', size: stableImage.size, digest: 'sha256:' + stableImage.sha256, state: 'uploaded' };
  const release = { tag_name: 'firmware-v3.2.8', draft: false, prerelease: false, assets: [asset] };
  const preview = { ...release, tag_name: 'firmware-test-v3.2.8', prerelease: true };
  assert.deepEqual(parseFirmwareRelease(release), { ...stableImage, releaseNotes: [] });
  for (const candidate of [preview, { ...release, prerelease: true }, { ...preview, prerelease: false },
    { ...release, draft: true }, { ...release, assets: [asset, asset] },
    { ...release, assets: 'ignored' }, { ...release, assets: [null, { ...asset, size: 0x300001 }] },
    { ...release, assets: [{ ...asset, digest: undefined }] }]) assert.equal(parseFirmwareRelease(candidate), null);
  assert.equal(newerFirmware('3.10.1', '3.9.99'), true);
  assert.equal(newerFirmware('3.2.8', '3.2.8'), false);
  assert.equal(newerFirmware(['3.2.8'], '3.2.7'), false);
});

test('firmware highlights are bounded plain text from the validated release body', () => {
  const asset = { name: 'hygrow-esp32-s3-n16r8.bin', size: stableImage.size, digest: 'sha256:' + stableImage.sha256, state: 'uploaded' };
  const parse = body => parseFirmwareRelease({ tag_name: 'firmware-v3.2.17', draft: false, prerelease: false, assets: [asset], body }).releaseNotes;
  assert.deepEqual(parse(null), []);
  assert.deepEqual(parse([
    '### Changing Wi-Fi', '', 'Choose a network in **Manage devices → Connection settings**.',
    '- **Steady blue** means you can release BOOT at 3 seconds.',
    '* Improve retry by @fixture in https://github.com/example/repo/pull/1',
    '- Improve retry', '<script>ignore()</script>', '~~~', 'example shell command', '~~~',
    'SHA256: ' + stableImage.sha256, '**Full Changelog**: https://github.com/example/repo/compare/old...new',
    '[Full changelog](https://github.com/example/repo/compare/old...new)',
  ].join('\r\n')), ['Choose a network in Manage devices → Connection settings.',
    'Steady blue means you can release BOOT at 3 seconds.', 'Improve retry']);
  const long = parse(Array.from({ length: 20 }, (_, i) => 'Fix ' + i + ' ' + '🌱'.repeat(400)).join('\n'));
  assert.equal(long.length, 8);
  assert.ok(long.every(note => Array.from(note).length === 360 && note.endsWith('…')));
});

test('firmware notes match only the primary owner’s available or installed latest version and never enter jobs', async () => {
  const releaseNotes = ['Choose a network at the board.'];
  let latest = { ...stableImage, releaseNotes };
  const { board, db, service } = otaFixture({ getLatest: async () => latest });
  const status = () => service.info('buyer', boardId);
  assert.deepEqual((await status()).releaseNotes, []);
  await service.poll(board, boardReport);
  assert.deepEqual((await service.info('partner', boardId)).releaseNotes, []);
  assert.deepEqual((await status()).releaseNotes, releaseNotes);
  latest = { ...latest, version: boardReport.version };
  const installed = await status();
  assert.equal(installed.availableVersion, null);
  assert.deepEqual(installed.releaseNotes, releaseNotes);
  latest = { ...latest, version: '3.2.6' };
  assert.deepEqual((await status()).releaseNotes, []);
  latest = { ...stableImage, releaseNotes };
  assert.deepEqual((await service.install('buyer', boardId, installIntent)).releaseNotes, []);
  assert.deepEqual((await status()).releaseNotes, []);
  assert.equal(Object.hasOwn(db.data.get(registry).firmwareUpdate.job, 'releaseNotes'), false);
});

test('OTA requires the first device owner and stays scoped to the current pairing even after ownership changes', async () => {
  const { board, db, registered, service } = otaFixture();
  assert.deepEqual(await service.info('buyer', boardId), {
    currentVersion: '3.2.6', ready: false, canUpdate: true, availableVersion: null, releaseNotes: [], job: null,
  });
  await assert.rejects(service.install('buyer', boardId, installIntent), { status: 409 });
  await assert.rejects(service.info('stranger', boardId), { status: 404 });
  await assert.rejects(service.install('partner', boardId, installIntent), { status: 403 });
  await assert.rejects(service.poll({ uid: 'buyer' }, boardReport), { status: 403 });
  await assert.rejects(service.poll(board, { ...boardReport, version: ['3.2.7'] }), { status: 400 });
  await assert.rejects(service.poll(board, { ...boardReport, result: 'installed' }), { status: 400 });
  await service.poll(board, boardReport);
  assert.equal((await service.info('buyer', boardId)).availableVersion, '3.2.8');
  assert.equal((await service.info('partner', boardId)).availableVersion, null);
  await service.install('buyer', boardId, installIntent);
  const { job } = await service.poll(board, boardReport);
  db.data.set('deviceRegistry/other-board', { ...registered, firebaseUid: 'another-device' });
  await assert.rejects(service.image({ ...board, deviceId: 'other-board', uid: 'another-device' }, job.id), { status: 403 });
  const { lease } = await service.image(board, job.id);
  const old = db.data.get(registry);
  db.data.set(registry, { ...old, firstOwnerUid: 'partner', members: { partner: {} } });
  await assert.rejects(service.confirmDownload(board, job.id, lease), { status: 403 });
  assert.equal((await service.info('partner', boardId)).job.state, 'failed');
  db.data.set(registry, { ...old, ownershipEpoch: 4, authReadyEpoch: 4, firstOwnerUid: 'partner', members: { partner: {} } });
  await assert.rejects(service.poll(board, boardReport), { status: 403 });
  assert.equal((await service.info('partner', boardId)).job, null);
  assert.deepEqual(await service.poll({ ...board, ownershipEpoch: 4 }, boardReport), { job: null });
});

test('OTA starts atomically, deduplicates retries, and signs only the expected image for the selected pairing', async () => {
  let githubDown = false;
  const { board, service } = otaFixture({ getLatest: async () => {
    if (githubDown) throw new Error('Unexpected release lookup after queuing');
    return stableImage;
  } });
  await service.poll(board, boardReport);
  const results = await Promise.all([service.install('buyer', boardId, installIntent), service.install('buyer', boardId, installIntent)]);
  assert.deepEqual(results[0], results[1]);
  assert.deepEqual(results[0].job, { version: stableImage.version, state: 'queued',
    progress: { stage: 'waiting', bytesSent: 0, totalBytes: stableImage.size } });
  githubDown = true;
  assert.equal((await service.info('buyer', boardId)).job.state, 'queued');
  await assert.rejects(service.install('buyer', boardId, { ...installIntent, ownershipEpoch: 2 }), { status: 409 });
  await assert.rejects(service.install('buyer', boardId, { ...installIntent, version: '3.2.9' }), { status: 409 });
  const { job } = await service.poll(board, boardReport);
  assert.deepEqual(await service.poll(board, boardReport), { job });
  assert.equal(job.proof, proof(['hygrow-ota-v1', firmwareModel, boardId, 3, job.id, '3.2.8', stableImage.size, stableImage.sha256].join('\n')));
  assert.deepEqual(await service.image(board, job.id), {
    url: 'https://github.com/Vaibhavsh0120/HyGrow_IoT/releases/download/firmware-v3.2.8/hygrow-esp32-s3-n16r8.bin',
    size: stableImage.size, sha256: stableImage.sha256, lease: { startedAt: startTime, attempt: 1 },
  });
  await assert.rejects(service.image(board, job.id), { status: 409 });
  assert.deepEqual(await service.poll(board, boardReport), { job: null });
  assert.deepEqual(await service.poll(board, { ...boardReport, version: job.version, jobId: job.id, result: 'installed' }), { job: null });
  assert.deepEqual(await service.poll(board, { ...boardReport, jobId: job.id, result: 'rolled_back' }), { job: null });
  const installed = await service.install('buyer', boardId, installIntent);
  assert.equal(installed.currentVersion, '3.2.8');
  assert.equal(installed.job.state, 'installed');
});

test('OTA rechecks the ownership epoch in the transaction after an asynchronous release lookup', async () => {
  let continueLookup;
  const pause = new Promise(resolve => { continueLookup = resolve; });
  let entered;
  const lookup = new Promise(resolve => { entered = resolve; });
  const { board, db, service } = otaFixture({ getLatest: async () => { entered(); await pause; return stableImage; } });
  await service.poll(board, boardReport);
  const install = service.install('buyer', boardId, installIntent);
  await lookup;
  db.data.set(registry, { ...db.data.get(registry), ownershipEpoch: 4, authReadyEpoch: 4 });
  continueLookup();
  await assert.rejects(install, { status: 409 });
  assert.equal(db.data.get(registry).firmwareUpdate.job, null);
});

test('newer authenticated USB recovery telemetry clears stale idle OTA readiness without hiding a trial', async () => {
  const { board, db, service, advance } = otaFixture();
  await service.poll(board, boardReport);
  const report = (firmwareVersion, lastUpdated, deviceAuth = board.uid) => db.data.set(latest, {
    device_auth_uid: deviceAuth, ownershipEpoch: board.ownershipEpoch, lastUpdated: new Date(lastUpdated), firmwareVersion,
  });
  report('3.2.6', startTime - 1);
  assert.equal((await service.info('buyer', boardId)).ready, true);
  report('3.2.6', startTime + 1, 'old-device');
  assert.equal((await service.info('buyer', boardId)).ready, true);
  advance(1000);
  report('3.2.6', startTime + 1000);
  assert.deepEqual(await service.info('buyer', boardId), {
    ready: false, currentVersion: '3.2.6', availableVersion: null, releaseNotes: [], canUpdate: true, job: null,
  });
  await assert.rejects(service.install('buyer', boardId, installIntent), { status: 409 });
  report('3.2.7', startTime + 1000);
  await service.install('buyer', boardId, installIntent);
  const { job } = await service.poll(board, boardReport);
  await service.image(board, job.id);
  advance(1000);
  report('3.2.8', startTime + 2000);
  assert.deepEqual(await service.info('buyer', boardId), {
    ready: true, currentVersion: '3.2.7', availableVersion: null, releaseNotes: [], canUpdate: true,
    job: { version: '3.2.8', state: 'downloading', progress: { stage: 'downloading', bytesSent: 0, totalBytes: stableImage.size } },
  });
  await service.poll(board, { ...boardReport, jobId: job.id, result: 'installed', version: '3.2.8' });
  assert.equal((await service.info('buyer', boardId)).currentVersion, '3.2.8');
});

test('a negative live bootloader attestation blocks OTA even when the version has not changed', async () => {
  const { board, db, service } = otaFixture();
  await service.poll(board, boardReport);
  const readout = { ...db.data.get(latest), firmwareVersion: boardReport.version, lastUpdated: new Date(startTime + 1000) };
  db.data.set(latest, { ...readout, firmwareOtaReady: false });
  assert.equal((await service.info('buyer', boardId)).ready, false);
  await assert.rejects(service.install('buyer', boardId, installIntent), { status: 409 });
  db.data.set(latest, { ...readout, firmwareOtaReady: true });
  await service.install('buyer', boardId, installIntent);
  const { job } = await service.poll(board, boardReport);
  const { lease } = await service.image(board, job.id);
  db.data.set(latest, { ...readout, firmwareOtaReady: false });
  await assert.rejects(service.confirmDownload(board, job.id, lease), { status: 403 });
});

test('OTA lets interrupted downloads retry, caps attempts, and expires unclaimed jobs', async () => {
  const { board, service, advance } = otaFixture();
  await service.poll(board, boardReport);
  await service.install('buyer', boardId, installIntent);
  const { job } = await service.poll(board, boardReport);
  for (let attempt = 0; attempt < 3; attempt++) {
    await service.image(board, job.id);
    assert.deepEqual(await service.poll(board, boardReport), { job: null });
    advance(120_001);
    assert.deepEqual(await service.poll(board, boardReport), { job: attempt < 2 ? job : null });
  }
  assert.equal((await service.info('buyer', boardId)).job.state, 'failed');
  await service.install('buyer', boardId, installIntent);
  advance(6 * 60 * 60_000 + 1);
  assert.equal((await service.info('buyer', boardId)).job.state, 'expired');
  assert.deepEqual(await service.poll(board, boardReport), { job: null });
  await assert.rejects(service.image(board, job.id), { status: 403 });
});

test('OTA progress is monotonic for one lease and resets when a download is retried', async () => {
  const { board, service, advance } = otaFixture();
  await service.poll(board, boardReport);
  await service.install('buyer', boardId, installIntent);
  const readProgress = async () => (await service.info('buyer', boardId)).job.progress;
  assert.deepEqual(await readProgress(), { stage: 'waiting', bytesSent: 0, totalBytes: stableImage.size });
  const { job } = await service.poll(board, boardReport);
  assert.equal((await readProgress()).stage, 'waiting');
  const first = await service.image(board, job.id);
  assert.equal((await readProgress()).stage, 'downloading');
  await service.recordProgress(board, job.id, first.lease, 32768);
  await service.recordProgress(board, job.id, first.lease, 10);
  await service.recordProgress(board, job.id, first.lease, stableImage.size + 1);
  assert.equal((await readProgress()).bytesSent, 32768);
  advance(120_001);
  await assert.rejects(service.confirmDownload(board, job.id, first.lease), { status: 409 });
  assert.deepEqual(await service.poll(board, boardReport), { job });
  const second = await service.image(board, job.id);
  await service.recordProgress(board, job.id, first.lease, stableImage.size);
  assert.deepEqual(await readProgress(), { stage: 'downloading', bytesSent: 0, totalBytes: stableImage.size });
  await service.confirmDownload(board, job.id, second.lease);
  await service.recordProgress(board, job.id, second.lease, stableImage.size);
  assert.equal((await readProgress()).stage, 'restarting');
  assert.equal((await service.info('buyer', boardId)).job.state, 'downloading');
  await service.poll(board, { ...boardReport, version: job.version, jobId: job.id, result: 'installed' });
  assert.equal((await service.info('buyer', boardId)).job.state, 'installed');
  assert.equal(await readProgress(), undefined);
});

test('prerelease installs are rejected and previously queued prerelease images are revoked', async () => {
  const { board, db, service } = otaFixture();
  await service.poll(board, boardReport);
  assert.equal((await service.info('buyer', boardId)).availableVersion, stableImage.version);
  await assert.rejects(service.install('buyer', boardId, { ...installIntent, channel: 'test' }), { status: 400 });
  await assert.rejects(service.install('buyer', boardId, { ...installIntent, channel: 'test', mode: 'restore' }), { status: 400 });
  await service.install('buyer', boardId, installIntent);
  const { job } = await service.poll(board, boardReport);
  const { lease } = await service.image(board, job.id);
  const old = db.data.get(registry);
  const oldEntry = { ...old.firmwareUpdate, job: { ...old.firmwareUpdate.job, channel: 'test' } };
  db.data.set(registry, { ...old, firmwareUpdate: oldEntry });
  await assert.rejects(service.confirmDownload(board, job.id, lease), { status: 403 });
  assert.deepEqual(await service.poll(board, boardReport), { job: null });
  await assert.rejects(service.image(board, job.id), { status: 403 });
  assert.equal((await service.info('buyer', boardId)).job.state, 'failed');
  db.data.set(registry, { ...old, firmwareUpdate: { ...oldEntry, currentVersion: '3.2.8',
    job: { ...oldEntry.job, state: 'installed' },
  } });
  assert.deepEqual((await service.info('buyer', boardId)).job, { version: '3.2.8', state: 'installed' });
});

test('restore catalog stays scoped to the first owner, current firmware support, and older stable versions', async () => {
  const history = ['3.2.8', '3.2.10', '3.2.7', 'unofficial', '3.2.11', '3.2.9'];
  let catalogReads = 0;
  const { board, db, service } = otaFixture({ getStableHistory: async () => { catalogReads++; return history; } });
  await service.poll(board, { ...boardReport, restoreSupported: true });
  assert.deepEqual(await service.releases('buyer', boardId), { previousVersion: null, versions: [] });
  assert.equal(catalogReads, 0);
  const capable = { ...boardReport, version: '3.2.10', restoreSupported: true };
  await service.poll(board, capable);
  assert.equal((await service.info('buyer', boardId)).canRestore, true);
  assert.equal((await service.info('partner', boardId)).canRestore, undefined);
  await assert.rejects(service.releases('partner', boardId), { status: 403 });
  await assert.rejects(service.releases('stranger', boardId), { status: 404 });

  // A record from before the catalog feature can recover its previous version from the confirmed job.
  const record = db.data.get(registry);
  const { previousVersion, ...stored } = record.firmwareUpdate;
  db.data.set(registry, { ...record, firmwareUpdate: { ...stored,
    job: { state: 'installed', version: capable.version, fromVersion: '3.2.8' },
  } });
  await service.poll(board, { ...boardReport, version: capable.version });
  assert.deepEqual(await service.releases('buyer', boardId), { previousVersion: '3.2.8', versions: ['3.2.9', '3.2.8'] });
  history.splice(0, 1);
  assert.deepEqual(await service.releases('buyer', boardId), { previousVersion: null, versions: ['3.2.9'] });
  db.data.set(registry, { ...db.data.get(registry), ownershipEpoch: 4, authReadyEpoch: 4 });
  await service.poll({ ...board, ownershipEpoch: 4 }, { ...boardReport, version: capable.version });
  assert.equal((await service.info('buyer', boardId)).canRestore, undefined);
  assert.deepEqual(await service.releases('buyer', boardId), { previousVersion: null, versions: [] });
});

test('a previously installed stable version survives a later failed firmware attempt', async () => {
  const stable = { ...stableImage, version: '3.2.11' };
  const { board, db, service } = otaFixture({ getLatest: async () => stable, getStableHistory: async () => ['3.2.8', '3.2.9'] });
  const capable = { ...boardReport, version: '3.2.10', restoreSupported: true };
  await service.poll(board, capable);
  const record = db.data.get(registry);
  const { previousVersion, ...stored } = record.firmwareUpdate;
  db.data.set(registry, { ...record, firmwareUpdate: { ...stored,
    job: { state: 'installed', version: capable.version, fromVersion: '3.2.9' },
  } });
  await service.install('buyer', boardId, { ...installIntent, version: stable.version });
  const { job } = await service.poll(board, capable);
  await service.poll(board, { ...capable, jobId: job.id, result: 'failed' });
  assert.equal((await service.info('buyer', boardId)).job.state, 'failed');
  assert.deepEqual(await service.releases('buyer', boardId), { previousVersion: '3.2.9', versions: ['3.2.9', '3.2.8'] });
});

test('restore queues an exact stable release and uses its own signed offer and normal boot confirmation', async () => {
  const { board, service } = otaFixture({ getStableHistory: async () => [stableImage.version],
    getStableRelease: async version => ({ ...stableImage, version }),
  });
  const capable = { ...boardReport, version: '3.2.10', restoreSupported: true };
  const restore = { ...installIntent, mode: 'restore' };
  await service.poll(board, { ...boardReport, version: capable.version });
  await assert.rejects(service.install('buyer', boardId, restore), { status: 409 });
  await service.poll(board, capable);
  await assert.rejects(service.install('partner', boardId, restore), { status: 403 });
  await assert.rejects(service.install('buyer', boardId, { ...restore, ownershipEpoch: 2 }), { status: 409 });
  await assert.rejects(service.install('buyer', boardId, { ...restore, version: '3.2.7' }), { status: 409 });
  await assert.rejects(service.install('buyer', boardId, { ...restore, version: '3.2.9' }), { status: 409 });
  await assert.rejects(service.install('buyer', boardId, { ...restore, version: '3.2.11' }), { status: 409 });
  await assert.rejects(service.install('buyer', boardId, installIntent), { status: 409 });
  const accepted = await service.install('buyer', boardId, restore);
  assert.equal(accepted.job.mode, 'restore');
  assert.deepEqual((await service.install('buyer', boardId, restore)).job, accepted.job);
  await assert.rejects(service.install('buyer', boardId, installIntent), { status: 409 });

  const { job } = await service.poll(board, { ...boardReport, version: capable.version });
  const material = [firmwareModel, boardId, 3, job.id, restore.version, stableImage.size, stableImage.sha256].join('\n');
  assert.equal(job.mode, 'restore');
  assert.equal(job.proof, proof('hygrow-ota-restore-v1\n' + material));
  assert.notEqual(job.proof, proof('hygrow-ota-v1\n' + material));
  const { url, lease } = await service.image(board, job.id);
  assert.match(url, /\/firmware-v3\.2\.8\//);
  await service.confirmDownload(board, job.id, lease);
  assert.deepEqual(await service.poll(board, { ...boardReport, version: restore.version, jobId: job.id, result: 'installed' }), { job: null });
  const installed = await service.info('buyer', boardId);
  assert.equal(installed.currentVersion, restore.version);
  assert.equal(installed.canRestore, undefined);
  assert.deepEqual(installed.job, { version: restore.version, state: 'installed', mode: 'restore' });
  assert.deepEqual((await service.install('buyer', boardId, restore)).job, installed.job);
});

test('a withdrawn stable release and a capability revoked during lookup cannot queue a restore', async () => {
  let image = null;
  let handleLookup = async () => image;
  const { board, db, service } = otaFixture({
    getStableHistory: async () => ['3.2.8'],
    getStableRelease: () => handleLookup(),
  });
  const capable = { ...boardReport, version: '3.2.10', restoreSupported: true };
  const restore = { ...installIntent, mode: 'restore' };
  await service.poll(board, capable);
  assert.deepEqual((await service.releases('buyer', boardId)).versions, ['3.2.8']);
  await assert.rejects(service.install('buyer', boardId, restore), { status: 409 });

  let unblock;
  let started;
  const blocked = new Promise(resolve => { unblock = resolve; });
  const lookupStarted = new Promise(resolve => { started = resolve; });
  image = stableImage;
  handleLookup = async () => { started(); await blocked; return image; };
  const install = service.install('buyer', boardId, restore);
  await lookupStarted;
  await service.poll(board, { ...capable, restoreSupported: false });
  unblock();
  await assert.rejects(install, { status: 409 });
  assert.equal(db.data.get(registry).firmwareUpdate.job, null);
});

test('firmware streaming aborts on a substituted digest, oversized asset, or revoked download', async () => {
  const chunks = [Buffer.from('first'), Buffer.from('last')];
  const body = Buffer.concat(chunks);
  const image = { sha256: createHash('sha256').update(body).digest('hex'), size: body.length };
  const stream = (metadata, confirmDownload = async () => {}) => verifiedFirmwareImage(chunks, metadata, confirmDownload, new AbortController().signal);
  assert.deepEqual(await Array.fromAsync(stream(image)), chunks);
  await assert.rejects(Array.fromAsync(stream({ ...image, size: image.size - 1 })), { status: 503 });
  await assert.rejects(Array.fromAsync(stream({ ...image, size: image.size + 1 })), { status: 503 });
  const replaced = stream({ ...image, sha256: '00'.repeat(32) });
  assert.deepEqual(await replaced.next(), { value: chunks[0], done: false });
  await assert.rejects(replaced.next(), { status: 503 });
  const revoked = stream(image, async () => { throw Object.assign(new Error('Owner changed'), { status: 403 }); });
  assert.deepEqual(await revoked.next(), { value: chunks[0], done: false });
  await assert.rejects(revoked.next(), { status: 403 });
});

test('the firmware proxy only follows expected GitHub asset redirects', async () => {
  const origin = 'https://github.com/Vaibhavsh0120/HyGrow_IoT/releases/download/firmware-v3.2.8/hygrow-esp32-s3-n16r8.bin';
  const signal = new AbortController().signal;
  const stream = await fetchFirmwareImage(origin, signal, async url => url.hostname === 'github.com'
    ? Response.redirect('https://release-assets.githubusercontent.com/download', 302) : new Response('bin'));
  assert.equal(await stream.text(), 'bin');
  await assert.rejects(fetchFirmwareImage(origin, signal, async url => {
    assert.equal(url.hostname, 'github.com');
    return Response.redirect('https://127.0.0.1/blocked', 302);
  }), { status: 503 });
});

test('the Coolify device router serves a verified firmware image only to that board', async t => {
  const bytes = Buffer.alloc(65536, 42);
  const image = { version: '3.2.8', sha256: createHash('sha256').update(bytes).digest('hex'), size: bytes.length };
  const { board, db, service } = otaFixture({ getLatest: async () => image });
  const tokens = {
    board, owner: { uid: 'buyer', role: 'farmer' },
    partner: { uid: 'partner', role: 'farmer' }, visitor: { uid: 'partner', role: 'customer' },
  };
  const deviceRouter = createDeviceSetupRouter({ database: async () => db,
    authenticate(req, res, next) {
      const user = tokens[req.headers.authorization?.slice(7)];
      if (!user) return res.sendStatus(401);
      req.user = user;
      next();
    },
    firmwareService: () => service,
    async downloadFirmwareImage() { return new Response(bytes, { headers: { 'content-length': String(bytes.length) } }); },
  });
  const server = createCoolifyApp({}, { deviceRouter }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port + '/api/device-setup';
  const send = (path, token, body, method = body ? 'POST' : 'GET') => fetch(base + path, { method,
    headers: { authorization: 'Bearer ' + token, ...(body && { 'content-type': 'application/json' }) },
    ...(body && { body: JSON.stringify(body) }),
  });
  const ownerPath = '/devices/' + boardId + '/firmware';
  assert.equal((await send(ownerPath, 'board')).status, 403);
  assert.equal((await send(ownerPath, 'visitor')).status, 403);
  assert.equal((await send('/firmware/poll', 'owner', boardReport)).status, 403);
  assert.equal((await send('/firmware/poll', 'board', boardReport)).status, 200);
  const releases = await send(ownerPath + '/releases', 'owner');
  assert.equal(releases.status, 200);
  assert.deepEqual(await releases.json(), { previousVersion: null, versions: [] });
  assert.equal((await send(ownerPath + '/releases', 'partner')).status, 403);
  const preview = await send(ownerPath, 'owner', installIntent);
  assert.equal(preview.status, 200);
  assert.equal((await preview.json()).job.state, 'queued');
  const lease = await send('/firmware/poll', 'board', boardReport);
  const { job } = await lease.json();
  const imagePath = '/firmware/image/' + job.id;
  assert.equal((await send(imagePath, 'owner')).status, 403);
  assert.equal((await send(imagePath, 'board', undefined, 'HEAD')).status, 405);
  const response = await send(imagePath, 'board');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('content-length'), String(bytes.length));
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
  const downloaded = await send(ownerPath, 'owner');
  assert.deepEqual((await downloaded.json()).job, { version: image.version, state: 'downloading',
    progress: { stage: 'restarting', bytesSent: bytes.length, totalBytes: bytes.length } });
});

function fixture(initialTime = startTime) {
  let time = initialTime;
  const db = store({ [registry]: { deviceId: boardId, hardwareId: 'esp32-01', bootstrapKey, ownerUid: null, ownershipEpoch: 0, resetCounter: -1 } });

  const service = createDeviceSetupService(db, { now: () => time, deviceCredentials: fixtureCredentials });
  return { db, service, advance(ms) { time += ms; return time; } };
}

function hello(counter, nonce = 'ab') {
  const challenge = nonce.repeat(16);
  return {
    deviceId: boardId, resetCounter: counter, challenge,
    proof: proof('pair-v1\n' + boardId + '\n' + counter + '\n' + challenge),
  };
}

function complete(claim) {
  return {
    deviceId: boardId, claimId: claim.claimId,
    proof: proof('complete-v1\n' + boardId + '\n' + claim.claimId),
  };
}

function unseal(sealed) {
  const cipher = createDecipheriv('aes-256-gcm', Buffer.from(bootstrapKey, 'hex'), Buffer.from(sealed.iv, 'hex'));
  cipher.setAuthTag(Buffer.from(sealed.tag, 'hex'));
  return JSON.parse(Buffer.concat([cipher.update(Buffer.from(sealed.ciphertext, 'hex')), cipher.final()]));
}

async function pair(service, uid, counter = 0, nonce = 'ab') {
  const claim = await service.claim(uid, hello(counter, nonce));
  return service.complete(complete(claim));
}

const cycleInput = { crop: 'Methi', plantingDate: '2026-11-29', timeZone: 'Asia/Kolkata', targets: { ph: { min: 5.5, max: 6.5 } } };
const deviceUser = identity => fixtureCredentials.verify(identity.backendToken);
const rejected = status => error => error.status === status;

test('threshold edits update only the current crop and its device', async () => {
  const { db, service } = fixture();
  await pair(service, 'owner');
  db.data.set('deviceRegistry/grow-02', { ...db.data.get(registry), deviceId: 'grow-02', ownershipEpoch: 2, authReadyEpoch: 2 });
  const cycle = await service.startCycle('owner', boardId, cycleInput);
  const other = await service.startCycle('owner', 'grow-02', cycleInput);
  const targets = { temperature: { min: 18, max: 29 }, waterLevel: { min: 25, max: 95 } };
  const payload = { ownershipEpoch: cycle.ownershipEpoch, targets };

  await assert.rejects(service.updateCycleTargets('other-owner', boardId, cycle.id, payload), rejected(404));
  await assert.rejects(service.updateCycleTargets('owner', boardId, other.id, payload), rejected(409));
  await assert.rejects(service.updateCycleTargets('owner', boardId, cycle.id, { ...payload, ownershipEpoch: 2 }), rejected(409));
  await assert.rejects(service.updateCycleTargets('owner', boardId, cycle.id, { ...payload, targets: { ph: { min: 6, max: 16 } } }), rejected(400));
  await assert.rejects(service.updateCycleTargets('owner', boardId, cycle.id, { ...payload, targets: { humidity: { min: 80, max: 20 } } }), rejected(400));

  assert.deepEqual((await service.updateCycleTargets('owner', boardId, cycle.id, payload)).targets, targets);
  assert.deepEqual((await service.listCycles('owner', boardId))[0].targets, targets);
  assert.deepEqual((await service.listCycles('owner', 'grow-02'))[0].targets, cycleInput.targets);
  const owned = await service.devices('owner');
  assert.deepEqual(owned.find(device => device.deviceId === boardId).activeTargets, targets);
  assert.deepEqual(owned.find(device => device.deviceId === 'grow-02').activeTargets, cycleInput.targets);
  await service.updateCycleTargets('owner', boardId, cycle.id, { ...payload, targets: {} });
  assert.deepEqual((await service.listCycles('owner', boardId))[0].targets, {});
  await service.harvestCycle('owner', boardId, cycle.id);
  await service.startCycle('owner', boardId, cycleInput);
  await assert.rejects(service.updateCycleTargets('owner', boardId, cycle.id, payload), rejected(409));
});

test('crop observations belong to the original cycle owner and retry without duplicate notes', async () => {
  const { service, advance } = fixture(Date.parse('2026-11-29T20:00:00Z'));
  await pair(service, 'owner');
  const cycle = await service.startCycle('owner', boardId, cycleInput);
  const input = { id: '0a3136bf-bea7-4d9d-b34b-c6074d0bf218', notes: '  New leaves  ', stage: 'Seedling' };
  const first = await service.createObservation('owner', boardId, cycle.id, input);
  assert.equal(first.notes, 'New leaves');
  assert.equal(first.dateString, '2026-11-30');
  assert.equal(first.ownershipEpoch, cycle.ownershipEpoch);
  await assert.rejects(service.createObservation('owner', boardId, cycle.id, { ...input, imageUrl: 'https://example.test/photo' }), rejected(400));
  await assert.rejects(service.createObservation('owner', boardId, cycle.id, { ...input, notes: ' ' }), rejected(400));
  await assert.rejects(service.listObservations('owner', 'other-board', cycle.id), rejected(404));
  await assert.rejects(service.listObservations('other-owner', boardId, cycle.id), rejected(404));
  advance(1000);
  assert.deepEqual(await service.createObservation('owner', boardId, cycle.id, input), first);
  await assert.rejects(service.createObservation('owner', boardId, cycle.id, { ...input, notes: 'Different notes' }), rejected(409));
  await service.harvestCycle('owner', boardId, cycle.id);
  assert.deepEqual(await service.listObservations('owner', boardId, cycle.id), [first]);
  assert.deepEqual(await service.createObservation('owner', boardId, cycle.id, input), first);
  await assert.rejects(service.createObservation('owner', boardId, cycle.id, { ...input, id: '370ba86b-8d2f-457e-acb8-889d42564f8d' }), rejected(409));
  await service.release('owner', boardId);
  assert.deepEqual(await service.listObservations('owner', boardId, cycle.id), [first]);
});

test('a direct board keeps its upload credentials when a paired account leaves', async () => {
  let now = startTime;
  const { db } = fixture();
  const credentials = createDeviceCredentials('a1'.repeat(32), () => now);
  const service = createDeviceSetupService(db, { now: () => now, deviceCredentials: credentials });
  const board = await pair(service, 'farmer');
  assert.equal(credentials.verify(board.backendToken).uid, board.firebaseUid);
  assert.equal(Object.hasOwn(board, 'customToken'), false);
  assert.equal((await service.devices('farmer'))[0].deviceId, boardId);
  await assert.rejects(service.latest('other-farmer', boardId), rejected(404));
  now += board.expiresIn * 1000 + 1;
  assert.throws(() => credentials.verify(board.backendToken), rejected(401));
  const request = { deviceId: boardId, ownershipEpoch: 1, timestamp: now, proof: proof('token-v1\n' + boardId + '\n1\n' + now) };
  const renewed = await service.renew(request);
  assert.equal(credentials.verify(renewed.backendToken).ownershipEpoch, 1);
  await service.release('farmer', boardId);
  await assert.rejects(service.latest('farmer', boardId), rejected(404));
  assert.equal(credentials.verify((await service.renew(request)).backendToken).ownershipEpoch, 1);
});

test('an enrolled board has one active claim and completes with a scoped device token', async () => {
  const { service } = fixture();
  await assert.rejects(service.claim('alice', { ...hello(0), proof: '42'.repeat(32) }), rejected(401));
  const attempts = await Promise.allSettled([service.claim('alice', hello(0)), service.claim('bob', hello(0))]);
  assert.deepEqual(attempts.map(result => result.status), ['fulfilled', 'rejected']);
  assert.equal(attempts[1].reason.status, 409);

  const claim = attempts[0].value;
  const retry = await service.claim('alice', hello(0));
  assert.equal(retry.pairingKey, claim.pairingKey);
  const board = unseal(claim.sealed);
  assert.match(board.ownerUid, /^hygrow-device-/);
  assert.equal(board.claimId, claim.claimId);
  assert.equal(board.pairingKey, claim.pairingKey);
  assert.equal(board.deviceId, boardId);
  const result = await service.complete(complete(claim));
  assert.equal(result.ownershipEpoch, 1);
  assert.equal(deviceUser(result).hygrowDevice, true);

  assert.equal((await service.devices('alice'))[0].lanKey, board.lanKey);
  assert.deepEqual(await service.devices('bob'), []);
  assert.deepEqual(await service.complete(complete(claim)), result);
});

test('Bluetooth setup survives scanning and failed router joins, then expires without granting access', async () => {
  const { service, advance } = fixture();
  const attempt = { ...hello(0), bleSession: 1 };
  const claim = await service.claim('alice', attempt);
  assert.equal(unseal(claim.sealed).expiresAt, startTime + 600_000);
  assert.equal(unseal(claim.sealed).exclusiveUntil, undefined);
  advance(180_000);
  assert.deepEqual(await service.devices('alice'), []);
  assert.equal((await service.claim('alice', attempt)).pairingKey, claim.pairingKey);
  await assert.rejects(service.claim('bob', attempt), rejected(409));
  await service.complete(complete(claim));
  const second = await service.claim('bob', { ...hello(0, 'bb'), bleSession: 1 });
  advance(600_000);
  await assert.rejects(service.complete(complete(second)), rejected(409));
  assert.deepEqual(await service.devices('bob'), []);
  assert.equal((await service.owners('alice', boardId)).length, 1);
});

test('only a fresh signed Bluetooth connection can replace an abandoned setup', async () => {
  const { service, advance } = fixture();
  const first = await service.claim('alice', { ...hello(0), bleSession: 1 });
  const resume = { ...hello(0, 'ac'), bleSession: 1 };
  await assert.rejects(service.claim('bob', resume), rejected(409));
  await assert.rejects(service.claim('alice', { ...resume, proof: '00'.repeat(32) }), rejected(401));
  const retry = await service.claim('alice', resume);
  await assert.rejects(service.complete(complete(first)), rejected(409));
  advance(120_001);
  const second = await service.claim('bob', { ...hello(0, 'cc'), bleSession: 1 });
  await assert.rejects(service.complete(complete(retry)), rejected(409));
  await service.complete(complete(second));
  assert.deepEqual(await service.devices('alice'), []);
});

test('cancel is scoped to the signed-in account and the exact unfinished attempt', async () => {
  const { db, service } = fixture();
  const app = express();
  app.use(createDeviceSetupRouter({ database: async () => db, service: () => service,
    authenticate: (req, res, next) => authenticated(req, res, () => { req.user.role = 'farmer'; next(); }) }));
  const attempt = { ...hello(0), bleSession: 1 };
  const claim = await service.claim('buyer', attempt);
  const cancellation = { deviceId: boardId, claimId: claim.claimId };
  await service.cancelClaim('other', cancellation);
  await assert.rejects(service.claim('other', attempt), rejected(409));
  assert.equal((await request(app, '/claim/cancel', cancellation)).status, 200);
  const retry = await service.claim('buyer', attempt);
  assert.notEqual(retry.claimId, claim.claimId);
  await service.cancelClaim('buyer', cancellation);
  await assert.rejects(service.complete(complete(claim)), rejected(409));
  await service.complete(complete(retry));
  await service.cancelClaim('buyer', { deviceId: boardId, claimId: retry.claimId });
  assert.equal((await service.devices('buyer')).length, 1);
  await assert.rejects(service.cancelClaim('buyer', { deviceId: boardId }), rejected(400));
});

test('transferring the first-owner role keeps both memberships and their crop cycles', async () => {
  const { service } = fixture();
  await pair(service, 'alice');
  await pair(service, 'bob', 0, 'bc');
  const first = await service.startCycle('alice', boardId, cycleInput);
  const second = await service.startCycle('bob', boardId, { ...cycleInput, crop: 'Lettuce' });
  await assert.rejects(service.transferOwnership('bob', boardId, { accountId: 'alice', ownershipEpoch: 1 }), rejected(403));
  await assert.rejects(service.transferOwnership('alice', boardId, { accountId: 'eve', ownershipEpoch: 1 }), rejected(404));
  await assert.rejects(service.transferOwnership('alice', boardId, { accountId: 'bob', ownershipEpoch: 2 }), rejected(409));
  await service.transferOwnership('alice', boardId, { accountId: 'bob', ownershipEpoch: 1 });
  assert.deepEqual((await service.owners('bob', boardId)).map(({ id, isFirst }) => [id, isFirst]),
    [['bob', true], ['alice', false]]);
  assert.equal((await service.devices('alice'))[0].activeCycleId, first.id);
  assert.equal((await service.devices('bob'))[0].activeCycleId, second.id);
  await assert.rejects(service.release('alice', boardId, 'bob'), rejected(403));
});

test('transferring ownership back before the next poll cannot revive a queued or downloading update', async () => {
  for (const downloading of [false, true]) {
    const { service: firmware, db, board } = otaFixture();
    const setup = createDeviceSetupService(db, { now: () => startTime });
    await firmware.poll(board, boardReport);
    await firmware.install('buyer', boardId, installIntent);
    const { id } = db.data.get(registry).firmwareUpdate.job;
    let lease;
    if (downloading) {
      await firmware.poll(board, boardReport);
      ({ lease } = await firmware.image(board, id));
    }
    await setup.transferOwnership('buyer', boardId, { accountId: 'partner', ownershipEpoch: 3 });
    await setup.transferOwnership('partner', boardId, { accountId: 'buyer', ownershipEpoch: 3 });
    assert.equal((await firmware.info('buyer', boardId)).job.state, 'failed');
    if (lease) await assert.rejects(firmware.confirmDownload(board, id, lease), { status: 403 });
    assert.deepEqual(await firmware.poll(board, boardReport), { job: null });
    await firmware.install('buyer', boardId, installIntent);
    assert.notEqual((await firmware.poll(board, boardReport)).job.id, id);
  }
});

test('only the primary owner leaving cancels an active firmware request', async () => {
  for (const leaving of ['buyer', 'partner']) {
    const { service: firmware, db, board } = otaFixture();
    const setup = createDeviceSetupService(db, { now: () => startTime });
    await firmware.poll(board, boardReport);
    await firmware.install('buyer', boardId, installIntent);
    await setup.release(leaving, boardId);
    assert.equal(db.data.get(registry).firmwareUpdate.job.state, leaving === 'buyer' ? 'failed' : 'queued');
    assert.equal(Boolean((await firmware.poll(board, boardReport)).job), leaving !== 'buyer');
  }
});

test('stale leave and owner removal requests cannot end crops on a new pairing', async () => {
  const { db, service } = fixture();
  const app = express();
  app.use(createDeviceSetupRouter({ database: async () => db, service: () => service,
    authenticate: (req, res, next) => authenticated(req, res, () => { req.user.role = 'farmer'; next(); }) }));
  app.use(errorHandler);
  await pair(service, 'buyer');
  await pair(service, 'partner', 0, 'ac');
  await pair(service, 'buyer', 1, 'ad');
  await pair(service, 'partner', 1, 'ae');
  const remove = suffix => request(app, '/devices/' + boardId + suffix, undefined, { method: 'DELETE' });
  for (const [uid, suffix] of [['buyer', ''], ['partner', '/owners/partner']]) {
    const crop = await service.startCycle(uid, boardId, cycleInput);
    assert.equal((await remove(suffix + '?ownershipEpoch=1')).status, 409);
    for (const invalid of ['', '0', '2x', '2&ownershipEpoch=2', '9007199254740992']) {
      assert.equal((await remove(suffix + '?ownershipEpoch=' + invalid)).status, 400);
    }
    assert.equal((await service.devices(uid))[0].activeCycleId, crop.id);
  }
  assert.equal((await remove('/owners/partner?ownershipEpoch=2')).status, 200);
  assert.deepEqual(await service.devices('partner'), []);
  assert.equal((await remove('?ownershipEpoch=2')).status, 200);
  assert.deepEqual(await service.devices('buyer'), []);
  // Older apps omit the epoch on both DELETE endpoints.
  await pair(service, 'buyer', 1, 'af');
  await pair(service, 'partner', 1, 'ba');
  assert.equal((await remove('/owners/partner')).status, 200);
  assert.equal((await remove('')).status, 200);
});

test('BOOT reset closes old live access, and keeps the stable device UID and prior crop history', async () => {
  const { service, advance } = fixture();
  const first = await pair(service, 'alice');
  const crop = await service.startCycle('alice', boardId, cycleInput);
  const retained = await pair(service, 'alice', 0, 'ac');
  assert.equal(retained.ownershipEpoch, 1);

  const bob = await pair(service, 'bob', 0, 'ad');
  assert.equal(bob.ownershipEpoch, 1);

  advance(1000);
  const claim = await service.claim('bob', hello(1, 'be'));
  assert.deepEqual(await service.devices('alice'), []);
  assert.equal((await service.listAllCycles('alice'))[0].status, 'ended');
  const second = await service.complete(complete(claim));
  assert.equal(second.firebaseUid, first.firebaseUid);
  assert.equal(second.ownershipEpoch, 2);
  assert.deepEqual(await service.complete(complete(claim)), second);

  assert.equal((await service.listCycles('alice', boardId))[0].id, crop.id);
  assert.deepEqual(await service.listAllCycles('bob'), []);
  await assert.rejects(service.rename('alice', boardId, { name: 'Previous owner' }), rejected(404));
});

test('a second owner can pair an existing board and only the first owner can remove others', async () => {
  const { service, db, advance } = fixture();
  const first = await pair(service, 'alice');
  const registered = db.data.get(registry);
  const { members, memberUids, firstOwnerUid, pairingIdentity, ...oldRegistration } = registered;
  db.data.set(registry, { ...oldRegistration, ownerUid: 'alice', ownerSince: startTime, name: 'My board' });

  const aliceCrop = await service.startCycle('alice', boardId, cycleInput);
  advance(1000);
  const bobClaim = await service.claim('bob', hello(0, 'bc'));
  const claim = unseal(bobClaim.sealed);
  assert.equal(claim.ownershipEpoch, first.ownershipEpoch);
  assert.equal(claim.ownerUid, 'alice');
  assert.equal(claim.lanKey, registered.lanKey);
  assert.deepEqual(await service.devices('bob'), []);
  await service.complete(complete(bobClaim));

  await assert.rejects(service.owners('eve', boardId), rejected(404));
  const aliceView = await service.owners('alice', boardId);
  assert.deepEqual(aliceView.map(({ id, isFirst, canRemove }) => [id, isFirst, canRemove]),
    [['alice', true, false], ['bob', false, true]]);
  assert.equal((await service.owners('bob', boardId)).some(owner => owner.canRemove), false);
  await assert.rejects(service.release('bob', boardId, 'alice'), rejected(403));

  const bobCrop = await service.startCycle('bob', boardId, { ...cycleInput, crop: 'Lettuce' });
  const capture = advance(1000);
  await service.telemetry(deviceUser(first), upload(first.ownershipEpoch, capture, sensorStatus(1, 22)));
  assert.equal((await service.latest('bob', boardId)).owner_uid, 'bob');
  assert.equal((await service.logs('bob', boardId, bobCrop.id))[0].readings.temperature, 22);
  assert.equal((await service.logs('alice', boardId, aliceCrop.id))[0].readings.temperature, 22);

  await service.release('alice', boardId, 'bob');
  assert.deepEqual(await service.devices('bob'), []);
  await assert.rejects(service.latest('bob', boardId), rejected(404));
  assert.equal((await service.listCycles('bob', boardId))[0].status, 'ended');
  assert.equal((await service.listCycles('alice', boardId))[0].status, 'active');
});

test('a released or expired board claim cannot issue credentials for the old owner', async () => {
  const { service, advance } = fixture();
  const claim = await service.claim('alice', hello(0));
  advance(121_000);
  await assert.rejects(service.complete(complete(claim)), rejected(409));

  const fresh = await service.claim('alice', hello(0, 'bb'));
  await service.complete(complete(fresh));
  assert.deepEqual(await service.release('alice', boardId), { released: true });
  await assert.rejects(service.complete(complete(fresh)), rejected(409));
  assert.equal((await pair(service, 'alice', 0, 'cc')).ownershipEpoch, 1);
});

test('an older management result can include a specific cycle only from the selected account', async () => {
  const records = Array.from({ length: 101 }, (_, i) => ['users/alice/deviceCycles/crop-' + i, { id: 'crop-' + i, startedAt: i }]);
  const service = createDeviceSetupService(store(Object.fromEntries(records)));
  assert.equal((await service.listAllCycles('alice')).length, 100);
  assert.equal((await service.listAllCycles('alice', 'crop-0')).at(-1).id, 'crop-0');
  assert.deepEqual(await service.listAllCycles('bob', 'crop-0'), []);
  await assert.rejects(service.listAllCycles('alice', ['crop-0']), rejected(400));
});

test('a second crop cannot start before harvest and historical log records remain available to the owner', async () => {
  const { service, advance } = fixture();
  await pair(service, 'alice');
  const results = await Promise.allSettled([
    service.startCycle('alice', boardId, cycleInput),
    service.startCycle('alice', boardId, { ...cycleInput, crop: 'Lettuce' }),
  ]);
  assert.deepEqual(results.map(result => result.status), ['fulfilled', 'rejected']);
  assert.equal(results[1].reason.status, 409);
  const harvestAt = advance(1000);
  const crop = results[0].value;
  assert.equal(Object.hasOwn(crop, 'expectedDays'), false);
  await assert.rejects(service.harvestCycle('bob', boardId, crop.id), rejected(404));
  const harvested = await service.harvestCycle('alice', boardId, crop.id);
  assert.equal(harvested.status, 'harvested');
  assert.equal(harvested.endedAt, harvestAt);
  assert.deepEqual(await service.harvestCycle('alice', boardId, crop.id), harvested);
  advance(500);
  await service.startCycle('alice', boardId, { ...cycleInput, crop: 'Lettuce' });
  assert.deepEqual((await service.listAllCycles('alice')).map(item => item.crop), ['Lettuce', 'Methi']);
});

test('a crop cycle stores and returns an optional expected growing duration', async () => {
  const { service, advance } = fixture();
  await pair(service, 'alice');
  for (const expectedDays of [null, 0, -1, 12.5, '40', Infinity]) {
    await assert.rejects(service.startCycle('alice', boardId, { ...cycleInput, expectedDays }), rejected(400));
  }
  const cycle = await service.startCycle('alice', boardId, { ...cycleInput, crop: 'Arugula', expectedDays: 40 });
  assert.equal(cycle.expectedDays, 40);
  assert.equal((await service.listCycles('alice', boardId))[0].expectedDays, 40);
  advance(1000);
  assert.equal((await service.harvestCycle('alice', boardId, cycle.id)).expectedDays, 40);
});

test('changing a crop preserves the previous cycle and rejects stale or unauthorized replacements', async () => {
  const { service, advance } = fixture();
  await pair(service, 'alice');
  const initial = await service.startCycle('alice', boardId, cycleInput);
  const replacement = { ...cycleInput, crop: 'Lettuce', replaceCycleId: initial.id };
  await assert.rejects(service.startCycle('bob', boardId, replacement), rejected(404));
  await assert.rejects(service.startCycle('alice', boardId, { ...replacement, expectedDays: 0 }), rejected(400));
  assert.equal((await service.devices('alice'))[0].activeCycleId, initial.id);
  const endedAt = advance(1000);
  const results = await Promise.allSettled([
    service.startCycle('alice', boardId, replacement),
    service.startCycle('alice', boardId, { ...replacement, crop: 'Basil' }),
  ]);
  const succeeded = results.find(result => result.status === 'fulfilled').value;
  assert.equal(results.find(result => result.status === 'rejected').reason.status, 409);
  assert.equal((await service.devices('alice'))[0].activeCycleId, succeeded.id);
  const cycles = await service.listCycles('alice', boardId);
  assert.equal(cycles.length, 2);
  assert.equal(cycles.find(cycle => cycle.id === initial.id).endedAt, endedAt);
  assert.equal(cycles.find(cycle => cycle.id === initial.id).status, 'ended');
});

function sensorStatus(sequence, reading, simulated = false) {
  const status = { enabled: true, simulated: false, state: 'healthy' };
  return {
    schemaVersion: 1, deviceId: boardId, hardwareId: 'esp32-01', bootId: 'boot-01', sampleSequence: sequence,
    sampledUptimeMs: sequence * 2000, readIntervalMs: 2000, firmwareVersion: 'test',
    temp_c: reading, humidity: 70, tds_ppm: 500, tds_comp_using_fake_water_temp: true, lux: 0,
    sensorStatus: {
      dht: { ...status, simulated }, ph: status, tds: status, water_temp: status, water_level: status, light: status,
    },
  };
}

function upload(epoch, capturedAt, status, backfill) {
  const payload = JSON.stringify({ ownershipEpoch: epoch, capturedAt, status, backfill });
  return { deviceId: boardId, payload, proof: proof('telemetry-v1\n' + payload) };
}

test('sensor days persist the stage at capture time and backfill historical gaps without replacing observations', async () => {
  const { db, service, advance } = fixture();
  const owner = 'grower';
  const principal = deviceUser(await pair(service, owner));
  const cycle = await service.startCycle(owner, boardId, cycleInput);
  const prefix = 'users/' + owner + '/deviceCycles/' + cycle.id + '/days/';
  const first = prefix + '2026-11-29';
  await service.telemetry(principal, upload(1, advance(1000), sensorStatus(1, 22)));
  assert.equal(db.data.get(first).stage, 'Germination');
  assert.equal(db.data.get(first).stageDay, 1);
  assert.equal(db.data.get(first).stageSource, 'estimated');

  const observed = prefix + '2026-12-02';
  db.data.set(observed, { dateString: '2026-12-02', stage: 'Flowering', notes: 'Seen in person', sampleCount: 2 });
  await service.telemetry(principal, upload(1, advance(6 * 86_400_000), sensorStatus(2, 24)));
  assert.equal(db.data.get(prefix + '2026-12-05').stage, 'Seedling');
  delete db.data.get(first).stage;
  delete db.data.get(first).stageDay;
  delete db.data.get(first).stageSource;
  await service.harvestCycle(owner, boardId, cycle.id);
  const days = await service.logs(owner, boardId, cycle.id);
  assert.deepEqual(days.map(day => day.stage), ['Seedling', 'Flowering', 'Germination']);
  assert.equal(db.data.get(first).stage, 'Germination');
  assert.equal(db.data.get(first).readings.temperature, 22);
  assert.equal(db.data.get(observed).notes, 'Seen in person');
  await assert.rejects(service.logs('another-grower', boardId, cycle.id), rejected(404));
});

test('automatic observation stages are dated, survive a retry, and fill blank saved notes', async () => {
  const { db, service, advance } = fixture();
  const uid = 'grower';
  await pair(service, uid);
  const cycle = await service.startCycle(uid, boardId, cycleInput);
  const input = { id: '0a3136bf-bea7-4d9d-b34b-c6074d0bf218', notes: 'New leaves', stage: '' };
  const first = await service.createObservation(uid, boardId, cycle.id, input);
  assert.equal(first.stage, 'Germination');
  assert.equal(first.stageSource, 'estimated');
  assert.equal(first.stageDay, 1);
  advance(8 * 86_400_000);
  assert.deepEqual(await service.createObservation(uid, boardId, cycle.id, input), first);
  const path = 'users/' + uid + '/deviceCycles/' + cycle.id + '/observations/' + input.id;
  db.data.set(path, { ...first, stage: '', stageDay: undefined, stageSource: undefined });
  assert.deepEqual(await service.listObservations(uid, boardId, cycle.id), [first]);
  assert.deepEqual(db.data.get(path), first);
  assert.deepEqual(await service.createObservation(uid, boardId, cycle.id, input), first);
});

test('signed telemetry preserves an explicit boolean OTA capability and omits older snapshots or non-booleans', async () => {
  const { service, advance } = fixture();
  const principal = deviceUser(await pair(service, 'owner'));
  let sequence = 0;
  for (const capability of [false, true, undefined, 'false']) {
    const captured = advance(2000);
    await service.telemetry(principal, upload(1, captured, { ...sensorStatus(++sequence, 20), firmwareOtaReady: capability }));
    const reading = await service.latest('owner', boardId);
    assert.equal(Object.hasOwn(reading, 'firmwareOtaReady'), typeof capability === 'boolean');
    assert.equal(reading.firmwareOtaReady, typeof capability === 'boolean' ? capability : undefined);
  }
});

test('presence expires by capture time, ignores replay and recovers on a new boot report', async () => {
  const { service, advance } = fixture();
  const principal = deviceUser(await pair(service, 'owner'));
  const capturedAt = advance(2000);
  const first = upload(1, capturedAt, sensorStatus(1, 20));
  const readPresence = async () => (await service.presence('owner'))[0].remainingMs;
  assert.equal(await readPresence(), 0);
  await service.telemetry(principal, first);
  assert.equal(await readPresence(), 30_000);
  assert.deepEqual(await service.presence('other'), []);
  const resumedAt = advance(31_000);
  assert.equal(await readPresence(), 0);
  await service.telemetry(principal, first);
  assert.equal(await readPresence(), 0);
  const rebooted = { ...sensorStatus(1, null), bootId: 'boot-02', uploadIntervalMs: 15_000 };
  rebooted.sensorStatus.dht = { enabled: true, simulated: false, state: 'error' };
  await service.telemetry(principal, upload(1, resumedAt, rebooted));
  assert.equal(await readPresence(), 45_000);
  assert.equal((await service.latest('owner', boardId)).sensorStatus.dht.state, 'error');
});

test('signed telemetry de-duplicates and routes late readings to the original cycle without rewinding the dashboard', async () => {
  const { service, db, advance } = fixture();
  const identity = await pair(service, 'alice');
  const token = deviceUser(identity);
  const first = await service.startCycle('alice', boardId, cycleInput);
  const firstCapture = advance(2000);
  await service.telemetry(token, upload(1, firstCapture, sensorStatus(1, 20)));
  advance(500);
  await service.harvestCycle('alice', boardId, first.id);
  advance(2000);
  const second = await service.startCycle('alice', boardId, { ...cycleInput, crop: 'Lettuce' });
  const secondCapture = advance(2000);
  const input = upload(1, secondCapture, sensorStatus(3, 27, true), [
    { capturedAt: firstCapture + 250, status: sensorStatus(2, 22) },
    { capturedAt: firstCapture, status: sensorStatus(1, 20) },
  ]);
  await service.telemetry(token, input);
  await service.telemetry(token, input);
  assert.equal(db.data.get(latest).sampleSequence, 3);
  const firstLog = (await service.logs('alice', boardId, first.id))[0];
  const secondLog = (await service.logs('alice', boardId, second.id))[0];
  assert.equal(firstLog.sampleCount, 2);
  assert.equal(firstLog.readings.temperature, 21);
  assert.equal(firstLog.readings.lightIntensity, 0);
  assert.equal(firstLog.readings.tds, undefined);
  assert.deepEqual(firstLog.trend, [{
    timestamp: firstCapture + 250, readings: { temperature: 21, humidity: 70, lightIntensity: 0 },
  }]);
  assert.equal(secondLog.sampleCount, 1);
  assert.equal(secondLog.readings.temperature, undefined);
  assert.deepEqual(secondLog.trend, [{
    timestamp: secondCapture, readings: { lightIntensity: 0 },
  }]);
  assert.equal(secondLog.cycleId, second.id);
  await assert.rejects(service.logs('bob', boardId, first.id), rejected(404));
  await assert.rejects(service.telemetry({ uid: 'alice' }, input), rejected(403));
  await assert.rejects(service.telemetry(token, { ...input, proof: 'ff'.repeat(32) }), rejected(401));
  await pair(service, 'bob', 1, 'cc');
  await assert.rejects(service.telemetry(token, input), rejected(403));
  assert.equal(await service.latest('bob', boardId), null);
  assert.equal(db.data.get(latest).sampleSequence, undefined);
});

test('intraday trends use six bounded farm-local windows and append measurements without changing daily statistics', async () => {
  const { service, db, advance } = fixture();
  const token = deviceUser(await pair(service, 'alice'));
  const cycle = await service.startCycle('alice', boardId, cycleInput);
  const beforeMidnight = Date.parse('2026-11-29T18:29:59Z');
  const midnight = Date.parse('2026-11-29T18:30:00Z');
  const hour = 60 * 60 * 1000;
  const windowTimes = Array.from({ length: 6 }, (_, index) => midnight + index * 4 * hour);
  const earlyWindowReading = midnight + hour;
  advance(windowTimes.at(-1) + 1000 - startTime);
  const backfill = [
    { capturedAt: windowTimes[4], status: sensorStatus(7, 25) },
    { capturedAt: earlyWindowReading, status: sensorStatus(3, 24) },
    { capturedAt: beforeMidnight, status: sensorStatus(1, 18) },
    ...windowTimes.slice(0, 4).map((time, index) => ({
      capturedAt: time,
      status: sensorStatus(index === 0 ? 2 : index + 3, 20 + index),
    })),
  ];
  const input = upload(1, windowTimes.at(-1), sensorStatus(8, 26), backfill);
  await service.telemetry(token, input);
  await service.telemetry(token, input);

  const [day, previousDay] = await service.logs('alice', boardId, cycle.id);
  assert.equal(day.dateString, '2026-11-30');
  assert.equal(previousDay.dateString, '2026-11-29');
  assert.deepEqual(day.trend.map(point => point.timestamp), [earlyWindowReading, ...windowTimes.slice(1)]);
  assert.deepEqual(day.trend.map(point => point.readings.temperature), [22, 21, 22, 23, 25, 26]);
  assert.equal(day.trend[0].readings.lightIntensity, 0);
  assert.equal(day.trend[0].readings.tds, undefined);
  assert.equal(day.sampleCount, 7);
  assert.equal(day.readings.temperature, (20 + 24 + 21 + 22 + 23 + 25 + 26) / 7);
  assert.equal(day.minReadings.temperature, 20);
  assert.equal(day.maxReadings.temperature, 26);
  assert.equal(day.trendBuckets, undefined);
  assert.equal(day.totals, undefined);

  const ref = 'users/alice/deviceCycles/' + cycle.id + '/days/' + day.dateString;
  const saved = db.data.get(ref);
  assert.equal(Object.keys(saved.trendBuckets).length, 6);
  assert.equal(saved.trendBuckets[0].sampleCount, 2);
  assert.deepEqual(saved.trendBuckets[0].totals.temperature, { sum: 44, count: 2 });
  delete saved.trendBuckets;
  assert.deepEqual((await service.logs('alice', boardId, cycle.id))[0].trend, []);
  assert.equal((await service.logs('alice', boardId, cycle.id))[0].sampleCount, 7);
});

test('repeated daylight-saving hours merge into one window ordered by real capture timestamps', async () => {
  const origin = Date.parse('2026-11-01T04:00:00Z');
  const { service, advance } = fixture(origin);
  const token = deviceUser(await pair(service, 'alice'));
  const cycle = await service.startCycle('alice', boardId, {
    ...cycleInput, plantingDate: '2026-11-01', timeZone: 'America/New_York',
  });
  const firstOneThirty = Date.parse('2026-11-01T05:30:00Z');
  const secondOneThirty = Date.parse('2026-11-01T06:30:00Z');
  const four = Date.parse('2026-11-01T09:00:00Z');
  advance(four - origin);
  await service.telemetry(token, upload(1, four, sensorStatus(3, 26), [
    { capturedAt: secondOneThirty, status: sensorStatus(2, 22) },
    { capturedAt: firstOneThirty, status: sensorStatus(1, 20) },
  ]));

  const [log] = await service.logs('alice', boardId, cycle.id);
  assert.equal(log.dateString, '2026-11-01');
  assert.deepEqual(log.trend.map(({ timestamp, readings }) => [timestamp, readings.temperature]), [
    [secondOneThirty, 21], [four, 26],
  ]);
});
