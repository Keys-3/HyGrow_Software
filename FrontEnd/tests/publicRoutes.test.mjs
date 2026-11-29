import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const { getRoutes } = require('expo-router/build/getRoutes');
const { stripGroupSegmentsFromPath } = require('expo-router/build/matchers');

test('public landing and sign-in resolve to separate Expo Router paths', () => {
  const files = readdirSync(new URL('../app/', import.meta.url), { recursive: true })
    .filter((file) => /\.[jt]sx?$/.test(file))
    .map((file) => './' + file.replace(/\\/g, '/'));
  const context = Object.assign(() => ({ default: () => null }), { keys: () => files });
  const list = (node) => [node, ...(node.children || []).flatMap(list)];
  const routes = list(getRoutes(context)).filter((node) => node.type === 'route' && !node.internal);
  const matches = (pathname) => routes
    .filter((node) => stripGroupSegmentsFromPath(node.contextKey.slice(2).replace(/\.[jt]sx?$/, ''))
      .replace(/(^|\/)index$/, '') === pathname)
    .map((node) => node.contextKey);

  assert.deepEqual(matches(''), ['./index.js']);
  assert.deepEqual(matches('home'), ['./home.js']);
  assert.deepEqual(matches('login'), ['./(auth)/login.js']);
});
