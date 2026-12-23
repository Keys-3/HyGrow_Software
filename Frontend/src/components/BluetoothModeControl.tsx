import { useState } from 'react';
import { ActivityIndicator, Keyboard, StyleSheet, Text, TextInput, View } from 'react-native';
import { Bluetooth, ChevronRight, Cpu, Eye, EyeOff } from 'lucide-react-native';
import { PressableScale } from './PressableScale';
import { connectBluetooth, startBluetoothScan, type useBluetoothMode } from '../store/bluetoothMode';
import { borderRadius, spacing, typography, useThemeColors } from '../theme/theme';

type BluetoothState = ReturnType<typeof useBluetoothMode.getState>;

export function BluetoothModeControl({ state, name, onCancel }: {
  state: BluetoothState | null; name: string; onCancel: () => void;
}) {
  const theme = useThemeColors();
  const [selected, setSelected] = useState<string | null>(null);
  const [access, setAccess] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const phase = state?.phase ?? 'idle';
  const devices = state?.devices ?? [];
  const connecting = phase === 'connecting';
  const searching = phase === 'scanning';
  const choosing = searching || phase === 'selecting';
  const device = choosing && devices.find(item => item.id === selected);
  const VisibilityIcon = showPassword ? EyeOff : Eye;
  const primaryText = [styles.buttonText, { color: theme.actionText }];

  function select(id: string | null) {
    setSelected(id);
    setAccess('');
    setShowPassword(false);
  }

  function submit() {
    if (!device || !access) return;
    Keyboard.dismiss();
    const password = access;
    select(null);
    void connectBluetooth(device.id, password);
  }

  return <View testID="bluetooth-mode-setup" style={styles.section}>
    <View style={styles.heading}>
      <Bluetooth size={21} color={theme.info} aria-hidden />
      <Text style={[styles.title, { color: theme.text }]} role="heading" aria-level={2}>Pairing mode for {name}</Text>
    </View>
    {state?.error ? <Text accessibilityRole="alert" style={[styles.copy, { color: theme.danger }]}>{state.error}</Text> : null}
    {connecting ? <View style={styles.heading} accessibilityLiveRegion="polite">
      <ActivityIndicator color={theme.accent} />
      <Text style={[styles.copy, styles.flex, { color: theme.text }]}>Checking the board and your device access password…</Text>
    </View> : device ? <>
      <Text style={[styles.copy, { color: theme.textSecondary }]}>Selected {device.name}. Use the board’s device access password.</Text>
      <Text style={[styles.buttonText, { color: theme.text }]}>Device access password</Text>
      <View style={[styles.inputRow, { borderColor: theme.borderStrong }]}>
        <TextInput accessibilityLabel="Device access password" value={access} onChangeText={setAccess}
          autoCapitalize="none" autoCorrect={false} autoComplete="off" secureTextEntry={!showPassword}
          maxLength={64} style={[styles.input, { color: theme.text }]} returnKeyType="done" onSubmitEditing={submit} />
        <PressableScale accessibilityRole="button" accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
          onPress={() => setShowPassword(value => !value)} style={styles.eye}>
          <VisibilityIcon size={19} color={theme.textSecondary} />
        </PressableScale>
      </View>
      <PressableScale accessibilityRole="button" accessibilityState={{ disabled: !access }} disabled={!access}
        style={[styles.button, { backgroundColor: theme.action }, !access && styles.disabled]} onPress={submit}>
        <Text style={primaryText}>Connect via Bluetooth</Text>
      </PressableScale>
      <PressableScale accessibilityRole="button" style={styles.button} onPress={() => select(null)}>
        <Text style={[styles.buttonText, { color: theme.accent }]}>Choose another board</Text>
      </PressableScale>
    </> : <>
      <Text style={[styles.copy, { color: theme.text }]}>
        Blinking green means pairing is on. Otherwise hold BOOT for 3 seconds and release when the light turns steady blue.
      </Text>
      <Text style={[styles.copy, { color: theme.textSecondary }]}>
        On the same Wi-Fi, open Device settings and turn on Pairing mode.
      </Text>
      {searching && <View style={styles.heading} accessibilityLiveRegion="polite">
        <ActivityIndicator size="small" color={theme.accent} />
        <Text style={[styles.copy, styles.flex, { color: theme.text }]}>Searching for nearby boards…</Text>
      </View>}
      {choosing && devices.map(item =>
        <PressableScale key={item.id} accessibilityRole="button" accessibilityLabel={'Select ' + item.name}
          onPress={() => select(item.id)} style={[styles.board, { borderColor: theme.borderStrong }]}>
          <Cpu size={18} color={theme.info} aria-hidden />
          <Text style={[styles.buttonText, styles.flex, { color: theme.text }]}>{item.name}</Text>
          <ChevronRight size={16} color={theme.accent} aria-hidden />
        </PressableScale>)}
      {!searching && <PressableScale accessibilityRole="button" style={[styles.button, { backgroundColor: theme.action }]}
        onPress={() => { select(null); void startBluetoothScan(); }}>
        <Text style={primaryText}>{choosing || phase === 'error' ? 'Scan again' : 'Find device'}</Text>
      </PressableScale>}
    </>}
    <PressableScale accessibilityRole="button" onPress={onCancel} style={[styles.button, { borderColor: theme.border, borderWidth: 1 }]}>
      <Text style={[styles.buttonText, { color: theme.text }]}>Cancel</Text>
    </PressableScale>
  </View>;
}

const styles = StyleSheet.create({
  section: { gap: 12 },
  flex: { flex: 1, minWidth: 0 },
  heading: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
  title: { ...typography.h3, flexShrink: 1, minWidth: 0 },
  copy: { ...typography.bodySmall, lineHeight: 20 },
  inputRow: { minHeight: 48, borderRadius: borderRadius.md, borderWidth: 1, flexDirection: 'row', alignItems: 'center' },
  input: { ...typography.body, minWidth: 0, flex: 1, minHeight: 46, paddingHorizontal: 12 },
  eye: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  board: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 50, borderRadius: borderRadius.md,
    paddingHorizontal: 12, paddingVertical: spacing.sm, borderWidth: 1 },
  button: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, paddingVertical: spacing.sm, borderRadius: borderRadius.md },
  buttonText: { ...typography.bodySmall, fontWeight: '700' },
  disabled: { opacity: 0.6 },
});
