import { Cloud, CloudOff, History, LoaderCircle, Wifi } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet } from 'react-native';
import IotConnectionModal from './IotConnectionModal';
import { PressableScale } from './PressableScale';
import { borderRadius, useThemeColors } from '../theme/theme';

const states = {
  cloud: { label: 'Cloud', Icon: Cloud },
  local: { label: 'Direct', Icon: Wifi },
  saved: { label: 'Saved readings', Icon: History },
  loading: { label: 'Connecting', Icon: LoaderCircle },
  offline: { label: 'No data', Icon: CloudOff },
};

export function TelemetrySourceIcon({ source }: { source: keyof typeof states }) {
  const theme = useThemeColors();
  const { label, Icon } = states[source];
  const live = source === 'cloud' || source === 'local';
  const [open, setOpen] = useState(false);
  return (
    <>
      <PressableScale accessibilityRole="button" accessibilityLabel={'Reading source: ' + label}
        accessibilityHint="Open connection mode options" accessibilityState={{ expanded: open }}
        onPress={() => setOpen(true)} testID="dashboard-reading-source"
        style={[styles.badge, { borderColor: theme.border, backgroundColor: theme.surface }]}>
        <Icon size={18} color={live ? theme.primary : theme.textSecondary} />
      </PressableScale>
      {open && <IotConnectionModal visible activeSource={source === 'cloud' || source === 'local' ? source : null}
        modesOnly onClose={() => setOpen(false)} />}
    </>
  );
}

const styles = StyleSheet.create({
  badge: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderRadius: borderRadius.md },
});
