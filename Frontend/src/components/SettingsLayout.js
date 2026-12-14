import React from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { ArrowLeft, ChevronRight } from 'lucide-react-native';
import PressableScale from './PressableScale';
import { PageScrollView } from './layout/PageScrollView';
import { borderRadius, spacing, typography, useThemeColors } from '../theme/theme';

export const settingsContentStyle = {
  maxWidth: 860,
  paddingTop: spacing.xl,
  paddingBottom: spacing.xxl,
};

/** @param {{ title: string, description?: string, onBack?: () => void, backLabel?: string, actions?: import('react').ReactNode }} props */
export function SettingsHeading({ title, description, onBack, backLabel = 'Settings', actions }) {
  const theme = useThemeColors();
  return (
    <View style={styles.heading}>
      {onBack && <PressableScale accessibilityRole="button" accessibilityLabel={backLabel === 'Back' ? 'Go back' : 'Back to ' + backLabel}
        onPress={onBack} style={styles.back}>
        <ArrowLeft size={17} color={theme.accent} />
        <Text style={[styles.backLabel, { color: theme.accent }]}>{backLabel}</Text>
      </PressableScale>}
      <View style={styles.titleRow}>
        <Text role="heading" aria-level={1} style={[styles.title, { color: theme.text }]}>{title}</Text>
        {actions}
      </View>
      {description && <Text style={[styles.headingDescription, { color: theme.textSecondary }]}>{description}</Text>}
    </View>
  );
}

export function SettingsPage({ title, onBack, backLabel, actions, children, testID, scrollRef, contentContainerStyle, keyboardAware }) {
  return (
    <PageScrollView ref={scrollRef} testID={testID} contentContainerStyle={[settingsContentStyle, contentContainerStyle]}
      automaticallyAdjustKeyboardInsets={keyboardAware && Platform.OS === 'ios'}>
      <SettingsHeading title={title} onBack={onBack} backLabel={backLabel} actions={actions} />
      {children}
    </PageScrollView>
  );
}

/** @param {{ children?: import('react').ReactNode, style?: import('react-native').StyleProp<import('react-native').ViewStyle>, testID?: string }} props */
export function SettingsCard({ children, style, testID }) {
  const theme = useThemeColors();
  return <View testID={testID} {...(Platform.OS === 'web' && { dataSet: { hygrowPanel: 'true' } })} style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }, style]}>{children}</View>;
}

/** @param {{ title: string, children?: import('react').ReactNode }} props */
export function SettingsGroup({ title, children }) {
  const theme = useThemeColors();
  return (
    <View style={styles.group}>
      <Text role="heading" aria-level={2} style={[styles.groupTitle, { color: theme.text }]}>{title}</Text>
      <SettingsCard>{children}</SettingsCard>
    </View>
  );
}

/** @param {{ title: string, description?: string, icon?: import('react').ElementType, iconColor?: string, onPress?: () => void, first?: boolean, stacked?: boolean, children?: import('react').ReactNode, testID?: string, style?: import('react-native').StyleProp<import('react-native').ViewStyle> }} props */
export function SettingsRow({ title, description, icon: Icon, iconColor, onPress, first = false, stacked = false, children, testID, style }) {
  const theme = useThemeColors();
  const Row = onPress ? PressableScale : View;
  return (
    <Row testID={testID} accessibilityRole={onPress ? 'button' : undefined} onPress={onPress}
      activeScale={onPress ? 0.995 : undefined}
      style={[styles.row, stacked && styles.stackedRow, !first && { borderTopWidth: 1, borderTopColor: theme.border }, style]}>
      {Icon ? <View style={[styles.iconTile, { backgroundColor: iconColor && !theme.isDarkMode ? iconColor + '18' : theme.activeTint }]}>
        <Icon size={19} color={iconColor ?? theme.accent} strokeWidth={1.8} aria-hidden />
      </View> : null}
      <View style={[styles.copy, stacked && styles.stackedCopy]}>
        <Text style={[styles.rowTitle, { color: theme.text }]}>{title}</Text>
        {description ? <Text style={[styles.description, { color: theme.textSecondary }]}>{description}</Text> : null}
      </View>
      {React.Children.map(children, child => {
        if (child === '') return null;
        return typeof child === 'string' || typeof child === 'number'
          ? <Text style={[styles.rowValue, { color: theme.textSecondary }]}>{child}</Text>
          : child;
      })}
      {onPress ? <ChevronRight size={17} color={theme.textSecondary} /> : null}
    </Row>
  );
}

const styles = StyleSheet.create({
  heading: { gap: spacing.sm, marginBottom: spacing.lg },
  titleRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  title: { ...typography.display, fontSize: 34, lineHeight: 42, flexShrink: 1 },
  headingDescription: { ...typography.body },
  back: { alignSelf: 'flex-start', minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  backLabel: { ...typography.body, fontWeight: '600' },
  group: { minWidth: 0, gap: spacing.sm },
  groupTitle: { ...typography.h2, paddingLeft: spacing.xs },
  card: { borderWidth: 1, borderRadius: borderRadius.xl },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 64, paddingVertical: 12, paddingHorizontal: spacing.md },
  stackedRow: { flexDirection: 'column', alignItems: 'stretch', gap: spacing.sm },
  stackedCopy: { flexGrow: 0, flexBasis: 'auto' },
  iconTile: { width: 36, height: 36, borderRadius: borderRadius.md, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, minWidth: 0, gap: spacing.xs },
  rowValue: { ...typography.bodySmall, flexShrink: 1 },
  rowTitle: { ...typography.body, fontWeight: '600' },
  description: { ...typography.bodySmall },
});
