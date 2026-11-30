const sessionKey = 'hygrow:coolify-account-session';
export const supportsCoolifyOfflineRestore = false;

export type CoolifyAccountRequest = {
  method: string;
  headers: Record<string, string>;
  body?: string;
  signal: AbortSignal;
};

export function coolifyAccountUrl(path: string) { return path; }

export function fetchCoolifyAccount(url: string, request: CoolifyAccountRequest) {
  return fetch(url, { ...request, cache: 'no-store', credentials: 'omit', redirect: 'error' });
}

export async function readCoolifySession(): Promise<string | null> {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage.getItem(sessionKey);
  } catch {
    return null;
  }
}

export async function writeCoolifySession(value: string | null) {
  try {
    if (typeof window === 'undefined') return;
    if (value === null) window.sessionStorage.removeItem(sessionKey);
    else window.sessionStorage.setItem(sessionKey, value);
  } catch { /* The active web session remains usable if the browser blocks storage. */ }
}
