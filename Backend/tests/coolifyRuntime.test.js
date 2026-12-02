import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { createCoolifyRuntime } from '../services/coolifyRuntime.js';

const env = {
  HYGROW_DATA_BACKEND: 'postgres',
  DATABASE_URL: 'postgres://preview:synthetic-password@postgres/hygrow',
  REDIS_URL: 'redis://:synthetic-password@redis:6379',
};

function fixture(options = {}) {
  const calls = [];
  const pool = Object.assign(new EventEmitter(), {
    async query({ text, query_timeout }) {
      assert.ok(query_timeout > 0);
      calls.push(text);
    },
    async end() { calls.push('pool end'); },
  });
  const redis = Object.assign(new EventEmitter(), {
    isOpen: false,
    isReady: false,
    async connect() {
      calls.push('redis connect');
      this.isOpen = true;
      this.isReady = true;
    },
    async ping() { calls.push('PING'); return 'PONG'; },
    destroy() {
      calls.push('redis destroy');
      this.isOpen = false;
      this.isReady = false;
    },
  });
  const runtime = createCoolifyRuntime({
    env,
    createPool: config => { calls.push(['pool', config]); return pool; },
    createRedis: config => { calls.push(['redis', config]); return redis; },
    ...options,
  });
  return { calls, pool, redis, runtime };
}

test('the current runtime requires Postgres and rejects Firebase configuration', () => {
  const unexpected = () => assert.fail('No Coolify clients should be created');
  assert.throws(() => createCoolifyRuntime({ env: { ...env, HYGROW_DATA_BACKEND: 'firebase' }, createPool: unexpected, createRedis: unexpected }), /Unsupported HYGROW_DATA_BACKEND/);
  assert.throws(() => createCoolifyRuntime({ env: {}, createPool: unexpected, createRedis: unexpected }), /DATABASE_URL must be a PostgreSQL URL/);
});

test('invalid connection settings and client errors omit secret values', () => {
  assert.throws(() => fixture({ env: { ...env, DATABASE_URL: '   ' } }), /^Error: DATABASE_URL must be a PostgreSQL URL\.$/);
  assert.throws(() => fixture({ env: { ...env, REDIS_URL: 'https://user:secret@example.test' } }), /^Error: REDIS_URL must be a Redis URL\.$/);
  assert.throws(() => fixture({ env: { ...env, HYGROW_DATA_BACKEND: 'unknown' } }), /^Error: Unsupported HYGROW_DATA_BACKEND\.$/);
  assert.throws(() => fixture({ createPool() { throw new Error(env.DATABASE_URL); } }), /^Error: Could not initialize PostgreSQL\.$/);
});

test('readiness checks both dependencies and connects Redis only once', async () => {
  const { calls, runtime, pool, redis } = fixture();
  assert.equal(runtime.pool, pool);
  assert.deepEqual(calls.map(([type]) => type), ['pool', 'redis']);
  assert.equal(calls[0][1].connectionString, env.DATABASE_URL);
  assert.equal(calls[1][1].url, env.REDIS_URL);
  assert.equal(calls[1][1].disableOfflineQueue, true);
  const first = runtime.checkReadiness();
  const checks = await Promise.all([first, runtime.checkReadiness(), runtime.getRedis()]);
  assert.deepEqual(checks, [
    { ready: true, postgres: true, redis: true },
    { ready: true, postgres: true, redis: true },
    redis,
  ]);
  assert.deepEqual(calls.slice(2), ['SELECT 1', 'redis connect', 'PING']);
  pool.emit('error', new Error(env.DATABASE_URL));
  redis.emit('error', new Error(env.REDIS_URL));
  await Promise.all([runtime.close(), runtime.close()]);
  assert.deepEqual(calls.slice(5).sort(), ['pool end', 'redis destroy']);
  assert.deepEqual(await runtime.checkReadiness(), { ready: false, postgres: false, redis: false });
  await assert.rejects(runtime.getRedis(), /Redis is unavailable/);
});

test('readiness returns bounded, independent results and retries a failed Redis connection', async () => {
  const { runtime, pool, redis } = fixture({ timeoutMs: 20 });
  pool.query = () => new Promise(() => {});
  const connect = redis.connect;
  redis.connect = async () => { throw new Error(env.REDIS_URL); };
  assert.deepEqual(await runtime.checkReadiness(), { ready: false, postgres: false, redis: false });
  await assert.rejects(runtime.getRedis(), /^Error: Redis is unavailable\.$/);
  redis.connect = connect;
  assert.deepEqual(await runtime.checkReadiness(), { ready: false, postgres: false, redis: true });
  pool.query = async () => {};
  let pingAttempts = 0;
  redis.ping = () => {
    pingAttempts++;
    return new Promise(() => {});
  };
  assert.deepEqual(await runtime.checkReadiness(), { ready: false, postgres: true, redis: false });
  assert.deepEqual(await runtime.checkReadiness(), { ready: false, postgres: true, redis: false });
  assert.equal(pingAttempts, 1);
  await runtime.close();
});
