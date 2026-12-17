import { useEffect, useState } from 'react';
import { useAccountWorkspace } from '../components/AccountWorkspace';
import { saveAddresses } from '../components/DeliveryAddresses';
import { captureAuthSession, fetchWithAuth } from '../services/authHeaders';
import useAppStore from '../store/useAppStore';

export function useCheckoutCustomer() {
  const actor = useAppStore(state => state.user);
  const workspace = useAccountWorkspace();
  const account = actor?.role === 'admin' && workspace?.account.role === 'customer' ? workspace.account : undefined;
  const accountId = account?.id;
  const [profile, setProfile] = useState();
  const [error, setError] = useState('');
  const path = '/api/account/admin/accounts/' + encodeURIComponent(accountId ?? '') + '/addresses';

  useEffect(() => {
    if (!accountId) return;
    const controller = new AbortController();
    const current = captureAuthSession(actor.id);
    setError('');
    void fetchWithAuth(path, { signal: controller.signal }).then(async response => {
      const body = await response.json();
      if (!response.ok || body.account?.uid !== accountId) throw new Error(body.message || 'Could not load delivery addresses.');
      if (current() && !controller.signal.aborted) setProfile(body.account);
    }).catch(failure => {
      if (current() && !controller.signal.aborted) setError(failure.message);
    });
    return () => controller.abort();
  }, [accountId, actor?.id, path]);

  const user = account ? { ...account, ...(profile?.uid === accountId ? profile : {}) } : actor;
  return {
    user, actorId: actor?.id, accountId, error,
    loading: Boolean(accountId && profile?.uid !== accountId && !error),
    async save(user, addresses) {
      if (!accountId) return saveAddresses(user, addresses);
      const current = captureAuthSession(actor.id);
      if (!current()) throw new Error('Sign in again to save delivery addresses.');
      const response = await fetchWithAuth(path, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ addresses, revision: user.addressBookRevision ?? 0 }),
      });
      const body = await response.json();
      if (!current()) throw new Error('Your sign-in session changed.');
      if (!response.ok || body.account?.uid !== accountId) throw new Error(body.message || 'Could not save delivery addresses.');
      setProfile(body.account);
    },
  };
}
