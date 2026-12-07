import { modelConnection, withTimeout } from './modelClient.js';
const getClient = modelConnection(() =>
  process.env.HYGROW_GROWTH_PREDICTION_SPACE || 'sam120904/hydrogrow-ai-growth-prediction');
export async function predictGrowth({ temperature, humidity, tds, ph }) {
  const result = await withTimeout(getClient().then(client => client.predict('/predict', { temperature, humidity, tds, ph })), 7_000);
  return result.data;
}
