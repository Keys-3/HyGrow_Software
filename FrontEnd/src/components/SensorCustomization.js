import React from 'react';
import { Switch } from 'react-native';
import { SettingsCard, SettingsRow } from './SettingsLayout';
import useAppStore from '../store/useAppStore';
import { useThemeColors } from '../theme/theme';
import { SENSOR_CHANNELS, normalizeSensorPreferences } from '../utils/sensorPreferences';

export default function SensorCustomization() {
  const theme = useThemeColors();
  const saved = useAppStore(state => state.farmerFeatures.sensors);
  const toggleChannel = useAppStore(state => state.toggleFarmerSubFeature);
  const sensors = normalizeSensorPreferences(saved);
  const sensorSwitch = (label, checked, onChange) => (
    <Switch accessibilityLabel={label} value={checked} onValueChange={onChange}
      trackColor={{ false: theme.surfaceLight, true: theme.primary + '60' }}
      thumbColor={checked ? theme.primary : theme.textMuted} />
  );

  return (
    <SettingsCard>
      {Object.entries(SENSOR_CHANNELS).map(([channel, label], index) => (
        <SettingsRow first={index === 0} key={channel} title={label}>
          {sensorSwitch(label, sensors[channel], () => toggleChannel('sensors', channel))}
        </SettingsRow>
      ))}
    </SettingsCard>
  );
}
