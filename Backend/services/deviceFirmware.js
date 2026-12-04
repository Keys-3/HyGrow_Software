import { createHash, createHmac, randomBytes } from 'node:crypto';
import { identifier, registryRef } from './deviceCycles.js';
import { firstDeviceOwner, requireDeviceMember } from './deviceAccess.js';
import { HttpError } from '../utils/errors.js';

const repository = 'Vaibhavsh0120/HyGrow_IoT';
const model = 'esp32-s3-n16r8';
const assetName = 'hygrow-esp32-s3-n16r8.bin';
const hardwarePattern = /^esp32-[0-9a-f]{12}$/;
const versionPattern = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
const idPattern = /^[a-f0-9]{32}$/;
const jobLifetime = 6 * 60 * 60_000;
const downloadLease = 120_000;
const maxDownloadAttempts = 3;
const finalStates = new Set(['installed', 'failed', 'rolled_back']);
const activeStates = new Set(['queued', 'downloading']);
const validVersion = value => typeof value === 'string' && versionPattern.test(value);
const hasDownloadLease = (job, time) => job.downloadStartedAt != null && time - job.downloadStartedAt < downloadLease;
const firmwareTag = (version, channel) => (channel === 'test' ? 'firmware-test-v' : 'firmware-v') + version;

export function newerFirmware(candidate, current) {
  if (!validVersion(candidate) || !validVersion(current)) return false;
  const installed = current.split('.').map(Number);
  return candidate.split('.').map(Number).reduce((difference, part, i) => difference || part - installed[i], 0) > 0;
}

export function parseFirmwareRelease(release, channel = 'stable') {
  const tagPrefix = firmwareTag('', channel);
  const version = typeof release?.tag_name === 'string' && release.tag_name.startsWith(tagPrefix) ? release.tag_name.slice(tagPrefix.length) : '';
  if (!validVersion(version) || release.draft !== false || release.prerelease !== (channel === 'test') || !Array.isArray(release.assets)) return null;
  const images = release.assets.filter(asset => asset?.name === assetName);
  if (images.length !== 1) return null;
  const { size, digest, state } = images[0];
  if (state !== 'uploaded' || !Number.isSafeInteger(size) || size < 64 * 1024 || size > 0x300000 ||
      typeof digest !== 'string' || !/^sha256:[a-f0-9]{64}$/.test(digest)) return null;
  return { version, size, sha256: digest.slice(7) };
}

const releaseCache = new Map();
async function firmwareRelease(path, channel) {
  const time = Date.now();
  const cached = releaseCache.get(path);
  if (cached?.until > time) return cached.value;
  for (const [entry, state] of releaseCache) if (state.until <= time) releaseCache.delete(entry);
  if (channel === 'test' && releaseCache.size >= 32) throw new HttpError(503, 'Firmware release lookup is temporarily busy.');
  const value = (async () => {
    try {
      const response = await fetch(`https://api.github.com/repos/${repository}/releases/${path}`, {
        redirect: 'error', signal: AbortSignal.timeout(8000), headers: { Accept: 'application/vnd.github+json' },
      });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error('GitHub release lookup failed.');
      return parseFirmwareRelease(await response.json(), channel);
    } catch {
      throw new HttpError(503, 'Firmware releases are temporarily unavailable.');
    }
  })();
  releaseCache.set(path, { until: time + 90_000, value });
  return value;
}

const latestFirmware = () => firmwareRelease('latest', 'stable');
const testFirmware = version => firmwareRelease('tags/' + firmwareTag(version, 'test'), 'test');

function requireFirmwareDevice(device, user) {
  if (!device || user?.hygrowDevice !== true || !device.lanKey || device.firebaseUid !== user.uid ||
      device.ownershipEpoch !== user.ownershipEpoch || device.authReadyEpoch !== user.ownershipEpoch ||
      !/^[a-f0-9]{64}$/.test(device.bootstrapKey || '')) throw new HttpError(403, 'This device pairing is no longer current.');
}

export function firmwareTestDevices(value = process.env.HYGROW_FIRMWARE_TEST_DEVICES ?? '') {
  return new Set(value.split(',').map(id => id.trim()).filter(id => hardwarePattern.test(id)));
}

function firmwareState(device, now, allowTest) {
  const entry = device.firmwareUpdate;
  if (entry?.epoch !== device.ownershipEpoch) return { currentVersion: null, job: null };
  let job = entry.job;
  if (job && activeStates.has(job.state)) {
    if (job.requestedBy !== firstDeviceOwner(device) || (job.channel === 'test' && !allowTest)) job = { ...job, state: 'failed' };
    else if (job.expiresAt <= now) job = { ...job, state: 'expired' };
  }
  return { currentVersion: entry.currentVersion, job: job ?? null };
}

