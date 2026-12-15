import assert from 'node:assert/strict';
import test from 'node:test';
import { revealTheme } from '../src/components/transitions/revealTheme.ts';

function browser(t, reduced = false) {
  const style = new Map();
  const root = {
    dataset: {},
    style: { setProperty: style.set.bind(style), removeProperty: style.delete.bind(style) },
  };
  globalThis.document = { documentElement: root };
  globalThis.window = { matchMedia: () => ({ matches: reduced }), clearTimeout, setTimeout };
  globalThis.innerWidth = 800;
  globalThis.innerHeight = 600;
  t.after(() => {
    delete globalThis.document;
    delete globalThis.window;
    delete globalThis.innerWidth;
    delete globalThis.innerHeight;
  });
  return { style, root };
}

test('theme reveal covers the farthest corner and cleans up after a second press', async t => {
  const { root, style } = browser(t);
  let changes = 0, skips = 0;
  const change = () => { changes += 1; };
  const button = { getBoundingClientRect: () => ({ left: 180, top: 130, width: 40, height: 40 }) };
  const done = [];
  document.startViewTransition = commit => {
    commit();
    const finished = new Promise(resolve => done.push(resolve));
    return { ready: Promise.resolve(), finished, skipTransition() { skips += 1; done[0](); } };
  };
  revealTheme(button, change);
  assert.equal(style.get('--hg-origin'), '200px 150px');
  assert.equal(style.get('--hg-radius'), '750px');
  revealTheme(null, change);
  await Promise.resolve();
  assert.equal(skips, 1);
  assert.equal(changes, 2);
  assert.equal(root.dataset.hgThemeChange, 'reveal');
  assert.equal(style.get('--hg-origin'), '400px 300px');
  done[1]();
  await Promise.resolve();
  assert.equal(root.dataset.hgThemeChange, undefined);
  assert.equal(style.size, 0);
});

test('reduced motion switches immediately without a snapshot or fade', t => {
  const { root } = browser(t, true);
  document.startViewTransition = () => assert.fail('Unexpected animation');
  let changes = 0;
  revealTheme(null, () => { changes += 1; });
  assert.equal(changes, 1);
  assert.equal(root.dataset.hgThemeChange, undefined);
});

test('browsers without view transitions fade colors only during a manual change', t => {
  const { root } = browser(t);
  let finish;
  window.setTimeout = callback => { finish = callback; };
  revealTheme(null, () => assert.equal(root.dataset.hgThemeChange, 'fade'));
  finish();
  assert.equal(root.dataset.hgThemeChange, undefined);
});
