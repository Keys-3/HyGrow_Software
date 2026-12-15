import sharp from 'sharp';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { saveTempImage, deleteTempImage } from '../utils/tempFile.js';
import { prepareImageUpload, assertWebpUpload, MAX_IMAGE_BYTES } from '../utils/imageUpload.js';

const png = await sharp({ create: { width: 10, height: 8, channels: 4, background: 'transparent' } }).png().toBuffer();

test('data URL images are decoded without treating the MIME header as image bytes', async () => {
  const file = await saveTempImage(`data:image/png;base64,${png.toString('base64')}`, 'leaf.png');
  try {
    const info = await sharp(await readFile(file)).metadata();
    assert.ok(file.endsWith('.webp'));
    assert.deepEqual([info.format, info.width, info.height, info.hasAlpha], ['webp', 10, 8, true]);
  }
  finally { await deleteTempImage(file); }
});

test('phone photos retain orientation, discard metadata and fit within 1920 pixels', async () => {
  const jpeg = await sharp({ create: { width: 2400, height: 1200, channels: 3, background: 'green' } })
    .withMetadata({ orientation: 6 }).jpeg().toBuffer();
  const { bytes: webp } = await prepareImageUpload(jpeg.toString('base64'));
  const info = await sharp(webp).metadata();
  assert.deepEqual([info.format, info.width, info.height, info.exif], ['webp', 960, 1920, undefined]);
  const { bytes: again } = await prepareImageUpload(webp);
  assert.equal((await sharp(again).metadata()).format, 'webp');
  await assert.rejects(prepareImageUpload(png.subarray(0, 16)), { status: 400 });
});

test('image upload rejects malformed base64 and non-image bytes', async () => {
  for (const value of ['@@not-base64', Buffer.from('hello').toString('base64')]) {
    let file;
    try {
      await assert.rejects(async () => { file = await saveTempImage(value, 'leaf.jpg'); });
    } finally { if (file) await deleteTempImage(file); }
  }
});

test('valid images at the size limit decode without a regular-expression stack overflow', async () => {
  const image = Buffer.alloc(MAX_IMAGE_BYTES); png.copy(image);
  const upload = await prepareImageUpload(image.toString('base64'));
  assert.equal(upload.extension, '.webp');
  assertWebpUpload(upload.bytes, upload.mimeType);
  assert.throws(() => assertWebpUpload(png, upload.mimeType), { status: 400 });
  assert.throws(() => assertWebpUpload(upload.bytes, 'image/jpeg'), { status: 400 });
  assert.equal((await prepareImageUpload(image)).sourceHash, upload.sourceHash);
  const tooLarge = Buffer.alloc(MAX_IMAGE_BYTES + 1); png.copy(tooLarge);
  await assert.rejects(prepareImageUpload(tooLarge.toString('base64')), { status: 413 });
});