const authenticatedReading = (device, reading) => reading && reading.ownershipEpoch === device.ownershipEpoch && reading.device_auth_uid === device.firebaseUid;
const blockedByTelemetry = (device, reading) => authenticatedReading(device, reading) && reading.firmwareOtaReady === false;

function currentFirmware(device, { currentVersion, job }, reading) {
  const reportedVersion = authenticatedReading(device, reading) && validVersion(reading.firmwareVersion) ? reading.firmwareVersion : null;
  const reportedAt = reading?.lastUpdated ? new Date(reading.lastUpdated).getTime() : NaN;
  // Trial firmware can publish telemetry before its final poll confirms the boot.
  const changedAfterPoll = reportedVersion && reportedVersion !== currentVersion && !activeStates.has(job?.state) &&
    reportedAt > (device.firmwareUpdate?.polledAt ?? 0);
  return {
    version: changedAfterPoll ? reportedVersion : currentVersion || reportedVersion,
    ready: Boolean(currentVersion && !changedAfterPoll && !blockedByTelemetry(device, reading)),
  };
}

function publicJob(job) {
  if (!job) return null;
  const { version, state, size: totalBytes } = job;
  if (!activeStates.has(state)) return { version, state };
  const bytesSent = job.bytesSent ?? 0;
  const stage = job.downloadStartedAt == null ? 'waiting' : bytesSent === totalBytes ? 'restarting' : 'downloading';
  return { version, state, progress: { stage, bytesSent, totalBytes } };
}

function publicStatus(device, uid, state, { reading, offer, allowTest } = {}) {
  const { version, ready } = currentFirmware(device, state, reading);
  const canUpdate = firstDeviceOwner(device) === uid;
  return {
    currentVersion: version,
    ready,
    canUpdate,
    canInstallTest: canUpdate && allowTest,
    availableVersion: offer?.version ?? null,
    ...(offer?.channel === 'test' && { availableChannel: 'test' }),
    job: publicJob(state.job),
  };
}

function signedJob(deviceId, device, job) {
  const { id, version, size, sha256 } = job;
  const message = ['hygrow-ota-v1', model, deviceId, device.ownershipEpoch, id, version, size, sha256].join('\n');
  const proof = createHmac('sha256', Buffer.from(device.bootstrapKey, 'hex')).update(message).digest('hex');
  return { id, version, size, sha256, proof };
}

