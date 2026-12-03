import React from 'react';
import { StyleSheet, Switch, View } from 'react-native';
import { Cloud, Droplets, FlaskConical, Sun, Thermometer, ThermometerSnow, Waves, Zap } from 'lucide-react-native';
import { SettingsGroup, SettingsRow } from './SettingsLayout';
import useAppStore from '../store/useAppStore';
import { spacing, useThemeColors } from '../theme/theme';
import { SENSOR_CHANNELS, normalizeSensorPreferences } from '../utils/sensorPreferences';

const sensorGroups = [
  { title: 'Air and light', channels: { temperature: Thermometer, humidity: Droplets, vpd: Cloud, lightIntensity: Sun } },
  { title: 'Water and nutrients', channels: { waterLevel: Waves, waterTemp: ThermometerSnow, ph: FlaskConical, tds: Zap } },
];

export default function SensorCustomization() {
  const theme = useThemeColors();
  const saved = useAppStore(state => state.farmerFeatures.sensors);
  const toggleChannel = useAppStore(state => state.toggleFarmerSubFeature);
  const sensors = normalizeSensorPreferences(saved);
  return (
    <View style={styles.groups} testID="settings-sensor-groups">
      {sensorGroups.map(({ title, channels }) => (
        <SettingsGroup key={title} title={title}>
          {Object.entries(channels).map(([channel, icon], index) => (
            <SettingsRow first={index === 0} key={channel} title={SENSOR_CHANNELS[channel]} icon={icon}>
              <Switch accessibilityLabel={SENSOR_CHANNELS[channel]} value={sensors[channel]}
                onValueChange={() => toggleChannel('sensors', channel)}
                trackColor={{ false: theme.borderStrong, true: theme.primary + '60' }}
                thumbColor={sensors[channel] ? theme.primary : theme.textMuted} />
            </SettingsRow>
          ))}
        </SettingsGroup>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  groups: { gap: spacing.lg },
});
