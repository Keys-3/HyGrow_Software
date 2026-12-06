import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createRequireAuth } from '../middleware/auth.js';
import { request } from './helpers.js';

test('authentication rejects an invalid token without revealing verification details', async () => {
  const app = express();
  app.post('/', createRequireAuth(async () => { throw new Error('Internal details'); }));
  const result = await request(app, '/', {}, { headers: { authorization: 'Bearer invalid' } });
  assert.equal(result.status, 401);
  assert.doesNotMatch(JSON.stringify(result.body), /Internal details/);
});
