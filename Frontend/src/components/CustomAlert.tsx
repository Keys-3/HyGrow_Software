import { useId } from 'react';
import { View, Text, StyleSheet, Modal, Pressable, Platform, KeyboardAvoidingView, ScrollView } from 'react-native';
import { useThemeColors, spacing, borderRadius, buttonLabelAlignment, typography } from '../theme/theme';

export interface AlertButton {
  text: string;
  style?: 'default' | 'cancel' | 'destructive';
  onPress?: () => void;
  disabled?: boolean;
}

interface CustomAlertProps {
  visible: boolean;
  embedded?: boolean;
  title: string;
  message: string;
  buttons?: AlertButton[];
  onDismiss?: () => void;
}

export default function CustomAlert({ visible, title, message, buttons = [], onDismiss, embedded = false }: CustomAlertProps) {
  const themeColors = useThemeColors();
  const styles = createStyles(themeColors);
  const titleId = useId();
  const messageId = useId();

  // If no buttons are provided, default to a single OK button
  const activeButtons = buttons && buttons.length > 0 ? buttons : [
    {
      text: 'OK',
      onPress: onDismiss,
    }
  ];
  const pairedActions = activeButtons.length === 2;

  const content = (
      <KeyboardAvoidingView enabled={!embedded}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.overlay}
      >
        <View style={styles.alertBox} role="alertdialog" aria-labelledby={titleId}
          aria-describedby={messageId} accessibilityViewIsModal>
          <Text nativeID={titleId} accessibilityRole="header" style={styles.title}>{title}</Text>
          <ScrollView style={{ maxHeight: 280, width: '100%' }} contentContainerStyle={{ flexGrow: 1 }}>
            <Text nativeID={messageId} style={styles.message}>{message}</Text>
          </ScrollView>

          <View style={[styles.buttonContainer, pairedActions && styles.pairedActions]}>
            {activeButtons.map((btn, index) => {
              const isCancel = btn.style === 'cancel';
              const isDestructive = btn.style === 'destructive';

              return (
                <Pressable
                  key={index}
                  accessibilityRole="button"
                  disabled={btn.disabled}
                  style={({ pressed }) => [
                    styles.button,
                    isCancel ? styles.buttonCancel : styles.buttonDefault,
                    isDestructive && styles.buttonDestructive,
                    btn.disabled && styles.buttonPressed,
                    pressed && styles.buttonPressed,
                    pairedActions && styles.buttonHalf,
                    activeButtons.length === 1 && styles.buttonSingle,
                  ]}
                  onPress={() => {
                    if (btn.onPress) btn.onPress();
                    if (onDismiss && !btn.onPress) onDismiss();
                  }}
                >
                  <Text style={[
                    styles.buttonText,
                    isCancel ? styles.buttonTextCancel : styles.buttonTextDefault,
                    isDestructive && styles.buttonTextDestructive
                  ]}>
                    {btn.text}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </KeyboardAvoidingView>
  );
  if (!visible) return null;
  return embedded ? content : <Modal visible transparent animationType="fade" onRequestClose={onDismiss}>{content}</Modal>;
}

const createStyles = (colors: any) => StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: colors.overlay || 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 12,
  },
  alertBox: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    padding: 20,
    width: '100%',
    maxWidth: 400,
    maxHeight: '100%',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 5,
  },
  title: {
    ...typography.h2,
    color: colors.text,
    marginBottom: spacing.sm,
    textAlign: 'center',

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
  message: {
    ...typography.body,
    color: colors.textSecondary,
    textAlign: 'center',
    marginBottom: spacing.xl,

      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%'
    },
  buttonContainer: {
    alignItems: 'stretch',
    gap: 8,
    width: '100%',
  },
  pairedActions: {
    flexDirection: 'row',
  },
  button: {
    paddingVertical: spacing.md,
    paddingHorizontal: 12,
    borderRadius: borderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 0,
    minHeight: 44,
    },
  buttonHalf: {
    flex: 1,
  },
  buttonSingle: {
    width: '100%',
    maxWidth: 240,
    alignSelf: 'center',
    },
  buttonDefault: {
    backgroundColor: colors.action,
  },
  buttonCancel: {
    backgroundColor: colors.surfaceLight,
    borderWidth: 1,
    borderColor: colors.border,
  },
  buttonDestructive: {
    backgroundColor: colors.danger,
  },
  buttonPressed: {
    opacity: 0.8,
  },
  buttonText: {
    ...typography.body,
    ...buttonLabelAlignment,
    fontWeight: '700',
    flexShrink: 1,

      minWidth: 0,
      maxWidth: '100%'
    },
  buttonTextDefault: {
    color: colors.actionText,
  },
  buttonTextCancel: {
    color: colors.text,
  },
  buttonTextDestructive: {
    color: colors.background,
  },
});
