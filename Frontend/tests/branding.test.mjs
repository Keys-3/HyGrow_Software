import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const fromApp = path => new URL(`../${path}`, import.meta.url);
const { expo } = JSON.parse(readFileSync(fromApp('app.json'), 'utf8'));

function checkPng(path, size) {
  const png = readFileSync(fromApp(path));
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', path);
  assert.equal(png.subarray(12, 16).toString(), 'IHDR', path);
  assert.equal(png.readUInt32BE(16), size, path);
  assert.equal(png.readUInt32BE(20), size, path);
  return png[25];
}

test('native launcher and splash config points to the two full-resolution theme icons', () => {
  const { light, dark } = expo.ios.icon;
  const [, splash] = expo.plugins.find(plugin => Array.isArray(plugin) && plugin[0] === 'expo-splash-screen');
  assert.notEqual(light, dark);
  assert.equal(expo.icon, light);
  assert.equal(splash.image, light);
  assert.equal(splash.dark.image, dark);
  for (const path of [light, dark]) {
    assert.equal(checkPng(path, 1024), 2, 'launcher images are full-bleed opaque RGB');
  }
  const { foregroundImage, monochromeImage } = expo.android.adaptiveIcon;
  for (const path of [foregroundImage, monochromeImage]) {
    assert.equal(checkPng(path, 1024), 6, 'adaptive layers have transparent padding');
  }
});

test('the web install manifest and browser tabs have real public icons', () => {
  const html = readFileSync(fromApp('public/index.html'), 'utf8');
  const manifest = JSON.parse(readFileSync(fromApp('public/manifest.json'), 'utf8'));
  assert.match(html, /rel="manifest" href="\/manifest\.json"/);
  assert.match(html, /rel="apple-touch-icon" href="\/icons\/hygrow-192\.png"/);
  assert.match(html, /rel="icon"[^>]*href="\/icons\/hygrow-dark-64\.png"/);
  assert.equal(manifest.name, 'HyGrow');
  assert.deepEqual(manifest.icons.map(icon => icon.sizes), ['192x192', '512x512']);
  for (const icon of manifest.icons) checkPng(`public${icon.src}`, Number.parseInt(icon.sizes, 10));
  checkPng('public/icons/hygrow-dark-64.png', 64);
});
