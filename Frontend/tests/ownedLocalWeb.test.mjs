import assert from 'node:assert/strict';
import { createCipheriv, createDecipheriv, createHmac, randomBytes, webcrypto } from 'node:crypto';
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

test('pairing mode controls use a fresh board challenge and encrypted owner access for start and stop', async () => {
  const key = Buffer.from(secret, 'hex');
  let challenge;
  let pairingMode = false;
  let commands = 0;
  const transport = load('ownedLocalWeb', { ...inside, navigator: { userAgent: 'Chrome/158.0' }, fetch: async (_url, options) => {
    assert.doesNotMatch(options.body, /fixture password|start_pairing|stop_pairing/);
    const { nonce, proof, ownershipEpoch, pairingAccess, wifiAccess } = JSON.parse(options.body);
    assert.equal(wifiAccess, undefined);
    const purpose = pairingAccess ? 'lan-pairing-v1' : 'lan-v1';
    assert.equal(proof, createHmac('sha256', key).update(`${purpose}\n${board}\n${ownershipEpoch}\n${nonce}`).digest('hex'));
    if (pairingAccess) {
      const decrypt = createDecipheriv('aes-256-gcm', key, Buffer.from(pairingAccess.iv, 'hex'));
      decrypt.setAuthTag(Buffer.from(pairingAccess.tag, 'hex'));
      const message = JSON.parse(Buffer.concat([decrypt.update(Buffer.from(pairingAccess.ciphertext, 'hex')), decrypt.final()]));
      assert.deepEqual(message, { action: pairingMode ? 'stop_pairing' : 'start_pairing', adminPassword: 'fixture password', nonce, challenge });
      commands++;
      pairingMode = !pairingMode;
    }
    challenge = randomBytes(16).toString('hex');
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const body = { requestNonce: nonce, ownershipEpoch, status: { deviceId: board, pairingMode, pairingChallenge: challenge } };
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify(body)), cipher.final()]);
    return { ok: true, json: async () => ({ iv: iv.toString('hex'), ciphertext: ciphertext.toString('hex'), tag: cipher.getAuthTag().toString('hex') }) };
  } }, { './localIotService': parser });
  const client = load('deviceTransport', inside, { './ownedLocalWeb': transport, './pairingProtocol': await import('../src/services/pairingProtocol.ts') });
  await client.setPairingMode(board, 2, secret, 'fixture password', true);
  assert.equal(pairingMode, true);
  await client.setPairingMode(board, 2, secret, 'fixture password', false);
  assert.equal(pairingMode, false);
  assert.equal(commands, 2);
});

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
