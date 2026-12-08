import { modelConnection, withTimeout } from './modelClient.js';
const getClient = modelConnection(() =>
  process.env.HYGROW_GROWTH_PREDICTION_SPACE || 'sam120904/hydrogrow-ai-growth-prediction');
export const warmGrowthModel = getClient;
export async function predictGrowth({ temperature, humidity, tds, ph }) {
  const started = Date.now();
  const client = await withTimeout(getClient(), 4_500);
  const result = await withTimeout(client.predict('/predict', { temperature, humidity, tds, ph }), Math.max(100, 6_000 - (Date.now() - started)));
  return result.data;
}