export function createDeviceFirmwareService(db, {
  now = Date.now, getLatest = latestFirmware, getTestRelease = testFirmware, testDevices = firmwareTestDevices(),
  labVersion = process.env.HYGROW_FIRMWARE_LAB_VERSION?.trim(),
} = {}) {
  const testAllowed = device => testDevices.has(device.hardwareId);
  const readState = (device, time) => firmwareState(device, time, testAllowed(device));
  const status = (device, uid, time, options) => publicStatus(device, uid, readState(device, time), {
    ...options, allowTest: testAllowed(device),
  });
  const latestReading = id => db.collection('devices').doc(id);

  async function readOwnerDevice(uid, id) {
    const deviceId = identifier(id);
    return db.runTransaction(async transaction => {
      const device = (await transaction.get(registryRef(db, deviceId))).data();
      requireDeviceMember(device, uid);
      const reading = (await transaction.get(latestReading(deviceId))).data();
      return { deviceId, device, reading };
    });
  }

  async function info(uid, id) {
    const { device, reading } = await readOwnerDevice(uid, id);
    const state = readState(device, now());
    const { ready, version } = currentFirmware(device, state, reading);
    const offer = ready && firstDeviceOwner(device) === uid && !activeStates.has(state.job?.state)
      ? await availableRelease(device, version) : null;
    return status(device, uid, now(), { reading, offer });
  }

  async function availableRelease(device, installed) {
    const labEligible = testAllowed(device) && newerFirmware(labVersion, installed);
    const [stable, lab] = await Promise.allSettled([getLatest(), labEligible ? getTestRelease(labVersion) : null]);
    const stableOffer = newerFirmware(stable.value?.version, installed) ? stable.value : null;
    if (lab.value && lab.value.version === labVersion && (!stableOffer || newerFirmware(labVersion, stableOffer.version))) {
      return { version: labVersion, channel: 'test' };
    }
    if (stableOffer) return { version: stableOffer.version };
    if (stable.status === 'rejected') throw stable.reason;
    if (lab.status === 'rejected') throw lab.reason;
    return null;
  }

  async function install(uid, id, input) {
    if (!validVersion(input?.version) || !Number.isSafeInteger(input.ownershipEpoch) || input.ownershipEpoch < 1 ||
        (input.channel !== undefined && input.channel !== 'stable' && input.channel !== 'test')) {
      throw new HttpError(400, 'Invalid firmware update request.');
    }
    const channel = input.channel ?? 'stable';
    const { deviceId, device, reading } = await readOwnerDevice(uid, id);
    if (firstDeviceOwner(device) !== uid) throw new HttpError(403, 'Only the device owner can install firmware.');
    if (channel === 'test' && !testAllowed(device)) throw new HttpError(403, 'Test firmware is disabled for this device.');
    if (device.ownershipEpoch !== input.ownershipEpoch) throw new HttpError(409, 'Device ownership changed.');
    const prior = readState(device, now());
    if (!currentFirmware(device, prior, reading).ready) throw new HttpError(409, 'This device has not reported wireless firmware support.');
    const idempotent = activeStates.has(prior.job?.state) ||
      (prior.job?.state === 'installed' && prior.currentVersion === input.version && (prior.job.channel ?? 'stable') === channel);
    const latest = idempotent ? null : await (channel === 'test' ? getTestRelease(input.version) : getLatest());
    const ref = registryRef(db, deviceId);
    return db.runTransaction(async transaction => {
      const current = (await transaction.get(ref)).data();
      requireDeviceMember(current, uid);
      if (firstDeviceOwner(current) !== uid || current.ownershipEpoch !== input.ownershipEpoch) throw new HttpError(409, 'Device ownership changed.');
      if (channel === 'test' && !testAllowed(current)) throw new HttpError(403, 'Test firmware is disabled for this device.');
      const time = now();
      const currentReading = (await transaction.get(latestReading(deviceId))).data();
      const state = readState(current, time);
      const { currentVersion, job } = state;
      if (!currentFirmware(current, state, currentReading).ready) throw new HttpError(409, 'This device has not reported wireless firmware support.');
      if (activeStates.has(job?.state)) {
        if (job.version !== input.version || (job.channel ?? 'stable') !== channel) {
          throw new HttpError(409, 'Another firmware update is already in progress.');
        }
        return status(current, uid, time, { reading: currentReading });
      }
      if (job?.state === 'installed' && job.version === input.version && currentVersion === input.version && (job.channel ?? 'stable') === channel) {
        return status(current, uid, time, { reading: currentReading });
      }
      if (!latest || latest.version !== input.version) throw new HttpError(409, 'The available firmware changed. Check for updates again.');
      if (!newerFirmware(latest.version, currentVersion)) throw new HttpError(409, 'This device is not ready for that update.');
      const firmwareUpdate = { ...current.firmwareUpdate, epoch: current.ownershipEpoch, currentVersion,
        job: { ...latest, channel, fromVersion: currentVersion, id: randomBytes(16).toString('hex'), requestedBy: uid,
          state: 'queued', attempts: 0, expiresAt: time + jobLifetime },
      };
      transaction.update(ref, { firmwareUpdate });
      return status({ ...current, firmwareUpdate }, uid, time, { reading: currentReading });
    });
  }

  async function poll(user, input) {
    if (user?.hygrowDevice !== true) throw new HttpError(403, 'A device identity is required.');
    const deviceId = identifier(user.deviceId);
    if (input?.model !== model || !validVersion(input.version) ||
        ((input.jobId !== undefined || input.result !== undefined) &&
         (typeof input.jobId !== 'string' || !idPattern.test(input.jobId) || !finalStates.has(input.result)))) {
      throw new HttpError(400, 'Invalid firmware report.');
    }
    const ref = registryRef(db, deviceId);
    return db.runTransaction(async transaction => {
      const device = (await transaction.get(ref)).data();
      requireFirmwareDevice(device, user);
      const time = now();
      const prior = readState(device, time);
      let job = prior.job;
      if (input.result !== undefined) {
        if (!job || job.id !== input.jobId ||
            (job.state !== 'downloading' && !(job.state === 'expired' && job.attempts > 0))) return { job: null };
        const validResult = input.result === 'installed' ? job.attempts > 0 && input.version === job.version
          : input.version === job.fromVersion && (input.result === 'failed' || job.attempts > 0);
        if (!validResult) return { job: null };
        job = { ...job, state: input.result };
      }
      let offer = null;
      if (activeStates.has(job?.state) && !hasDownloadLease(job, time)) {
        const reading = (await transaction.get(latestReading(deviceId))).data();
        if (job.attempts >= maxDownloadAttempts || job.fromVersion !== input.version || !newerFirmware(job.version, input.version) ||
            blockedByTelemetry(device, reading)) {
          job = { ...job, state: 'failed' };
        } else {
          if (job.state === 'queued') job = { ...job, state: 'downloading' };
          offer = signedJob(deviceId, device, job);
        }
      }
      const polledAt = device.firmwareUpdate?.polledAt;
      if (prior.currentVersion !== input.version || (device.firmwareUpdate?.job ?? null) !== job || !Number.isFinite(polledAt)) {
        transaction.update(ref, { firmwareUpdate: { epoch: user.ownershipEpoch, currentVersion: input.version, polledAt: time, job } });
      }
      return { job: offer };
    });
  }

  async function image(user, id) {
    if (user?.hygrowDevice !== true || !idPattern.test(id)) throw new HttpError(403, 'This firmware download is unavailable.');
    const deviceId = identifier(user.deviceId);
    const ref = registryRef(db, deviceId);
    return db.runTransaction(async transaction => {
      const device = (await transaction.get(ref)).data();
      const time = now();
      const reading = (await transaction.get(latestReading(deviceId))).data();
      const job = activeDownload(device, user, id, time, reading);
      if (job.attempts >= maxDownloadAttempts || hasDownloadLease(job, time)) {
        throw new HttpError(409, 'The device already has a firmware download in progress.');
      }
      const lease = { startedAt: time, attempt: job.attempts + 1 };
      transaction.update(ref, { firmwareUpdate: { ...device.firmwareUpdate,
        job: { ...job, downloadStartedAt: lease.startedAt, attempts: lease.attempt, bytesSent: 0 },
      } });
      return { url: `https://github.com/${repository}/releases/download/${firmwareTag(job.version, job.channel)}/${assetName}`,
        size: job.size, sha256: job.sha256, lease };
    });
  }

  async function confirmDownload(user, id, lease) {
    const deviceId = identifier(user.deviceId);
    await db.runTransaction(async transaction => {
      const device = (await transaction.get(registryRef(db, deviceId))).data();
      const reading = (await transaction.get(latestReading(deviceId))).data();
      const time = now();
      const job = activeDownload(device, user, id, time, reading);
      if (!ownsLease(job, lease, time)) throw new HttpError(409, 'The firmware download has expired.');
    });
  }

  async function recordProgress(user, id, lease, bytesSent) {
    const ref = registryRef(db, identifier(user.deviceId));
    await db.runTransaction(async transaction => {
      const device = (await transaction.get(ref)).data();
      requireFirmwareDevice(device, user);
      const time = now();
      const { job } = readState(device, time);
      if (job?.id !== id || job.state !== 'downloading' || !ownsLease(job, lease, time) ||
          !Number.isSafeInteger(bytesSent) || bytesSent <= (job.bytesSent ?? 0) || bytesSent > job.size) return;
      transaction.update(ref, { firmwareUpdate: { ...device.firmwareUpdate, job: { ...job, bytesSent } } });
    });
  }

  function activeDownload(device, user, id, time, reading) {
    requireFirmwareDevice(device, user);
    const { job } = readState(device, time);
    if (!job || job.id !== id || job.state !== 'downloading' || blockedByTelemetry(device, reading)) {
      throw new HttpError(403, 'This firmware download is unavailable.');
    }
    return job;
  }

  return { info, install, poll, image, confirmDownload, recordProgress };
}

