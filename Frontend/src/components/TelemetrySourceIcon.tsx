import { Bluetooth, Cloud, CloudOff, Wifi } from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text } from 'react-native';
import IotConnectionModal from './IotConnectionModal';
import { PressableScale } from './PressableScale';
import { useAccountWorkspace } from './AccountWorkspace';
import { borderRadius, useThemeColors } from '../theme/theme';
import { useBluetoothMode } from '../store/bluetoothMode';
import type { ConnectionMode } from '../store/slices/sensorSlice';

const sources = {
  cloud: { label: 'Cloud', Icon: Cloud },
  local: { label: 'Direct', Icon: Wifi },
  bluetooth: { label: 'Bluetooth', Icon: Bluetooth },
  offline: { label: 'No connection', Icon: CloudOff },
};

export function TelemetrySourceIcon({ source, localError, offline, switchingTo, firmwareVersion, onConnected, allowBluetooth = true }: {
  source: keyof typeof sources | 'saved' | 'loading';
  localError?: string | null;
  offline?: boolean;
  switchingTo?: ConnectionMode | null;
  firmwareVersion?: string;
  onConnected: () => void;
  allowBluetooth?: boolean;
}) {
  const theme = useThemeColors();
  const [open, setOpen] = useState(false);
  const workspace = useAccountWorkspace();
  const bluetoothAllowed = allowBluetooth && !workspace;
  const bluetooth = useBluetoothMode(state => open && bluetoothAllowed ? state : null);
  const connecting = !!switchingTo || (source === 'loading' && !offline);
  const active = !connecting && !offline && (source === 'cloud' || source === 'local' || (source === 'bluetooth' && bluetoothAllowed))
    ? source : null;
  const { label, Icon } = sources[active ?? 'offline'];
  const color = active ? theme.accent : theme.textSecondary;
  const text = connecting ? 'Connecting…' : label;
  return (
    <>
      <PressableScale accessibilityRole="button" accessibilityLabel={'Reading source: ' + text}
        accessibilityHint="Open connection mode options" accessibilityState={{ expanded: open, busy: connecting }}
        onPress={() => setOpen(true)} testID="dashboard-reading-source"
        style={[styles.badge, { borderColor: theme.border }]}>
        {connecting ? <ActivityIndicator size="small" color={theme.accent} />
          : <Icon size={17} color={color} aria-hidden />}
        <Text style={[styles.label, { color: theme.text }]}>{text}</Text>
      </PressableScale>
      {open && <IotConnectionModal activeSource={active} allowBluetooth={bluetoothAllowed} bluetooth={bluetooth}
        switchingTo={switchingTo} connecting={connecting} saved={source === 'saved'}
        localError={localError} firmwareVersion={firmwareVersion} onConnected={onConnected} onClose={() => setOpen(false)} />}
    </>
  );
}

const styles = StyleSheet.create({
  badge: { flexDirection: 'row', minHeight: 44, paddingHorizontal: 10, gap: 6, alignItems: 'center',
    justifyContent: 'center', borderWidth: 1, borderRadius: borderRadius.md, flexShrink: 1, minWidth: 0 },
  label: { fontWeight: '600', fontSize: 13, lineHeight: 17, flexShrink: 1 },
});
