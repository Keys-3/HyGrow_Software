import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as thresholds from '../src/utils/plantThresholds.ts';

function readModule(filename, require) {
  const source = readFileSync(new URL(filename, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  runInNewContext(outputText, { exports, require, URL });
  return exports;
}

const cropImages = readModule('../src/utils/cropImages.ts', name => {
  if (name === './plantThresholds') return thresholds;
  assert.ok(readFileSync(new URL(name, new URL('../src/utils/cropImages.ts', import.meta.url))).length > 0);
  return name.split('/').at(-1);
});
const { getProduceImageSource, getPublicProducePhotoUrl, PRODUCE_PRESETS } = readModule('../src/utils/produceImages.ts', name => {
  assert.equal(name, './cropImages');
  return cropImages;
});

test('produce choices and default photos match the Plant Logs crop catalog', () => {
  assert.deepEqual(Array.from(PRODUCE_PRESETS, crop => crop.name), thresholds.cropPresetOptions.map(crop => crop.name));
  for (const crop of PRODUCE_PRESETS) {
    assert.equal(getProduceImageSource(crop.name, crop.category), cropImages.getCropImage(crop.name));
  }
  assert.equal(getProduceImageSource('Fresh Methi', 'Vegetables'), 'fenugreek.jpg');
  assert.equal(getProduceImageSource('Baby Palak', 'Vegetables'), 'spinach.jpg');
  assert.equal(getProduceImageSource('English cucumber', 'Vegetables'), 'cucumber.jpg');
  assert.match(getProduceImageSource('Zucchini', 'Vegetables').uri, /^https:\/\//);
});

test('public seller photos override catalog photos and private references cannot become listing links', () => {
  const url = 'https://grower.example/my-methi.jpg';
  assert.equal(getProduceImageSource('Methi', 'Vegetables', ' ' + url + ' ').uri, url);
  assert.equal(getPublicProducePhotoUrl(url + '?name=crop@2x'), url + '?name=crop@2x');
  for (const blocked of ['hygrow-photo:private/photo', 'file:///my-methi.jpg', 'data:image/png;base64,AA', 'https://user:password@grower.example/']) {
    assert.equal(getPublicProducePhotoUrl(blocked), null);
    assert.equal(getProduceImageSource('Methi', 'Vegetables', blocked), 'fenugreek.jpg');
  }
});

test('the shop uses small WebP tiles while retaining seller links and full gallery photos', () => {
  const file = '../src/utils/marketThumbnail.web.ts';
  const { marketThumbnail } = readModule(file, name => {
    if (name === './plantThresholds') return thresholds;
    if (name === './produceImages') return { getProduceImageSource, getPublicProducePhotoUrl };
    const bytes = readFileSync(new URL(name, new URL(file, import.meta.url)));
    assert.equal(bytes.toString('ascii', 8, 12), 'WEBP');
    const original = name.replace('/catalog/', '/').replace('.webp', '.jpg');
    assert.ok(bytes.length < readFileSync(new URL(original, new URL(file, import.meta.url))).length);
    return name.split('/').at(-1);
  });
  for (const crop of PRODUCE_PRESETS) {
    const photo = getProduceImageSource(crop.name, crop.category);
    assert.equal(marketThumbnail(crop.name, crop.category), photo.replace('.jpg', '.webp'));
  }
  const url = 'https://grower.example/harvest.jpg';
  assert.equal(marketThumbnail('Tomato', 'Vegetables', url).uri, url);
  assert.equal(marketThumbnail('Fresh Methi'), 'fenugreek.webp');
});
