import { useRouter } from 'expo-router';
import { ArrowLeft, ChevronRight } from 'lucide-react-native';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { PressableScale } from '../../../src/components/PressableScale';
import { useMarketCart } from '../../../src/components/MarketCart';
import { borderRadius, spacing, typography, useThemeColors } from '../../../src/theme/theme';

export default function MarketCartScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const { items, remove } = useMarketCart();
  const goBack = () => router.canGoBack() ? router.back() : router.replace('/market');

  return (
    <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={styles.content}>
      <PressableScale accessibilityRole="button" accessibilityLabel="Back from cart" style={styles.button} onPress={goBack}>
        <ArrowLeft size={18} color={colors.primary} />
        <Text style={{ color: colors.primary }}>Back</Text>
      </PressableScale>
      <Text accessibilityRole="header" style={[typography.h2, { color: colors.text }]}>Your cart</Text>
      {items.length === 0 && <>
        <Text style={{ color: colors.textSecondary }}>Your cart is empty.</Text>
        <PressableScale accessibilityRole="button" style={[styles.button, { backgroundColor: colors.action }]}
          onPress={() => router.navigate('/market')}>
          <Text style={[styles.checkoutLabel, { color: colors.actionText }]}>Browse marketplace</Text>
        </PressableScale>
      </>}
      {items.map(item => (
        <View key={item.id} style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Text style={[typography.h3, { color: colors.text }]}>{item.title}</Text>
          <View style={styles.actions}>
            <PressableScale accessibilityRole="button" accessibilityLabel={`Remove ${item.title} from cart`}
              style={styles.button} onPress={() => remove(item.id)}>
              <Text style={{ color: colors.textSecondary }}>Remove</Text>
            </PressableScale>
            <PressableScale accessibilityRole="button" accessibilityLabel={`Checkout ${item.title}`}
              style={[styles.button, { backgroundColor: colors.action }]}
              onPress={() => router.push({ pathname: '/market/[listingId]', params: { listingId: item.id, checkout: 'cart' } })}>
              <Text style={[styles.checkoutLabel, { color: colors.actionText }]}>Checkout</Text>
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
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: spacing.sm },
  button: {
    alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: spacing.xs,
    minHeight: 44, paddingHorizontal: spacing.sm, borderRadius: borderRadius.md,
  },
  checkoutLabel: { fontWeight: '700' },
});
