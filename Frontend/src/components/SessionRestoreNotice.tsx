import { StyleSheet, Text, View } from 'react-native';
import { PressableScale } from './PressableScale';
import SkeletonLoader from './SkeletonLoader';
import { borderRadius, spacing, useThemeColors } from '../theme/theme';

export function SessionRestoreNotice({ error, retry }: { error?: string | null; retry: () => void }) {
  const theme = useThemeColors();
  return (
    <View style={[styles.container, { backgroundColor: theme.background }]} accessibilityState={{ busy: !error }}>
      {!error && <SkeletonLoader width={140} height={20} />}
      <Text style={[styles.message, { color: theme.textSecondary }]} accessibilityLiveRegion="polite" accessibilityRole={error ? 'alert' : undefined}>
        {error || 'Restoring your session…'}
      </Text>
      {error && <PressableScale accessibilityRole="button" onPress={retry} style={[styles.button, { backgroundColor: theme.action }]}>
        <Text style={{ color: theme.actionText, fontWeight: '700' }}>Try again</Text>
      </PressableScale>}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: spacing.md, padding: spacing.lg },
  message: { maxWidth: 400, textAlign: 'center', fontSize: 15 },
  button: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: borderRadius.md, minHeight: 44, justifyContent: 'center' },
});
