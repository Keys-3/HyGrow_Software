import { X } from 'lucide-react-native';
import { useRef } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PressableScale } from './PressableScale';
import { borderRadius, spacing, typography, useThemeColors } from '../theme/theme';

/** @param {{title: string, testID?: string, onClose: () => void, children: import('react').ReactNode, keyboardAware?: boolean}} props */
export default function SurfaceDialog({ title, testID, onClose, children, keyboardAware = false }) {
  const theme = useThemeColors();
  const insets = useSafeAreaInsets();
  const closeRef = useRef(null);
  return <Modal visible transparent animationType="none" statusBarTranslucent navigationBarTranslucent accessibilityLabel={title}
    onRequestClose={onClose} onShow={() => closeRef.current?.focus?.()}>
    <KeyboardAvoidingView behavior={keyboardAware && Platform.OS === 'ios' ? 'padding' : undefined} style={[styles.overlay, {
      backgroundColor: theme.overlay,
      paddingTop: Math.max(spacing.md, insets.top),
      paddingBottom: Math.max(spacing.md, insets.bottom),
      paddingLeft: Math.max(spacing.md, insets.left),
      paddingRight: Math.max(spacing.md, insets.right),
    }]}>
      <Pressable style={StyleSheet.absoluteFill} accessible={false} tabIndex={-1} onPress={onClose} />
      <View testID={testID} style={[styles.dialog, { backgroundColor: theme.surface, borderColor: theme.border }]}
        accessibilityViewIsModal onAccessibilityEscape={onClose}>
        <View style={[styles.header, { borderColor: theme.border }]}>
          <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>{title}</Text>
          <PressableScale ref={closeRef} accessibilityRole="button" accessibilityLabel="Close dialog"
            onPress={onClose} style={styles.close}>
            <X size={22} color={theme.text} />
          </PressableScale>
        </View>
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  </Modal>;
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  dialog: { width: '100%', maxWidth: 480, maxHeight: '90%', minHeight: 0, borderWidth: 1, borderRadius: borderRadius.xl },
  header: { paddingLeft: spacing.md, paddingRight: spacing.sm, paddingVertical: spacing.xs, gap: spacing.sm,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1 },
  title: { ...typography.h3, flexShrink: 1 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  scroll: { flexShrink: 1, minHeight: 0 },
  content: { padding: spacing.md, gap: spacing.sm },
});
