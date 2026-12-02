import { createContext, useContext, useState, type PropsWithChildren } from 'react';
import { useRouter } from 'expo-router';
import { ChevronRight, ShoppingCart } from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';
import { borderRadius, spacing, useThemeColors } from '../theme/theme';
import { PressableScale } from './PressableScale';

type CartItem = { id: string; title: string };
type Cart = {
  items: CartItem[];
  add: (item: CartItem) => void;
  remove: (id: string) => void;
};

const MarketCartContext = createContext<Cart | null>(null);

export function MarketCartProvider({ children }: PropsWithChildren) {
  const [items, setItems] = useState<CartItem[]>([]);
  const add = (item: CartItem) => setItems(current =>
    current.some(entry => entry.id === item.id) ? current : [...current, item]);
  const remove = (id: string) => setItems(current => current.filter(item => item.id !== id));

  return <MarketCartContext.Provider value={{ items, add, remove }}>{children}</MarketCartContext.Provider>;
}

export function useMarketCart() {
  const cart = useContext(MarketCartContext);
  if (!cart) throw new Error('Market cart requires the marketplace layout.');
  return cart;
}

export function MarketCartBar() {
  const router = useRouter();
  const colors = useThemeColors();
  const { items } = useMarketCart();
  if (!items.length) return null;

  const count = `${items.length} ${items.length === 1 ? 'item' : 'items'}`;
  return (
    <View pointerEvents="box-none" style={styles.barPosition}>
      <PressableScale accessibilityRole="button" accessibilityLabel={`View cart, ${count}`}
        onPress={() => router.push('/market/cart')} style={[styles.bar, { backgroundColor: colors.action }]}>
        <ShoppingCart size={20} color={colors.actionText} />
        <Text style={[styles.label, { color: colors.actionText }]}>{count}</Text>
        <Text style={[styles.action, { color: colors.actionText }]}>View cart</Text>
        <ChevronRight size={18} color={colors.actionText} />
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  barPosition: { position: 'absolute', left: spacing.md, right: spacing.md, bottom: spacing.md, alignItems: 'center' },
  bar: {
    width: '100%', maxWidth: 360, minHeight: 52, flexDirection: 'row', alignItems: 'center',
    gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: borderRadius.lg,
    elevation: 5, boxShadow: '0 4px 16px rgba(0, 0, 0, 0.25)',
  },
  label: { flex: 1, fontWeight: '600' },
  action: { fontWeight: '700' },
});
