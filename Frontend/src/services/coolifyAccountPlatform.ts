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

type BrowserStorage = 'localStorage' | 'sessionStorage';

function readSession(storage: BrowserStorage) {
  try {
    return typeof window === 'undefined' ? null : window[storage].getItem(sessionKey);
  } catch {
    return null;
  }
}

function writeSession(storage: BrowserStorage, value: string | null, previous?: string) {
  try {
    if (typeof window === 'undefined') return false;
    const area = window[storage];
    if (value !== null) area.setItem(sessionKey, value);
    else if (previous === undefined || area.getItem(sessionKey) === previous) area.removeItem(sessionKey);
    return true;
  } catch {
    return false;
  }
}

export async function readCoolifySession() {
  const saved = readSession('localStorage');
  const tabSession = readSession('sessionStorage');
  if (tabSession !== null) {
    // Promote a session from an already-open tab when persistent storage is available.
    if (saved !== null || writeSession('localStorage', tabSession)) writeSession('sessionStorage', null);
  }
  return saved ?? tabSession;
}

export async function writeCoolifySession(value: string | null, previous?: string) {
  const persisted = writeSession('localStorage', value, previous);
  writeSession('sessionStorage', persisted ? null : value, previous);
}
