import { createHmac, timingSafeEqual } from 'node:crypto';
import { HttpError } from '../utils/errors.js';

const tokenLifetime = 15 * 60;

export function createDeviceCredentials(key, now = Date.now) {
  if (typeof key !== 'string' || !/^[a-f0-9]{64}$/.test(key)) {
    throw new Error('HYGROW_DEVICE_TOKEN_SIGNING_KEY must contain 32 random bytes in lowercase hex.');
  }
  const secret = Buffer.from(key, 'hex');
  const sign = payload => createHmac('sha256', secret).update('hygrow-device-token-v1\n' + payload).digest();
  return {
    issue(deviceId, ownershipEpoch, uid) {
      const expiresAt = Math.floor(now() / 1000) + tokenLifetime;
      const payload = Buffer.from(JSON.stringify({ uid, deviceId, ownershipEpoch, expiresAt })).toString('base64url');
      return { backendToken: 'hgd1.' + payload + '.' + sign(payload).toString('base64url'), expiresIn: tokenLifetime };
    },
    verify(token) {
      const match = /^hgd1\.([A-Za-z0-9_-]{1,1024})\.([A-Za-z0-9_-]{43})$/.exec(token);
      if (!match || !timingSafeEqual(sign(match[1]), Buffer.from(match[2], 'base64url'))) {
        throw new HttpError(401, 'Invalid device credentials.');
      }
      const { uid, deviceId, ownershipEpoch, expiresAt } = JSON.parse(Buffer.from(match[1], 'base64url').toString());
      if (expiresAt <= Math.floor(now() / 1000)) throw new HttpError(401, 'Device credentials expired.');
      return { uid, deviceId, ownershipEpoch, hygrowDevice: true };
    },
  };
}
