import { useRouter } from 'expo-router';
import { ArrowLeft, ChevronRight } from 'lucide-react-native';
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { PressableScale } from '../../../src/components/PressableScale';
import { useMarketCart } from '../../../src/components/MarketCart';
import { useOpenDrawerAtRoot } from '../../../src/components/MobileNavigationShell';
import { useNavigationTransition } from '../../../src/components/transitions/ScreenTransitionProvider';
import { borderRadius, spacing, typography, useThemeColors } from '../../../src/theme/theme';

export default function MarketCartScreen() {
  const router = useRouter();
  const openDrawerAtRoot = useOpenDrawerAtRoot();
  const navigate = useNavigationTransition();
  const colors = useThemeColors();
  const { items, remove } = useMarketCart();
  const goBack = openDrawerAtRoot ?? (() => router.canGoBack() ? router.back() : router.replace('/market'));

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <PressableScale accessibilityRole="button" accessibilityLabel="Back from cart" style={styles.button} onPress={goBack}>
        <ArrowLeft size={18} color={colors.accent} />
        <Text style={{ color: colors.accent }}>Back</Text>
      </PressableScale>
      <Text accessibilityRole="header" style={[typography.h2, { color: colors.text }]}>Your cart</Text>
      {items.length === 0 && <>
        <Text style={{ color: colors.textSecondary }}>Your cart is empty.</Text>
        <PressableScale accessibilityRole="button" style={[styles.button, { backgroundColor: colors.action }]}
          onPress={() => Platform.OS === 'web'
            ? router.navigate('/market')
            : navigate('/market', 'Marketplace', 'sidebar')}>
          <Text style={[styles.checkoutLabel, { color: colors.actionText }]}>Browse marketplace</Text>
        </PressableScale>
      </>}
      {items.map(item => (
        <View key={item.id} {...(Platform.OS === 'web' && { dataSet: { hygrowPanel: 'true' } })} style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Text style={[typography.h3, { color: colors.text }]}>{item.title}</Text>
          <View style={styles.actions}>
            <PressableScale accessibilityRole="button" accessibilityLabel={`Remove ${item.title} from cart`}
              style={[styles.button, styles.itemButton]} onPress={() => remove(item.id)}>
              <Text style={[styles.itemLabel, { color: colors.textSecondary }]}>Remove</Text>
            </PressableScale>
            <PressableScale accessibilityRole="button" accessibilityLabel={`Checkout ${item.title}`}
              style={[styles.button, styles.itemButton, { backgroundColor: colors.action }]}
              onPress={() => router.push({ pathname: '/market/[listingId]', params: { listingId: item.id, checkout: 'cart' } })}>
              <Text style={[styles.itemLabel, styles.checkoutLabel, { color: colors.actionText }]}>Checkout</Text>
              <ChevronRight size={16} color={colors.actionText} />
            </PressableScale>
          </View>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { width: '100%', maxWidth: 720, alignSelf: 'center', padding: spacing.lg, gap: spacing.md },
  card: { borderWidth: 1, borderRadius: borderRadius.lg, padding: spacing.md, gap: spacing.sm },
  actions: { flexDirection: 'row', gap: spacing.sm },
  itemButton: { flex: 1, minWidth: 0, alignSelf: 'stretch', justifyContent: 'center' },
  itemLabel: { flexShrink: 1, textAlign: 'center' },
  button: {
    alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: spacing.xs,
    minHeight: 44, paddingHorizontal: spacing.sm, borderRadius: borderRadius.md,
  },
  checkoutLabel: { fontWeight: '700' },
});
