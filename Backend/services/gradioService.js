import { extname } from 'node:path';
import { HttpError } from '../utils/errors.js';
import { readFile } from 'node:fs/promises';
import { modelConnection, withTimeout } from './modelClient.js';
const getClient = modelConnection(() =>
  process.env.HYGROW_DISEASE_DETECTION_SPACE || 'sam120904/hydro-disease-detector');
export const warmDiseaseModel = getClient;
export async function detectDisease(imagePath) {
  // Read before inference so a timeout cannot leave a provider referring to a deleted file.
  const started = Date.now();
  const extension = extname(imagePath);
  const image = new File([await readFile(imagePath)], 'leaf' + extension, { type: 'image/' + extension.slice(1) });
  let dependencies;
  try { dependencies = await withTimeout(Promise.all([getClient(), import('@gradio/client')]), 6_000); }
  catch { throw new HttpError(503, 'The disease model is starting. Try again in a moment.'); }
  const [client, { handle_file }] = dependencies;
  try { return await withTimeout(client.predict('/predict', { image: handle_file(image) }), Math.max(100, 14_000 - (Date.now() - started))); }
  catch { throw new HttpError(503, 'The disease model did not finish. Try again in a moment.'); }
}
