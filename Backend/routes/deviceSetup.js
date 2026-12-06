import { json, Router } from 'express';
import { pipeline } from 'node:stream/promises';
import { requireAccount, requireAuth } from '../middleware/auth.js';
import { createRateLimit } from '../middleware/rateLimit.js';
import { getDatabase } from '../services/firebase.js';
import { createDeviceSetupService } from '../services/deviceSetup.js';
import { createDeviceFirmwareService, fetchFirmwareImage, verifiedFirmwareImage } from '../services/deviceFirmware.js';
import { identifier } from '../services/deviceCycles.js';
import { HttpError } from '../utils/errors.js';

export function createDeviceSetupRouter({
  database = getDatabase, authenticate = requireAuth, service = createDeviceSetupService, directCredentials = false,
  firmwareService = createDeviceFirmwareService, downloadFirmwareImage = fetchFirmwareImage,
} = {}) {
  const router = Router();
  const humanLimit = createRateLimit();
  router.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  const route = handler => async (req, res) => handler(service(await database()), req, res);
  const firmwareRoute = handler => async (req, res) => handler(firmwareService(await database()), req, res);

  // The unclaimed board cannot have a Firebase session yet. Completion uses a
  // board-signed proof and a current reservation to bootstrap that session.
  router.post('/complete', createRateLimit({ max: 120 }), route(async (devices, req, res) =>
    res.json(await devices.complete(req.body))));
  if (directCredentials) {
    router.post('/token', createRateLimit({ max: 120 }), route(async (devices, req, res) =>
      res.json(await devices.renew(req.body))));
    const firmwareLimit = createRateLimit({ max: 120 });
    router.post('/firmware/poll', authenticate, firmwareLimit, firmwareRoute(async (firmware, req, res) => {
      res.json(await firmware.poll(req.user, req.body));
    }));
    router.head('/firmware/image/:id', authenticate, firmwareLimit, (_req, res) => res.sendStatus(405));
    router.get('/firmware/image/:id', authenticate, firmwareLimit, firmwareRoute(async (firmware, req, res) => {
      const { id } = req.params;
      const offer = await firmware.image(req.user, id);
      const request = new AbortController();
      res.once('close', () => { if (!res.writableFinished) request.abort(); });
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(120_000)]);
      const image = await downloadFirmwareImage(offer.url, signal);
      const encoding = image.headers.get('content-encoding');
      if (image.headers.get('content-length') !== String(offer.size) || (encoding && encoding !== 'identity')) {
        await image.body.cancel();
        throw new HttpError(503, 'The released firmware size could not be verified.');
      }
      res.type('application/octet-stream').set('Content-Length', String(offer.size));
      const report = async bytesSent => {
        try { await firmware.recordProgress(req.user, id, offer.lease, bytesSent); }
        catch { /* Progress is best-effort and cannot interrupt firmware delivery. */ }
      };
      const bytes = verifiedFirmwareImage(image.body, offer, () => firmware.confirmDownload(req.user, id, offer.lease), signal,
        bytesSent => { void report(bytesSent); });
      try { await pipeline(bytes, res, { signal }); }
      catch (error) {
        if (!res.destroyed) throw error;
        return;
      }
      await report(offer.size);
    }));
  }
  router.post('/telemetry', authenticate, createRateLimit({ max: 120 }), route(async (devices, req, res) =>
    res.json(await devices.telemetry(req.user, req.body))));

  router.use(authenticate, requireAccount, humanLimit);
  if (directCredentials) {
    router.use((req, _res, next) => {
      if (req.user.role !== 'farmer') throw new HttpError(403, 'A farmer account is required to manage devices.');
      next();
    });
    router.get('/devices/:deviceId/firmware', firmwareRoute(async (firmware, req, res) => {
      res.json(await firmware.info(req.user.uid, req.params.deviceId));
    }));
    router.get('/devices/:deviceId/firmware/releases', firmwareRoute(async (firmware, req, res) => {
      res.json(await firmware.releases(req.user.uid, req.params.deviceId));
    }));
    router.post('/devices/:deviceId/firmware', firmwareRoute(async (firmware, req, res) => {
      res.json(await firmware.install(req.user.uid, req.params.deviceId, req.body));
    }));
  }
  router.post('/claim', route(async (devices, req, res) => res.json(await devices.claim(req.user.uid, req.body))));
  router.get('/devices', route(async (devices, req, res) => res.json({ devices: await devices.devices(req.user.uid) })));
  router.get('/devices/presence', route(async (devices, req, res) => res.json({ devices: await devices.presence(req.user.uid) })));
  router.get('/devices/:deviceId/latest', route(async (devices, req, res) => {
    const { uid } = req.user;
    const { deviceId } = req.params;
    const telemetry = req.query.recent === '1'
      ? await devices.latestWithHistory(uid, deviceId)
      : { latest: await devices.latest(uid, deviceId) };
    res.json({ ...telemetry, serverTimeMs: Date.now() });
  }));
  router.get('/devices/:deviceId/owners', route(async (devices, req, res) =>
    res.json({ owners: await devices.owners(req.user.uid, req.params.deviceId) })));
  router.post('/devices/:deviceId/owners/transfer', route(async (devices, req, res) =>
    res.json(await devices.transferOwnership(req.user.uid, req.params.deviceId, req.body))));
  router.delete('/devices/:deviceId/owners/:accountId', route(async (devices, req, res) =>
    res.json(await devices.release(req.user.uid, req.params.deviceId, identifier(req.params.accountId, 'Account ID')))));
  router.patch('/devices/:deviceId', route(async (devices, req, res) =>
    res.json({ device: await devices.rename(req.user.uid, req.params.deviceId, req.body) })));
  router.delete('/devices/:deviceId', route(async (devices, req, res) =>
    res.json(await devices.release(req.user.uid, req.params.deviceId))));

  router.get('/cycles', route(async (devices, req, res) =>
    res.json({ cycles: await devices.listAllCycles(req.user.uid) })));
  router.get('/devices/:deviceId/cycles', route(async (devices, req, res) =>
    res.json({ cycles: await devices.listCycles(req.user.uid, req.params.deviceId) })));
  router.post('/devices/:deviceId/cycles', route(async (devices, req, res) =>
    res.status(201).json({ cycle: await devices.startCycle(req.user.uid, req.params.deviceId, req.body) })));
  router.patch('/devices/:deviceId/cycles/:cycleId/targets', async (req, res) => {
    const db = await database();
    if (!directCredentials) {
      const profile = await db.collection('users').doc(req.user.uid).get();
      if (profile.data()?.role !== 'farmer') throw new HttpError(403, 'A farmer account is required to manage devices.');
    }
    const cycle = await service(db).updateCycleTargets(req.user.uid, req.params.deviceId, req.params.cycleId, req.body);
    res.json({ cycle });
  });
  router.post('/devices/:deviceId/cycles/:cycleId/harvest', route(async (devices, req, res) =>
    res.json({ cycle: await devices.harvestCycle(req.user.uid, req.params.deviceId, req.params.cycleId) })));
  router.get('/devices/:deviceId/cycles/:cycleId/logs', route(async (devices, req, res) =>
    res.json({ logs: await devices.logs(req.user.uid, req.params.deviceId, req.params.cycleId) })));
  if (directCredentials) {
    router.get('/devices/:deviceId/cycles/:cycleId/observations', route(async (devices, req, res) =>
      res.json({ observations: await devices.listObservations(req.user.uid, req.params.deviceId, req.params.cycleId) })));
    router.get('/devices/:deviceId/cycles/:cycleId/observations/:observationId/photo', route(async (devices, req, res) =>
      res.json(await devices.observationPhoto(req.user.uid, req.params.deviceId, req.params.cycleId, req.params.observationId))));
    router.post('/devices/:deviceId/cycles/:cycleId/observations', json({ limit: '7mb', strict: true }), route(async (devices, req, res) =>
      res.status(201).json({ observation: await devices.createObservation(req.user.uid, req.params.deviceId, req.params.cycleId, req.body) })));
  }
  return router;
}
