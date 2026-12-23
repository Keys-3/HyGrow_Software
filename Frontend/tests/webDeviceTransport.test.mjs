import assert from 'node:assert/strict';
import { createCipheriv, createDecipheriv, randomBytes, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as pairingProtocol from '../src/services/pairingProtocol.ts';

const source = readFileSync(new URL('../src/services/deviceTransport.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });

function webTransport(navigator, isSecureContext = true) {
  const exports = {};
  runInNewContext(outputText, { exports, navigator, isSecureContext, crypto: webcrypto,
    AbortController, TextEncoder, TextDecoder, setTimeout, clearTimeout,
    require: name => {
      if (name === './ownedLocalWeb') return {};
      assert.equal(name, './pairingProtocol');
      return pairingProtocol;
    } });
  return exports;
}

function testBoard({ legacy = false } = {}) {
  const key = '72'.repeat(32);
  const info = { bleSession: 1, deviceId: 'fixture', resetCounter: 0, ownershipEpoch: 7,
    challenge: '01'.repeat(16), proof: '02'.repeat(32) };
  const sent = [];
  const parts = [];
  const responses = [];
  let lastReply;
  let seq = 0;
  let state = 'verified';
  let code;
  const gatt = {
    connected: false,
    async connect() { this.connected = true; },
    disconnect() { this.connected = false; },
    async getPrimaryService() {
      return { async getCharacteristic(id) {
        return {
          async readValue() {
            const payload = id.startsWith('3cee0002') ? info : (lastReply = responses.shift() ?? lastReply);
            assert.ok(payload);
            const data = new TextEncoder().encode(JSON.stringify(payload));
            assert.ok(data.byteLength <= 512);
            return new DataView(data.buffer);
          },
          async writeValueWithResponse(bytes) {
            assert.ok(id.startsWith('3cee0003'));
            assert.ok(bytes.length <= 20);
            parts.push(Buffer.from(bytes));
            if (bytes.at(-1) !== 10) return;
            const raw = Buffer.concat(parts.splice(0)).toString();
            assert.doesNotMatch(raw, /device fixture|network fixture|Lab Net/);
            const { action, wifi, sealed } = JSON.parse(raw);
            const decrypt = createDecipheriv('aes-256-gcm', Buffer.from(key, 'hex'), Buffer.from(wifi.iv, 'hex'));
            decrypt.setAuthTag(Buffer.from(wifi.tag, 'hex'));
            const fields = JSON.parse(Buffer.concat([decrypt.update(Buffer.from(wifi.ciphertext, 'hex')), decrypt.final()]));
            assert.equal(fields.challenge, info.challenge);
            sent.push({ action, sealed, fields });
            if (action === 'verify') {
              assert.equal(fields.action, action);
              assert.equal(fields.ownershipEpoch, info.ownershipEpoch);
              if (fields.adminPassword !== 'device fixture') return responses.push({ state: 'error', code: 'admin_password' });
              // A plaintext or stale answer must not authorize a session.
              responses.push({ state: 'verified', seq: 0, challenge: info.challenge });
              reply({ state: 'verified', challenge: 'aa'.repeat(16) });
              return reply({ state });
            }
            assert.equal(action, 'session');
            assert.equal(fields.seq, ++seq);
            assert.equal(fields.adminPassword, undefined);
            switch (fields.command) {
              case 'rescan': return reply({ state, scanning: true });
              case 'networks':
                if (!fields.offset) return reply({ state, networks: [{ ssid: 'Lab Net', rssi: -65, secure: true }], next: 1 });
                assert.equal(fields.offset, 1);
                return reply({ state, networks: [{ ssid: ' Open ', rssi: -45, secure: false }], next: null });
              case 'identify': return reply({ state: 'verified' });
              case 'stop': return reply({ state: 'stopped' });
              case 'join':
                state = 'joining';
                code = fields.password === 'network fixture' || fields.useSavedWifi ? undefined : 'wifi_auth';
                if (fields.useSavedWifi) {
                  reply({ state });
                  return reply({ state: 'paired' });
                }
                return reply({ state });
              case 'status':
                if (state === 'joining') state = code ? 'error' : 'paired';
                if (state === 'paired') return reply({ state });
                return reply({ state, code, age: 759, v: [20, 54, 18, 322, 4750, 6.7, null, 1.05],
                  ...(!legacy && { m: true, w: false, s: 21, i: 2000 }) });
              default: assert.fail('Unexpected command');
            }
          },
        };
      } };
    },
  };
  function reply(data) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', Buffer.from(key, 'hex'), iv);
    const payload = JSON.stringify({ challenge: info.challenge, seq, ...data });
    const ciphertext = Buffer.concat([cipher.update(payload), cipher.final()]);
    responses.push({ iv: iv.toString('hex'), ciphertext: ciphertext.toString('hex'), tag: cipher.getAuthTag().toString('hex') });
  }
  const transport = webTransport({ bluetooth: { async requestDevice() { return { id: 'test', name: 'Fixture', gatt }; } } });
  return { transport, gatt, key, sent, info };
}

test('verified Bluetooth retains one link and readings across a bad Wi-Fi password and successful retry', async () => {
  const { transport, gatt, key, sent } = testBoard();
  const [{ id }] = await transport.listPairingDevices();
  const info = await transport.readPairingInfo(id);
  assert.equal(transport.supportsPairingSession(info), true);
  assert.equal(transport.supportsPairingSession({ ...info, bleSession: undefined }), false);
  const session = await transport.openPairingSession(id, info, key, 'device fixture');
  const [networks, status] = await Promise.all([session.scan(), session.status(), session.identify()]);
  assert.equal(status.age, 759);
  assert.equal(status.measured, true);
  assert.equal(status.wifi, false);
  assert.equal(status.sample, 21);
  assert.equal(status.interval, 2000);
  assert.deepEqual(networks, [{ ssid: ' Open ', rssi: -45, secure: false }, { ssid: 'Lab Net', rssi: -65, secure: true }]);
  await assert.rejects(session.join('Lab Net', 'bad password'), { code: 'wifi_auth' });
  assert.equal(gatt.connected, true);
  const afterFailure = await session.status();
  assert.equal(afterFailure.state, 'error');
  assert.equal(afterFailure.v[4], 4750);
  assert.equal(afterFailure.v[6], null);
  const retry = session.join('Lab Net', 'network fixture');
  assert.equal((await session.status()).state, 'paired');
  await retry;
  assert.equal(gatt.connected, false);
  assert.equal(sent.filter(frame => frame.action === 'verify').length, 1);
});

test('legacy setup readings leave measured sample and Wi-Fi metadata unavailable', async () => {
  const { transport, key } = testBoard({ legacy: true });
  const [{ id }] = await transport.listPairingDevices();
  const info = await transport.readPairingInfo(id);
  const session = await transport.openPairingSession(id, info, key, 'device fixture');
  const status = await session.status();
  assert.equal(status.age, 759);
  assert.equal(status.v[4], 4750);
  for (const field of ['measured', 'wifi', 'interval', 'sample']) assert.equal(status[field], undefined);
  await session.stop();
});

test('a cancelled web connection resolving late closes only an unclaimed GATT server', async () => {
  for (const reselect of [false, true]) {
    const { transport, gatt, info } = testBoard();
    const late = Promise.withResolvers();
    const connect = gatt.connect;
    gatt.connect = async () => { await late.promise; gatt.connected = true; };
    const [{ id }] = await transport.listPairingDevices();
    const pending = assert.rejects(transport.readPairingInfo(id), /cancelled/);
    transport.cancelPairing();
    await pending;
    if (reselect) {
      gatt.connect = connect;
      await transport.listPairingDevices();
      assert.equal((await transport.readPairingInfo(id)).deviceId, info.deviceId);
    }
    late.resolve();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(gatt.connected, reselect);
    transport.cancelPairing();
  }
});

test('new-board claim verifies before exposing networks, explicit stop clears the session', async () => {
  const { transport, gatt, key, sent, info } = testBoard();
  info.ownershipEpoch = 0;
  const [{ id }] = await transport.listPairingDevices();
  await transport.readPairingInfo(id);
  await assert.rejects(transport.openPairingSession(id, info, key, 'device fixture'), { code: 'invalid_claim' });
  assert.equal(sent.length, 0);
  const sealed = { iv: '33'.repeat(12), tag: '44'.repeat(16), ciphertext: '55'.repeat(340) };
  const session = await transport.openPairingSession(id, info, key, 'device fixture', sealed);
  assert.deepEqual(sent[0].sealed, sealed);
  await session.stop();
  assert.equal(gatt.connected, false);
  await assert.rejects(session.status(), { code: 'disconnected' });
  assert.equal(sent.length, 2);
});

test('a final saved-network acknowledgement is read before another status write or reconnect', async () => {
  const { transport, gatt, key, info, sent } = testBoard();
  info.hasSavedWifi = true;
  const [{ id }] = await transport.listPairingDevices();
  await transport.readPairingInfo(id);
  const session = await transport.openPairingSession(id, info, key, 'device fixture');
  await session.join('', '', true);
  assert.equal(gatt.connected, false);
  assert.equal(sent.length, 2);
  assert.equal(sent[1].fields.useSavedWifi, true);
  assert.equal(sent[1].fields.password, undefined);
});

test('turning pairing off interrupts a pending Wi-Fi join without another write', async () => {
  const { transport, gatt, key, info, sent } = testBoard();
  const [{ id }] = await transport.listPairingDevices();
  await transport.readPairingInfo(id);
  const session = await transport.openPairingSession(id, info, key, 'device fixture');
  const joining = assert.rejects(session.join('Lab Net', 'network fixture'), { code: 'disconnected' });
  await session.stop();
  await joining;
  assert.equal(gatt.connected, false);
  assert.deepEqual(sent.map(frame => frame.fields.command), [undefined, 'join', 'stop']);
});

test('incorrect device password cannot create a session, and cancelling interrupts status polling', async () => {
  let active = true;
  const { key, info } = testBoard();
  const sent = [];
  const channel = {
    async send(envelope) { sent.push(envelope); },
    async read() { return { state: 'error', code: 'admin_password' }; },
    current() { return active; },
    close() { active = false; },
  };
  await assert.rejects(pairingProtocol.beginVerifiedPairing(channel, info, key, 'bad'), { code: 'admin_password' });
  assert.equal(sent.length, 1);
  channel.read = async () => ({ state: 'verified', challenge: info.challenge, seq: 0 });
  const session = await pairingProtocol.beginVerifiedPairing(channel, info, key, 'device fixture');
  const pending = session.status();
  setTimeout(() => channel.close(), 1);
  await assert.rejects(pending, { code: 'disconnected' });
});

test('web pairing uses a service-filtered chooser and encrypts setup for the board', async () => {
  const pairingKey = '3a'.repeat(32);
  const sealed = { iv: 'a1'.repeat(12), ciphertext: 'b2'.repeat(280), tag: 'c3'.repeat(16) };
  const credentials = { ssid: 'Grow Lab', password: 'network pass', adminPassword: 'device pass' };
  const proof = { deviceId: 'test-board', resetCounter: 0, ownershipEpoch: 0, challenge: 'a'.repeat(32), proof: 'b'.repeat(64) };
  const uuid = id => `3cee${id}-4819-4b53-83bd-3ba4284b1fb5`;
  const parts = [];
  const gatt = {
    connected: false,
    async connect() { this.connected = true; },
    disconnect() { this.connected = false; },
    async getPrimaryService(id) {
      assert.equal(id, uuid('0001'));
      return { async getCharacteristic(id) {
        return {
          async readValue() {
            assert.ok([uuid('0002'), uuid('0004')].includes(id));
            const payload = id === uuid('0002') ? proof : { state: 'paired' };
            return new DataView(new TextEncoder().encode(JSON.stringify(payload)).buffer);
          },
          async writeValueWithResponse(part) {
            assert.equal(id, uuid('0003'));
            assert.ok(part.byteLength <= 20);
            parts.push(Buffer.from(part));
          },
        };
      } };
    },
  };
  const navigator = { bluetooth: { async requestDevice(options) {
    assert.deepEqual(JSON.parse(JSON.stringify(options)), { filters: [{ services: [uuid('0001')] }] });
    return { id: 'browser-id', name: 'HyGrow test', gatt };
  } } };
  const transport = webTransport(navigator);
  assert.equal(transport.isDeviceTransportAvailable(), true);
  assert.equal(webTransport(navigator, false).isDeviceTransportAvailable(), false);
  const [{ id }] = await transport.listPairingDevices();
  assert.deepEqual(JSON.parse(JSON.stringify(await transport.readPairingInfo(id))), proof);
  await transport.configureWifi(id, pairingKey, sealed, credentials.ssid, credentials.password, credentials.adminPassword);
  const frame = Buffer.concat(parts).toString('utf8');
  assert.ok(frame.endsWith('\n'));
  assert.ok(!frame.includes(credentials.password));
  const { wifi, sealed: forwardedClaim } = JSON.parse(frame);
  assert.deepEqual(forwardedClaim, sealed);
  const decipher = createDecipheriv('aes-256-gcm', Buffer.from(pairingKey, 'hex'), Buffer.from(wifi.iv, 'hex'));
  decipher.setAuthTag(Buffer.from(wifi.tag, 'hex'));
  const data = Buffer.concat([decipher.update(Buffer.from(wifi.ciphertext, 'hex')), decipher.final()]);
  assert.deepEqual(JSON.parse(data), credentials);
  parts.length = 0;
  proof.ownershipEpoch = 7;
  proof.hasSavedWifi = true;
  assert.equal((await transport.readPairingInfo(id)).hasSavedWifi, true);
  await transport.configureWifi(id, pairingKey, sealed, '', '', credentials.adminPassword, true);
  const savedClaim = JSON.parse(Buffer.concat(parts));
  assert.deepEqual(savedClaim.sealed, sealed);
  assert.deepEqual(decodeWifi(savedClaim.wifi), { useSavedWifi: true, adminPassword: credentials.adminPassword });
  parts.length = 0;
  await transport.recoverWifi(id, pairingKey, 7, proof.challenge, '', '', credentials.adminPassword, true);
  const recovery = JSON.parse(Buffer.concat(parts));
  assert.equal(recovery.action, 'recover_wifi');
  assert.deepEqual(decodeWifi(recovery.wifi), { action: 'recover_wifi', ownershipEpoch: 7, challenge: proof.challenge,
    useSavedWifi: true, adminPassword: credentials.adminPassword });
  parts.length = 0;
  const newAdminPassword = 'new fixture password';
  await transport.changeDoctorPassword(id, pairingKey, 7, proof.challenge, credentials.adminPassword, newAdminPassword);
  const changeFrame = Buffer.concat(parts).toString('utf8');
  assert.ok(!changeFrame.includes(newAdminPassword));
  const change = JSON.parse(changeFrame);
  assert.equal(change.action, 'change_admin');
  assert.deepEqual(decodeWifi(change.wifi), { action: 'change_admin', ownershipEpoch: 7, challenge: proof.challenge,
    adminPassword: credentials.adminPassword, newAdminPassword });
  transport.cancelPairing();
  assert.equal(gatt.connected, false);

  function decodeWifi(value) {
    const decipher = createDecipheriv('aes-256-gcm', Buffer.from(pairingKey, 'hex'), Buffer.from(value.iv, 'hex'));
    decipher.setAuthTag(Buffer.from(value.tag, 'hex'));
    return JSON.parse(Buffer.concat([decipher.update(Buffer.from(value.ciphertext, 'hex')), decipher.final()]));
  }
});
