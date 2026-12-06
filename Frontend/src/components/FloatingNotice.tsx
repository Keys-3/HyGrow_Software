import { AlertCircle, CheckCircle2, X } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { borderRadius, spacing, useThemeColors } from '../theme/theme';

type Props = {
  message: string;
  kind?: 'error' | 'success';
  offset?: number;
  onDismiss?: () => void;
  action?: { label: string; run: () => void; disabled?: boolean };
};

export function FloatingNotice({ message, kind = 'error', offset = spacing.sm, onDismiss, action }: Props) {
  const theme = useThemeColors();
  if (!message) return null;
  const error = kind === 'error';
  const Icon = error ? AlertCircle : CheckCircle2;
  const tone = error ? theme.dangerDark : theme.success;

  return <View testID="floating-notice" pointerEvents="box-none" style={[styles.layer, { top: offset }]}>
    <View style={[styles.notice, { backgroundColor: theme.surface, borderColor: error ? theme.dangerBorder : theme.border }]}>
      <Icon color={tone} size={19} aria-hidden />
      <Text role={error ? 'alert' : 'status'} accessibilityLiveRegion={error ? 'assertive' : 'polite'}
        style={[styles.message, { color: theme.text }]}>{message}</Text>
      {action && <Pressable accessibilityRole="button" disabled={action.disabled} onPress={action.run} style={styles.action}>
        <Text style={[styles.actionText, { color: theme.accent }]}>{action.label}</Text>
      </Pressable>}
      {onDismiss && <Pressable accessibilityRole="button" accessibilityLabel="Dismiss message" onPress={onDismiss} style={styles.close}>
        <X size={17} color={theme.textMuted} />
      </Pressable>}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  layer: { position: 'absolute', zIndex: 20, left: spacing.md, right: spacing.md, alignItems: 'center' },
  notice: { width: '100%', maxWidth: 570, flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    minHeight: 52, paddingLeft: spacing.md, paddingRight: spacing.sm, borderWidth: 1, borderRadius: borderRadius.md,
    shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 5 },
  message: { flex: 1, minWidth: 0, paddingVertical: spacing.sm, fontSize: 14, lineHeight: 20 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  action: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.xs },
  actionText: { fontSize: 13, fontWeight: '700' },
});