function ownsLease(job, lease, time) {
  return !!lease && job.downloadStartedAt === lease.startedAt && job.attempts === lease.attempt && hasDownloadLease(job, time);
}

export async function fetchFirmwareImage(url, signal, request = fetch) {
  for (let redirects = 0; redirects < 4; redirects++) {
    const address = new URL(url);
    if (address.protocol !== 'https:' || address.port || address.username || address.password ||
        !['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com'].includes(address.hostname)) break;
    const response = await request(address, { redirect: 'manual', signal, headers: { 'Accept-Encoding': 'identity' } });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel();
      url = new URL(response.headers.get('location') || '/invalid', address);
    } else if (response.status === 200 && response.body) return response;
    else { await response.body?.cancel(); break; }
  }
  throw new HttpError(503, 'The firmware download is temporarily unavailable.');
}

export async function* verifiedFirmwareImage(body, { size, sha256 }, confirmDownload, signal, onProgress) {
  const hash = createHash('sha256');
  let received = 0;
  let lastChunk;
  let lastCheckpoint = 0;
  let lastReportedAt = Date.now();
  const interval = Math.ceil(size / 5);
  for await (const chunk of body) {
    signal.throwIfAborted();
    if (!chunk.byteLength) continue;
    received += chunk.byteLength;
    if (received > size) throw new HttpError(503, 'The released firmware size could not be verified.');
    hash.update(chunk);
    if (lastChunk) {
      yield lastChunk;
      const forwarded = received - chunk.byteLength;
      const time = Date.now();
      if (onProgress && forwarded >= lastCheckpoint + interval && time - lastReportedAt >= 1000) {
        lastCheckpoint = forwarded;
        lastReportedAt = time;
        onProgress(forwarded);
      }
    }
    lastChunk = chunk;
  }
  if (received !== size || hash.digest('hex') !== sha256) throw new HttpError(503, 'The released firmware could not be verified.');
  await confirmDownload();
  signal.throwIfAborted();
  yield lastChunk;
}
