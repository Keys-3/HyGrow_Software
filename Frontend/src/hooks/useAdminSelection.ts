import { createContext, useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { captureAuthSession, fetchWithAuth } from '../services/authHeaders';

type SelectedAccount = {
  uid: string;
  name: string;
  email: string;
  role: 'farmer' | 'customer';
  sensors?: Record<string, boolean>;
};

export const AdminSelectionContext = createContext<(ReturnType<typeof useAdminSelection> & { deviceSelections: Map<string, string> }) | null>(null);

export function useAdminSelection(adminId: string | undefined) {
  const [selection, setSelection] = useState<{ owner: string; account: SelectedAccount | null }>();
  const key = adminId && 'hygrow:admin-selected-account:' + adminId;

  useEffect(() => {
    if (Platform.OS !== 'web' || !adminId || !key) return;
    let uid;
    try { uid = sessionStorage.getItem(key); } catch { return; }
    if (!uid || !/^[0-9a-f-]{36}$/i.test(uid)) return;
    const current = captureAuthSession(adminId);
    if (!current()) return;
    const controller = new AbortController();
    void fetchWithAuth('/api/account/admin/accounts/' + encodeURIComponent(uid) + '/settings', {
      signal: controller.signal,
    }).then(async response => {
      if (controller.signal.aborted || !current()) return;
      if (response.status === 404) {
        if (sessionStorage.getItem(key) === uid) sessionStorage.removeItem(key);
        return;
      }
      if (!response.ok) return;
      const { account, preferences } = await response.json();
      if (controller.signal.aborted || !current() || account?.uid !== uid ||
          (account.role !== 'farmer' && account.role !== 'customer')) return;
      setSelection(previous => previous?.owner === adminId ? previous : {
        owner: adminId, account: { ...account, sensors: preferences?.sensors },
      });
    }).catch(() => { /* A failed restore leaves the account picker available. */ });
    return () => controller.abort();
  }, [adminId, key]);

  return {
    account: selection?.owner === adminId ? selection?.account : undefined,
    select(account: SelectedAccount | null) {
      if (!adminId || !key) return;
      setSelection({ owner: adminId, account });
      if (Platform.OS !== 'web') return;
      try {
        if (account) sessionStorage.setItem(key, account.uid);
        else sessionStorage.removeItem(key);
      } catch { /* The current screen still uses the selection. */ }
    },
  };
}
