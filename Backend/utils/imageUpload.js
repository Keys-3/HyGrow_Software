import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { HttpError } from './errors.js';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

function imageType(buffer) {
  if (buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'png';
  if (buffer.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) return 'jpeg';
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  throw new HttpError(400, 'Only PNG, JPEG and WebP images are supported.');
}

function decodeImage(base64) {
  if (typeof base64 !== 'string' || !base64) throw new HttpError(400, 'No image supplied.');
  const match = /^data:image\/(png|jpeg|jpg|webp);base64,([\s\S]+)$/i.exec(base64);
  const encoded = match ? match[2] : base64;
  if (encoded.length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4) throw new HttpError(413, 'Image exceeds the 5 MB limit.');
  // A repeated four-character capture can overflow V8's regex stack on multi-MB uploads.
  if (encoded.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)) throw new HttpError(400, 'Invalid base64 image.');
  return Buffer.from(encoded, 'base64');
}

// Keep the compressed upload limit and separately bound the decoded pixel count.
// Bake camera orientation into the still image before stripping EXIF (including GPS).
export async function prepareImageUpload(value) {
  const input = Buffer.isBuffer(value) ? value : decodeImage(value);
  if (!input.length || input.length > MAX_IMAGE_BYTES) throw new HttpError(413, 'Image exceeds the 5 MB limit.');
  imageType(input);
  let buffer;
  try {
    buffer = await sharp(input, { limitInputPixels: 48_000_000 })
      .autoOrient()
      .resize({ width: 1920, height: 1920, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 85 })
      .toBuffer();
  } catch {
    throw new HttpError(400, 'Use a valid PNG, JPEG or WebP photo up to 48 megapixels.');
  }
  if (buffer.length > MAX_IMAGE_BYTES) throw new HttpError(413, 'Converted image exceeds the 5 MB limit.');
  // Use the original bytes for retry identity, independent of the encoder version.
  const sourceHash = createHash('sha256').update(input).digest('hex');
  return { bytes: buffer, mimeType: 'image/webp', extension: '.webp', sourceHash };
}

// Reads may still contain legacy JPEG or PNG photos. Only enforce WebP on new writes.
export function assertWebpUpload(bytes, mimeType) {
  if (mimeType !== 'image/webp' || !Buffer.isBuffer(bytes) || imageType(bytes) !== 'webp') {
    throw new HttpError(400, 'New photos must be converted to WebP before storage.');
  }
}
