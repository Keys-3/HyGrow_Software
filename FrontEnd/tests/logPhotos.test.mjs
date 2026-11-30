import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as photoData from '../src/utils/logPhotoData.ts';
const code = ts.transpileModule(fs.readFileSync(new URL('../src/services/plantLogPhotos.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const jpeg = '/9j/2Q==';
const png = 'iVBORw0KGgo=';
function service(records = new Map()) {
  let fail = false;
  const getDocs = async (path) => ({ docs: [...records].filter(([ref]) => ref.startsWith(path + '/')).map(([ref, data]) => ({ ref, data: () => data })) });
  const modules = {
    'firebase/firestore': {
      doc: (...args) => args.filter((value) => typeof value === 'string').join('/'), collection: (...args) => args.filter((value) => typeof value === 'string').join('/'), serverTimestamp: () => 'SERVER',
      getDoc: async (ref) => ({ exists: () => records.has(ref), data: () => records.get(ref) }),
      getDocs, getDocsFromServer: getDocs,
      writeBatch: () => { const writes = []; return { set: (ref, data) => writes.push(() => records.set(ref, data)), delete: (ref) => writes.push(() => records.delete(ref)), commit: async () => { if (fail) throw new Error('Upload failed'); writes.forEach((write) => write()); } }; },
    },
    '../../firebase': { db: {}, auth: { currentUser: { uid: 'farmer' } } },
    '../utils/logPhotoData': photoData,
    './logPhotoFiles': { readPhotoBase64: async () => jpeg, cacheLogPhoto: async (_, base64, type) => 'data:' + type + ';base64,' + base64, removeCachedLogPhoto: async () => {}, readCachedLogPhoto: async () => null },
  };
  const module = { exports: {} };
  vm.runInNewContext(code, { module, exports: module.exports, require: (name) => modules[name] });
  return { ...module.exports, records, batch: modules['firebase/firestore'].writeBatch, fail: () => { fail = true; } };
}
test('photos survive a fresh service instance and are removed only by explicit deletion', async () => {
  const first = service();
  const uri = await first.persistLogPhoto('farmer', 'photo-1', 'blob:temporary', jpeg);
  assert.equal(uri, 'hygrow-photo:farmer/photo-1');
  assert.ok([...first.records.values()].every((value) => !JSON.stringify(value).includes('blob:')));
  const afterRefresh = service(first.records);
  assert.equal(await afterRefresh.resolveLogPhoto(uri), 'data:image/jpeg;base64,' + jpeg);
  const deletion = await afterRefresh.stageLogPhotoDeletion(uri);
  const batch = afterRefresh.batch();
  deletion.write(batch);
  assert.equal(first.records.size, 2);
  await batch.commit();
  await deletion.clearCache();
  assert.equal(first.records.size, 0);
  await assert.rejects(service(first.records).resolveLogPhoto(uri), /removed/);
});
test('large photos are split below the document limit and failures never report a saved image', async () => {
  const image = '/9j/' + 'AAAA'.repeat(200000);
  const app = service(); const uri = await app.persistLogPhoto('farmer', 'large', 'file://cache/image.jpg', image);
  assert.equal(app.records.get('plant_log_photos/farmer/images/large').chunkCount, 2);
  assert.equal(await service(app.records).resolveLogPhoto(uri), 'data:image/jpeg;base64,' + image);
  const failed = service(); failed.fail(); await assert.rejects(failed.persistLogPhoto('farmer', 'failed', 'blob:temporary', jpeg), /Upload failed/);
  assert.equal(failed.records.size, 0);
  assert.throws(() => photoData.splitLogPhoto('A'.repeat(7000004)), /smaller/);
});
test('using the byte format preserves PNG camera captures and JPEG output from iOS conversion', async () => {
  const app = service();
  const pngUri = await app.persistLogPhoto('farmer', 'png-capture', 'blob:camera', png);
  const jpegUri = await app.persistLogPhoto('farmer', 'converted', 'file:///file.heic', jpeg);
  assert.equal(await app.resolveLogPhoto(pngUri), 'data:image/png;base64,' + png);
  assert.equal(await app.resolveLogPhoto(jpegUri), 'data:image/jpeg;base64,' + jpeg);
  await assert.rejects(app.persistLogPhoto('farmer', 'invalid', 'blob:invalid', 'QUJD'), /JPEG, PNG or WebP/);
});
test('export corrects the MIME type of older mislabeled photo bytes', async () => {
  const app = service(new Map([
    ['plant_log_photos/farmer/images/recover', { mimeType: 'image/jpeg', chunkCount: 1 }],
    ['plant_log_photos/farmer/images/recover/chunks/0', { index: 0, data: png }],
  ]));
  assert.equal(await app.exportLogPhotoDataUri('hygrow-photo:farmer/recover'), 'data:image/png;base64,' + png);
});
test('photo chunks and the log can be committed together', async () => {
  const app = service();
  const photo = await app.stageLogPhoto('farmer', 'together', 'blob:photo', jpeg);
  const batch = app.batch();
  photo.write(batch);
  batch.set('plant_logs/together', { imageUrl: photo.imageUrl });
  assert.equal(app.records.size, 0);
  await batch.commit();
  assert.equal(app.records.get('plant_logs/together').imageUrl, 'hygrow-photo:farmer/together');
  assert.equal(app.records.get('plant_log_photos/farmer/images/together').chunkCount, 1);
});
