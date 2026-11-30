import { getCoolifyToken } from './coolifyAccount';
import { coolifyAccountUrl, fetchCoolifyAccount } from './coolifyAccountPlatform';

interface MarketRequest {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  authenticated?: boolean;
  signal?: AbortSignal;
}

const marketPath = /^\/(?:inventory|listings|orders)(?:\/[a-z0-9-]+){0,2}$/i;

export async function requestCoolifyMarketplace<T>(path: string, options: MarketRequest = {}): Promise<T> {
  if (!marketPath.test(path)) throw new Error('Invalid Marketplace request.');
  const { method = 'GET', body, authenticated = false, signal } = options;
  const token = authenticated ? getCoolifyToken() : null;
  if (authenticated && !token) throw new Error('Sign in to continue.');
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) abort();
  const timeout = setTimeout(abort, 15_000);
  try {
    const response = await fetchCoolifyAccount(coolifyAccountUrl(`/api/marketplace${path}`), {
      method, signal: controller.signal,
      headers: {
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }).catch(() => { throw new Error('Could not reach Marketplace. Check your connection and try again.'); });
    const result = await response.json().catch(() => null);
    if (authenticated && getCoolifyToken() !== token) throw new Error('Your sign-in session changed.');
    if (!response.ok || !result) {
      throw new Error(typeof result?.message === 'string' ? result.message : 'Marketplace could not complete the request.');
    }
    return result as T;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}
