import { createHash } from 'node:crypto';
import { HttpError } from '../utils/errors.js';

const incrementWindow = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
return count
`;

export function createRedisRateLimit(getRedis, { scope, max, windowMs, key = req => req.ip }) {
  return async (req, res, next) => {
    const identifier = key(req);
    const digest = createHash('sha256').update(String(identifier || 'unknown')).digest('hex');
    const redisKey = 'hygrow:limits:' + scope + ':' + digest;
    let count;
    try {
      const client = await getRedis();
      const signal = AbortSignal.timeout(2500);
      count = await client.withAbortSignal(signal).eval(incrementWindow, {
        keys: [redisKey],
        arguments: [String(windowMs)],
      });
    } catch {
      throw new HttpError(503, 'The service is temporarily unavailable.');
    }
    if (count > max) {
      res.setHeader('Retry-After', String(Math.ceil(windowMs / 1000)));
      return res.status(429).json({ success: false, message: 'Too many requests. Try again later.' });
    }
    next();
  };
}
