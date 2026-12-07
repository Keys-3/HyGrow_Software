import { Cloud, CloudOff, HardDrive, History, LoaderCircle } from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet } from 'react-native';
import IotConnectionModal from './IotConnectionModal';
import { PressableScale } from './PressableScale';
import { borderRadius, useThemeColors } from '../theme/theme';
import { telemetrySourceName } from '../utils/telemetry';
import type { ConnectionMode } from '../store/slices/sensorSlice';

const states = {
  cloud: { label: 'Cloud connected', Icon: Cloud },
  local: { label: 'Direct connected', Icon: HardDrive },
  saved: { label: 'Saved readings', Icon: History },
  loading: { label: 'Connecting', Icon: LoaderCircle },
  offline: { label: 'No data', Icon: CloudOff },
};

export function TelemetrySourceIcon({ source, localError, offline, switchingTo, firmwareVersion, onConnected }: {
  source: keyof typeof states;
  localError?: string | null;
  offline?: boolean;
  switchingTo?: ConnectionMode | null;
  firmwareVersion?: string;
  onConnected: () => void;
}) {
  const theme = useThemeColors();
  const { label, Icon } = switchingTo ? { label: switchingTo === 'auto' ? 'Connecting' : 'Connecting to ' + telemetrySourceName(switchingTo), Icon: LoaderCircle }
    : offline ? { label: 'Device offline', Icon: CloudOff } : states[source];
  const live = source === 'cloud' || source === 'local';
  const [open, setOpen] = useState(false);
  return (
    <>
      <PressableScale accessibilityRole="button" accessibilityLabel={'Reading source: ' + label}
        accessibilityHint="Open connection mode options" accessibilityState={{ expanded: open, busy: Boolean(switchingTo || source === 'loading') }}
        onPress={() => setOpen(true)} testID="dashboard-reading-source"
        style={[styles.badge, { borderColor: theme.border, backgroundColor: theme.surface }]}>
        {switchingTo || source === 'loading' ? <ActivityIndicator size="small" color={theme.accent} />
          : <Icon size={18} color={offline ? theme.danger : live ? theme.primary : theme.textSecondary} />}
      </PressableScale>
      {open && <IotConnectionModal activeSource={source === 'cloud' || source === 'local' ? source : null}
        switchingTo={switchingTo} connecting={source === 'loading'}
        localError={localError} firmwareVersion={firmwareVersion} onConnected={onConnected} onClose={() => setOpen(false)} />}
    </>
  );
}

const styles = StyleSheet.create({
  badge: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderRadius: borderRadius.md },
});
