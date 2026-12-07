import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const { getRoutes } = require('expo-router/build/getRoutes');
const { stripGroupSegmentsFromPath } = require('expo-router/build/matchers');
const { parse } = require('@babel/parser');
const traverse = require('@babel/traverse').default;

test('both Vercel project roots route API traffic to Coolify and keep app deep links', () => {
  const root = JSON.parse(readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8'));
  const frontend = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  assert.deepEqual(root.rewrites, frontend.rewrites);
  for (const path of ['/api/:path*', '/chat', '/growth', '/readyz']) {
    assert.equal(root.rewrites.find(rule => rule.source === path)?.destination, 'https://hygrow-india.duckdns.org' + path);
  }
  assert.equal(root.rewrites.find(rule => rule.source === '/market/:listing')?.destination, '/app-shell.html');
  assert.ok(root.rewrites.some(rule => rule.source.includes('|settings|') && rule.destination === '/app-shell.html'));
});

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
  assert.deepEqual(matches('signup'), ['./(auth)/signup.js']);
  assert.deepEqual(matches('forgot-password'), ['./(auth)/forgot-password.js']);
  assert.deepEqual(matches('recover-account'), ['./recover-account.tsx']);
  assert.deepEqual(matches('welcome'), ['./welcome.js']);
  assert.deepEqual(matches('logout'), ['./logout.js']);
  assert.deepEqual(matches('customization'), ['./(account)/customization.js']);
  assert.deepEqual(matches('contact-team'), ['./(account)/contact-team.js']);
});

test('JavaScript route renders never use an undeclared variable', () => {
  const app = new URL('../app/', import.meta.url);
  const runtimeGlobals = new Set([
    '__DEV__', 'require', 'window', 'document', 'localStorage', 'sessionStorage', 'navigator', 'performance', 'self',
    'Image', 'FormData', 'HTMLElement', 'FileReader', 'WebSocket', 'fetch', 'alert', 'confirm', 'prompt',
    'MutationObserver', 'IntersectionObserver', 'ResizeObserver', 'requestAnimationFrame', 'cancelAnimationFrame',
  ]);
  const unresolved = [];
  for (const file of readdirSync(app, { recursive: true }).filter(file => file.endsWith('.js'))) {
    const source = readFileSync(new URL(file.replace(/\\/g, '/'), app), 'utf8');
    traverse(parse(source, { sourceType: 'module', plugins: ['jsx'] }), {
      ReferencedIdentifier(path) {
        const { name, loc } = path.node;
        if (!path.scope.getBinding(name) && !runtimeGlobals.has(name) && !(name in globalThis)) {
          unresolved.push(`${file}:${loc.start.line} ${name}`);
        }
      },
    });
  }
  assert.deepEqual(unresolved, []);
});
