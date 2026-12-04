import assert from 'node:assert/strict';
import { createCipheriv, createHmac, randomBytes, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

function load(name, globals, modules = {}) {
  const source = readFileSync(new URL(`../src/services/${name}.ts`, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const exports = {};
  runInNewContext(outputText, { exports, ...globals, require: name => modules[name] });
  return exports;
}

const board = 'esp32-12345678f6e8';
const secret = '37'.repeat(32);
const inside = { URL, AbortController, TextEncoder, TextDecoder, setTimeout, clearTimeout, crypto: webcrypto, isSecureContext: true };
const parser = load('localIotService', { ...inside, process: { env: {} } }, { '../utils/telemetry': { resolveMigratedDeviceId: id => id } });

test('browser Direct signs the existing paired protocol and checks the encrypted reply identity', async () => {
  let tamper = false;
  const transport = load('ownedLocalWeb', { ...inside, navigator: { userAgent: 'Chrome/158.0' }, fetch: async (url, options) => {
    assert.equal(url, 'http://192.168.0.111/api/owned-status');
    assert.equal(options.targetAddressSpace, 'local');
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, 'omit');
    const { nonce, proof, ownershipEpoch } = JSON.parse(options.body);
    assert.equal(proof, createHmac('sha256', Buffer.from(secret, 'hex')).update(`lan-v1\n${board}\n${ownershipEpoch}\n${nonce}`).digest('hex'));
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', Buffer.from(secret, 'hex'), iv);
    const body = { requestNonce: tamper ? 'different nonce' : nonce, ownershipEpoch, status: { deviceId: board, tds_ppm: 707 } };
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify(body)), cipher.final()]);
    return { ok: true, json: async () => ({ iv: iv.toString('hex'), ciphertext: ciphertext.toString('hex'), tag: cipher.getAuthTag().toString('hex') }) };
  } }, { './localIotService': parser });
  assert.equal(transport.defaultBoardAddress(board), 'hygrow-f6e8.local');
  const status = await transport.fetchOwnedLanStatus(board, 2, secret, '192.168.0.111');
  assert.equal(status.tds_ppm, 707);
  tamper = true;
  await assert.rejects(transport.fetchOwnedLanStatus(board, 2, secret, '192.168.0.111'), /could not be verified/i);
  await assert.rejects(transport.fetchOwnedLanStatus(board, 2, secret, 'example.org'), /private Wi-Fi/);
});

test('unsupported browsers and a denied local network permission have distinct feedback', async () => {
  const unsupported = load('ownedLocalWeb', { ...inside, navigator: { userAgent: 'Firefox/100.0' } }, { './localIotService': parser });
  assert.match(unsupported.browserLanError(), /This browser cannot connect/);
  const denied = load('ownedLocalWeb', { ...inside, navigator: { userAgent: 'Chrome/158.0', permissions: {
    query: async () => ({ state: 'denied' }),
  } }, fetch: async () => { throw new TypeError('Blocked'); } }, { './localIotService': parser });
  await assert.rejects(denied.fetchOwnedLanStatus(board, 2, secret, '192.168.0.111'), /Local Network Access is blocked/);
});

test('automatic discovery waits for consent, then proves the selected device without a configured address', async () => {
  let permission = 'prompt';
  const requests = [];
  const transport = load('ownedLocalWeb', { ...inside, navigator: { userAgent: 'Chrome/158.0', permissions: {
    query: async () => ({ state: permission }),
  } }, fetch: async (url, options) => {
    requests.push(url);
    permission = 'granted';
    const { nonce, ownershipEpoch } = JSON.parse(options.body);
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', Buffer.from(secret, 'hex'), iv);
    const body = { requestNonce: nonce, ownershipEpoch, status: { deviceId: board, hardwareId: board } };
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify(body)), cipher.final()]);
    return { ok: true, json: async () => ({ iv: iv.toString('hex'), ciphertext: ciphertext.toString('hex'), tag: cipher.getAuthTag().toString('hex') }) };
  } }, { './localIotService': parser });
  const paired = { deviceId: board, hardwareId: board, ownershipEpoch: 2 };
  await assert.rejects(transport.discoverOwnedLanStatus(paired, secret), /Allow Local Network Access/);
  assert.deepEqual(requests, []);
  const match = await transport.discoverOwnedLanStatus(paired, secret, undefined, { requestPermission: true });
  assert.equal(match.address, 'hygrow-f6e8.local');
  assert.equal(match.status.deviceId, board);
  assert.deepEqual(requests, ['http://hygrow-f6e8.local/api/owned-status']);
});

