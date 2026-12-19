import { StyleSheet, Text, View } from 'react-native';
import { Banknote, CreditCard } from 'lucide-react-native';
import { PressableScale } from './PressableScale';
import { paymentMethods, type Method } from '../services/paymentSettings';
import { borderRadius, spacing, useThemeColors } from '../theme/theme';

export function MarketPaymentOptions({ online, onChange, disabled, available, preferred }: {
  online: boolean;
  onChange: (online: boolean) => void;
  disabled?: boolean;
  available?: boolean;
  preferred?: Method;
}) {
  const theme = useThemeColors();
  return <View style={styles.group} accessibilityRole="radiogroup" accessibilityLabel="Payment method">
    <Text style={[styles.label, { color: theme.text }]}>Payment method</Text>
    {[
      { value: false, label: 'Cash on delivery', Icon: Banknote },
      { value: true, label: 'Online payment', Icon: CreditCard },
    ].map(({ value, label, Icon }) => {
      const checked = value === online;
      const unavailable = value && !available;
      return <PressableScale key={label} accessibilityRole="radio" accessibilityState={{ checked }} aria-checked={checked}
        accessibilityLabel={label} disabled={disabled || unavailable} onPress={() => onChange(value)}
        style={[styles.option, { borderColor: checked ? theme.accent : theme.border, backgroundColor: checked ? theme.activeTint : theme.surface }]}>
        <Icon size={18} color={checked ? theme.accent : theme.textSecondary} />
        <View style={styles.copy}>
          <Text style={[styles.label, { color: theme.text }]}>{label}</Text>
          {value && <Text style={{ color: theme.textSecondary }}>{unavailable ? 'Unavailable for this checkout'
            : preferred && preferred !== 'cod' && preferred !== 'online' ? paymentMethods[preferred] + ' preferred · Razorpay' : 'UPI, cards and netbanking via Razorpay'}</Text>}
        </View>
        <View style={[styles.radio, { borderColor: checked ? theme.accent : theme.borderStrong }]}>
          {checked && <View style={[styles.dot, { backgroundColor: theme.accent }]} />}
        </View>
      </PressableScale>;
    })}
  </View>;
}

const styles = StyleSheet.create({
  group: { gap: spacing.xs },
  label: { fontSize: 15, fontWeight: '700' },
  option: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 48,
    padding: spacing.sm, borderWidth: 1, borderRadius: borderRadius.md },
  copy: { flex: 1, minWidth: 0, gap: 3 },
  radio: { width: 18, height: 18, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderRadius: 9 },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
