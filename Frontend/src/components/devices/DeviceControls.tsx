import { useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import { Cpu, Eye, EyeOff } from 'lucide-react-native';
import { PressableScale } from '../PressableScale';
import type { DeviceTheme, ThemedStyles } from '../ManagedDevicesPanel';

export function SetupField({ label, hint, value, onChange, maxLength, secret, disabled, styles, theme }: {
  label: string; hint?: string; value: string; onChange: (value: string) => void; maxLength: number;
  secret?: boolean; disabled?: boolean; styles: ThemedStyles; theme: DeviceTheme;
}) {
  const [visible, setVisible] = useState(false);
  const VisibilityIcon = visible ? EyeOff : Eye;
  return <View style={styles.field}>
    <Text style={styles.fieldLabel}>{label}</Text>
    <View style={styles.inputRow}>
      <TextInput accessibilityLabel={label} value={value} onChangeText={onChange} maxLength={maxLength}
        autoCapitalize="none" autoCorrect={false} autoComplete="off" secureTextEntry={secret && !visible}
        style={styles.input} editable={!disabled} />
      {secret && <PressableScale accessibilityRole="button" accessibilityLabel={`${visible ? 'Hide' : 'Show'} ${label}`}
        onPress={() => setVisible(current => !current)} disabled={disabled} style={styles.iconButton}>
        <VisibilityIcon size={19} color={theme.textSecondary} />
      </PressableScale>}
    </View>
    {hint && <Text style={styles.secondary}>{hint}</Text>}
  </View>;
}

export function Button({ label, onPress, styles, theme, disabled, primary, danger, stretch, centered, grouped, style, icon: Icon }: {
  label: string; onPress: () => void; styles: ThemedStyles; theme: DeviceTheme;
  disabled?: boolean; primary?: boolean; danger?: boolean; stretch?: boolean; centered?: boolean; grouped?: boolean; icon?: typeof Cpu;
  style?: StyleProp<ViewStyle>;
}) {
  return <PressableScale accessibilityRole="button" accessibilityState={{ disabled }} style={[
    styles.action, grouped && styles.groupedAction, stretch && styles.fullAction, centered && styles.centeredAction,
    primary && styles.primaryAction, disabled && styles.disabled, style,
  ]} onPress={onPress} disabled={disabled}>
    {Icon && <Icon size={16} color={primary ? theme.adapt('#151515', '#FFFFFF') : theme.primary} aria-hidden />}
    <Text style={[styles.actionText, primary && styles.primaryActionText, danger && { color: theme.danger }]}>{label}</Text>
  </PressableScale>;
}
