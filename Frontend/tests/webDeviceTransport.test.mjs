import assert from 'node:assert/strict';
import { createDecipheriv, webcrypto } from 'node:crypto';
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