test('pH fitting requires healthy raw voltages from sequential samples of the same boot', () => {
  const { fitPhCalibration } = load('sensorCalibration', inside, { './ownedLocalWeb': {}, './pairingProtocol': {} });
  const seven = { value: 1700, bootId: 'boot-a', sampleSequence: 7 };
  const four = { value: 1400, bootId: 'boot-a', sampleSequence: 8 };
  assert.equal(fitPhCalibration(seven, four).slope, 10);
  assert.throws(() => fitPhCalibration(seven, { ...four, bootId: 'boot-b' }), /restarted/);
  assert.throws(() => fitPhCalibration(seven, { ...four, sampleSequence: 7 }), /new reading/);
  assert.throws(() => fitPhCalibration(seven, { ...four, value: 0 }), /raw voltage/);
});

test('web calibration matches the telemetry boot before sending the device password', async () => {
  class CalibrationSocket extends EventTarget {
    static OPEN = 1;
    readyState = CalibrationSocket.OPEN;
    sent = [];

    constructor(url) {
      super();
      assert.equal(url, 'ws://hygrow-f6e8.local/ws');
      sockets.push(this);
    }

    send(frame) { this.sent.push(JSON.parse(frame)); }
    receive(frame) { this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(frame) })); }
    close() { this.readyState = 3; }
  }

  const sockets = [];
  const { openCalibrationSession } = load('sensorCalibration', { ...inside, WebSocket: CalibrationSocket }, {
    './ownedLocalWeb': { boardOrigin: address => `http://${address}` },
    './pairingProtocol': { checkAdminPassword: password => assert.equal(password, 'fixture-password') },
  });
  const bootId = '1234abcd5678ef90';
  const greeting = { type: 'auth_status', setup_required: false, boot_id: 3_171_633_903 };
  const open = () => {
    const controller = new AbortController();
    const session = openCalibrationSession('hygrow-f6e8.local', board, bootId, 'fixture-password', controller.signal, () => {});
    return { socket: sockets.at(-1), session };
  };

  const legacy = open();
  legacy.socket.receive(greeting);
  await assert.rejects(legacy.session.connected, /Update this device/);
  assert.deepEqual(legacy.socket.sent, []);

  const restarted = open();
  restarted.socket.receive({ ...greeting, telemetry_boot_id: '9876efab5432cdef' });
  await assert.rejects(restarted.session.connected, /board restarted/);
  assert.deepEqual(restarted.socket.sent, []);

  const current = open();
  current.socket.receive({ ...greeting, telemetry_boot_id: bootId });
  assert.deepEqual(current.socket.sent, [{ command: 'auth', password: 'fixture-password', session_only: true }]);
  current.socket.receive({ type: 'auth_result', ok: true });
  const sample = { type: 'data', deviceId: board, bootId, sampleSequence: 7, sampleAgeMs: 0, readIntervalMs: 1000,
    tds: 475, sensorStatus: { tds: { state: 'healthy', enabled: true, simulated: false } } };
  current.socket.receive(sample);
  await current.session.connected;
  assert.equal(current.session.getReading('tds').value, 475);
  current.socket.receive({ ...sample, deviceId: 'esp32-000000000001' });
  assert.throws(() => current.session.getReading('tds'), /board session changed/);
});
