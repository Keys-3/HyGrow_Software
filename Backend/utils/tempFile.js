import { mkdir, writeFile, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { prepareImageUpload } from './imageUpload.js';

const uploadDir = path.join(tmpdir(), 'hygrow-images');

export async function saveTempImage(base64) {
  const { bytes, extension } = await prepareImageUpload(base64);
  const filePath = path.join(uploadDir, `${randomUUID()}${extension}`);
  await mkdir(uploadDir, { recursive: true });
  await writeFile(filePath, bytes, { flag: 'wx', mode: 0o600 });
  return filePath;
}

export async function deleteTempImage(filePath) {
  if (!filePath) return;
  try { await unlink(filePath); }
  catch (error) { if (error.code !== 'ENOENT') console.error('Temporary image cleanup failed.'); }
}
