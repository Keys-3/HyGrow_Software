import pg from 'pg';
import { createClient } from 'redis';

const unavailable = () => ({ ready: false, postgres: false, redis: false });

function connectionUrl(value, protocols, error) {
  const text = typeof value === 'string' ? value.trim() : '';
  const url = URL.parse(text);
  if (!url?.hostname || !protocols.includes(url.protocol)) throw new Error(error);
  return text;
}

async function probe(check, timeoutMs) {
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(check).catch(() => false),
      new Promise(resolve => { timer = setTimeout(() => resolve(false), timeoutMs); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export function createCoolifyRuntime({
  env = process.env,
  createPool = options => new pg.Pool(options),
  createRedis = createClient,
  timeoutMs = 2500,
} = {}) {
  const backend = env.HYGROW_DATA_BACKEND?.trim() || 'postgres';
  if (backend === 'firebase') return null;
  if (backend !== 'postgres') throw new Error('Unsupported HYGROW_DATA_BACKEND.');

  const connectionString = connectionUrl(env.DATABASE_URL, ['postgres:', 'postgresql:'], 'DATABASE_URL must be a PostgreSQL URL.');
  const redisUrl = connectionUrl(env.REDIS_URL, ['redis:', 'rediss:'], 'REDIS_URL must be a Redis URL.');
  let pool;
  try {
    pool = createPool({ connectionString, connectionTimeoutMillis: timeoutMs });
  } catch {
    throw new Error('Could not initialize PostgreSQL.');
  }
  let redis;
  try {
    redis = createRedis({
      url: redisUrl,
      disableOfflineQueue: true,
      socket: {
        connectTimeout: timeoutMs,
        reconnectStrategy: retries => retries < 2 ? 100 * 2 ** retries : false,
      },
    });
  } catch {
    void Promise.resolve().then(() => pool.end()).catch(() => {});
    throw new Error('Could not initialize Redis.');
  }

  // Drivers can emit socket errors outside requests. Readiness reports failures without logging raw driver errors.
  pool.on('error', () => {});
  redis.on('error', () => {});

  let stopped = false;
  let connection;
  let pinging;
  let checking;
  let closure;

  async function getRedis() {
    if (stopped) throw new Error('Redis is unavailable.');
    if (redis.isReady) return redis;
    if (!connection && !redis.isOpen) {
      connection = Promise.resolve().then(() => {
        if (stopped) throw new Error('Redis is unavailable.');
        return redis.connect();
      }).catch(() => {
        throw new Error('Redis is unavailable.');
      }).finally(() => { connection = undefined; });
    }
    await connection;
    if (stopped || !redis.isReady) throw new Error('Redis is unavailable.');
    return redis;
  }

  function checkReadiness() {
    if (stopped) return Promise.resolve(unavailable());
    checking ??= Promise.all([
      probe(async () => {
        await pool.query({ text: 'SELECT 1', query_timeout: timeoutMs });
        return true;
      }, timeoutMs),
      probe(() => {
        // A missed deadline must not queue another PING behind an unanswered one.
        pinging ??= getRedis().then(client => client.ping()).then(reply => reply === 'PONG')
          .finally(() => { pinging = undefined; });
        return pinging;
      }, timeoutMs),
    ]).then(([postgres, redisReady]) => stopped ? unavailable() : {
      ready: postgres && redisReady, postgres, redis: redisReady,
    }).finally(() => { checking = undefined; });
    return checking;
  }

  function close() {
    stopped = true;
    closure ??= Promise.allSettled([
      Promise.resolve().then(() => pool.end()),
      Promise.resolve().then(() => { if (redis.isOpen) redis.destroy(); }),
    ]).then(results => {
      if (results.some(result => result.status === 'rejected')) throw new Error('Could not close Coolify data connections.');
    });
    return closure;
  }

  return { pool, getRedis, checkReadiness, close };
}
