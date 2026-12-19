import { useCallback, useEffect, useState } from 'react';
import { captureAuthSession, fetchWithAuth } from '../services/authHeaders';

export function useAdminRead(adminId, path) {
  const [revision, setRevision] = useState(0);
  const [request, setRequest] = useState(null);
  useEffect(() => {
    if (!path) {
      setRequest(null);
      return;
    }
    const controller = new AbortController();
    const stillSignedIn = captureAuthSession(adminId);
    if (!stillSignedIn()) {
      setRequest({ path, revision, error: 'Your admin session is unavailable. Sign in again to continue.' });
      return;
    }
    const timeout = setTimeout(() => {
      controller.abort();
      if (stillSignedIn()) setRequest({ path, revision, error: 'The request timed out. Try again.' });
    }, 15000);
    async function load() {
      try {
        const response = await fetchWithAuth('/api/account/admin' + path, { signal: controller.signal });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) {
          const message = response.status === 404 && path.startsWith('/accounts?')
            ? 'This backend does not expose the admin account directory yet.'
            : body.message || 'Could not load this admin view.';
          throw new Error(message);
        }
        const valid = path.startsWith('/management/')
          ? Array.isArray(body.items) && Number.isInteger(body.total) && body.pageSize > 0
          : path.startsWith('/accounts?') ? Array.isArray(body.accounts)
            : body.account?.uid === path.split('/')[2];
        if (!valid || (path.startsWith('/management/overview?') && !Number.isInteger(body.delivered?.count))) {
          throw new Error('The server returned an incomplete account response. Try again.');
        }
        if (!controller.signal.aborted && stillSignedIn()) setRequest({ path, revision, data: body });
      } catch (error) {
        if (!controller.signal.aborted && stillSignedIn()) setRequest({ path, revision, error: error.message });
      } finally {
        clearTimeout(timeout);
      }
    }
    void load();
    return () => { clearTimeout(timeout); controller.abort(); };
  }, [adminId, path, revision]);
  const current = request?.path === path && request?.revision === revision ? request : null;
  const retry = useCallback(() => setRevision(value => value + 1), []);
  return { ...current, loading: Boolean(path && !current), retry };
}
