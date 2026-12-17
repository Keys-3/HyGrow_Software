import { useIsFocused } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type PropsWithChildren } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { defaultSearch, mergeLines, restoreLines, type BasketLine } from '../utils/marketShop';
import { requestCoolifyMarketplace } from '../services/coolifyMarketplace';
import { captureAuthSession } from '../services/authHeaders';
import useAppStore from '../store/useAppStore';

type Cart = {
  items: BasketLine[];
  ready: boolean;
  updating?: boolean;
  error?: string;
  refresh?: () => void;
  add: (item: Pick<BasketLine, 'id' | 'title'>) => void;
  remove: (id: string) => void;
  setQuantity: (id: string, quantity: number) => void;
  filters: typeof defaultSearch;
  filter: (changes: Partial<typeof defaultSearch>) => void;
};

const MarketCartContext = createContext<Cart | null>(null);
const guestKey = 'hygrow.cart.guest';

export function MarketCartProvider({ children, customerId }: PropsWithChildren<{ customerId?: string }>) {
  if (customerId) return <CloudMarketCartProvider customerId={customerId}>{children}</CloudMarketCartProvider>;
  return <LocalMarketCartProvider>{children}</LocalMarketCartProvider>;
}

function LocalMarketCartProvider({ children }: PropsWithChildren) {
  const [items, setItems] = useState<BasketLine[]>([]);
  const [ready, setReady] = useState(false);
  const [filters, setFilters] = useState(defaultSearch);
  const focused = useIsFocused();
  const key = guestKey;

  useEffect(() => {
    if (!focused) { setReady(false); return; }
    let active = true;
    async function restore() {
      try {
        const account = restoreLines(await AsyncStorage.getItem(key));
        if (!active) return;
        setItems(account);
      } catch { /* Private browsing may only allow an in-memory cart. */ }
      finally { if (active) setReady(true); }
    }
    void restore();
    return () => { active = false; };
  }, [key, focused]);

  useEffect(() => {
    if (ready) void AsyncStorage.setItem(key, JSON.stringify(items)).catch(() => {});
  }, [items, ready, key]);

  const add: Cart['add'] = ({ id, title }) => setItems(current =>
    current.some(entry => entry.id === id) ? current : [...current, { id, title, quantity: 1 }]);
  const remove = (id: string) => setItems(current => current.filter(item => item.id !== id));
  const setQuantity = (id: string, quantity: number) => {
    if (quantity <= 0) remove(id);
    else setItems(current => current.map(item => item.id === id ? { ...item, quantity } : item));
  };
  const filter: Cart['filter'] = changes => setFilters(current => ({ ...current, ...changes }));
  return <MarketCartContext.Provider value={{ items, ready, add, remove, setQuantity, filters, filter }}>
    {children}
  </MarketCartContext.Provider>;
}

export function CloudMarketCartProvider({ children, customerId, delegated = false }:
  PropsWithChildren<{ customerId: string; delegated?: boolean }>) {
  const [items, setItems] = useState<BasketLine[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [updating, setUpdating] = useState(false);
  const [filters, setFilters] = useState(defaultSearch);
  const focused = useIsFocused();
  const generation = useRef(0);
  const queue = useRef(Promise.resolve());
  const pending = useRef(0);
  const accountId = delegated ? customerId : undefined;
  const actorId = useAppStore(state => state.user?.id);
  const run = useCallback((request: () => Promise<{ items: BasketLine[] }>, write = false) => {
    const scope = generation.current;
    const current = captureAuthSession(actorId);
    pending.current++;
    if (write) setUpdating(true);
    queue.current = queue.current.then(async () => {
      if (scope !== generation.current || !current()) return;
      try {
        const result = await request();
        if (scope !== generation.current || !current()) return;
        setItems(restoreLines(JSON.stringify(result.items)));
        setReady(true);
        setError('');
      } catch (failure) {
        if (scope === generation.current) setError(failure instanceof Error ? failure.message : 'Could not sync the cart.');
      }
    }).finally(() => {
      pending.current--;
      if (write && scope === generation.current) setUpdating(false);
    });
  }, [actorId]);
  const refresh = useCallback(() => {
    if (!pending.current) run(() => requestCoolifyMarketplace('/cart', { authenticated: true, accountId }));
  }, [run, accountId]);
  useEffect(() => {
    if (!focused) return;
    setUpdating(false);
    const current = captureAuthSession(actorId);
    run(async () => {
      if (!delegated) {
        const key = 'hygrow.cart.customer.' + customerId;
        const saved = await AsyncStorage.getItem(key).catch(() => null);
        const guest = await AsyncStorage.getItem(guestKey).catch(() => null);
        const items = mergeLines(restoreLines(saved), restoreLines(guest));
        if (!current()) throw new Error('Your sign-in session changed.');
        if (items.length) {
          const merged = await requestCoolifyMarketplace<{ items: BasketLine[] }>('/cart', {
            method: 'POST', authenticated: true, body: { items },
          });
          await AsyncStorage.multiRemove([key, guestKey]).catch(() => {});
          return merged;
        }
      }
      return requestCoolifyMarketplace('/cart', { authenticated: true, accountId });
    });
    const timer = setInterval(refresh, 6000);
    return () => { generation.current++; clearInterval(timer); };
  }, [accountId, actorId, customerId, delegated, focused, refresh, run]);
  const setQuantity = (id: string, quantity: number) => run(() => requestCoolifyMarketplace('/cart/' + encodeURIComponent(id), {
    method: quantity > 0 ? 'PATCH' : 'DELETE', authenticated: true, accountId,
    ...(quantity > 0 && { body: { quantity } }),
  }), true);
  return <MarketCartContext.Provider value={{
    items, ready, updating, error, refresh, filters, setQuantity,
    add: ({ id }) => run(() => requestCoolifyMarketplace('/cart', {
      method: 'POST', authenticated: true, accountId, body: { items: [{ id, quantity: 1 }] },
    }), true),
    remove: id => setQuantity(id, 0),
    filter: changes => setFilters(current => ({ ...current, ...changes })),
  }}>{children}</MarketCartContext.Provider>;
}

export function useMarketCart() {
  const cart = useContext(MarketCartContext);
  if (!cart) throw new Error('Market cart requires the marketplace layout.');
  return cart;
}
