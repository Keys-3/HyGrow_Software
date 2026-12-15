import { useIsFocused } from 'expo-router';
import { createContext, useContext, useEffect, useState, type PropsWithChildren } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { defaultSearch, mergeLines, restoreLines, type BasketLine } from '../utils/marketShop';

type Cart = {
  items: BasketLine[];
  ready: boolean;
  add: (item: Pick<BasketLine, 'id' | 'title'>) => void;
  remove: (id: string) => void;
  setQuantity: (id: string, quantity: number) => void;
  filters: typeof defaultSearch;
  filter: (changes: Partial<typeof defaultSearch>) => void;
};

const MarketCartContext = createContext<Cart | null>(null);
const guestKey = 'hygrow.cart.guest';

export function MarketCartProvider({ children, customerId }: PropsWithChildren<{ customerId?: string }>) {
  const [items, setItems] = useState<BasketLine[]>([]);
  const [ready, setReady] = useState(false);
  const [filters, setFilters] = useState(defaultSearch);
  const focused = useIsFocused();
  const key = customerId ? 'hygrow.cart.customer.' + customerId : guestKey;

  useEffect(() => {
    if (!focused) { setReady(false); return; }
    let active = true;
    async function restore() {
      try {
        const account = restoreLines(await AsyncStorage.getItem(key));
        const guest = customerId ? restoreLines(await AsyncStorage.getItem(guestKey)) : [];
        if (!active) return;
        const restored = mergeLines(account, guest);
        setItems(restored);
        if (guest.length) {
          await AsyncStorage.setItem(key, JSON.stringify(restored));
          await AsyncStorage.removeItem(guestKey);
        }
      } catch { /* Private browsing may only allow an in-memory cart. */ }
      finally { if (active) setReady(true); }
    }
    void restore();
    return () => { active = false; };
  }, [key, customerId, focused]);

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

export function useMarketCart() {
  const cart = useContext(MarketCartContext);
  if (!cart) throw new Error('Market cart requires the marketplace layout.');
  return cart;
}
