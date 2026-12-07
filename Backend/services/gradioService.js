import { readFile } from 'node:fs/promises';
import { modelConnection, withTimeout } from './modelClient.js';
const getClient = modelConnection(() =>
  process.env.HYGROW_DISEASE_DETECTION_SPACE || 'sam120904/hydro-disease-detector');
export async function detectDisease(imagePath) {
  // Read before inference so a timeout cannot leave a provider referring to a deleted file.
  const image = new Blob([await readFile(imagePath)]);
  return withTimeout(Promise.all([getClient(), import('@gradio/client')])
    .then(([client, { handle_file }]) => client.predict('/predict', { image: handle_file(image) })), 18_000);
}
