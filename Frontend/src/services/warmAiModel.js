import { fetchWithAuth } from './authHeaders';

export function warmAiModel(model) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3_000);
  void fetchWithAuth('/api/ai/warm/' + model, { method: 'POST', signal: controller.signal })
    .catch(() => {})
    .finally(() => clearTimeout(timeout));
}
