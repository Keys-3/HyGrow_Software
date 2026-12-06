import React, { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Cloud, Cpu, Droplets, FlaskConical, SlidersHorizontal, Sun, Thermometer, Waves, X, Zap } from 'lucide-react-native';
import { SettingsCard, SettingsGroup, SettingsRow } from './SettingsLayout';
import useAppStore from '../store/useAppStore';
import { refreshOwnedDevices, useDeviceDirectory } from '../store/deviceDirectory';
import { spacing, typography, useThemeColors } from '../theme/theme';
import { SENSOR_CHANNELS, normalizeSensorPreferences } from '../utils/sensorPreferences';

const sensorGroups = [
  { title: 'Air and light', channels: { temperature: Thermometer, humidity: Droplets, vpd: Cloud, lightIntensity: Sun } },
  { title: 'Water and nutrients', channels: { waterLevel: Waves, waterTemp: Thermometer, ph: FlaskConical, tds: Zap } },
];

export default function SensorCustomization() {
  const theme = useThemeColors();
  const router = useRouter();
  const uid = useAppStore(state => state.user?.id);
  const directory = useDeviceDirectory();
  const devices = directory.uid === uid ? directory.devices : [];
  const [pickerOpen, setPickerOpen] = useState(false);
  const close = () => setPickerOpen(false);
  const saved = useAppStore(state => state.farmerFeatures.sensors);
  const toggleChannel = useAppStore(state => state.toggleFarmerSubFeature);
  const sensors = normalizeSensorPreferences(saved);
  return (
    <View style={styles.groups} testID="settings-sensor-groups">
      <SettingsCard>
        <SettingsRow first title="Adjust thresholds" icon={SlidersHorizontal} onPress={() => {
          setPickerOpen(true);
          if (!directory.confirmed || directory.error) void refreshOwnedDevices();
        }} />
      </SettingsCard>
      {sensorGroups.map(({ title, channels }) => (
        <SettingsGroup key={title} title={title}>
          {Object.entries(channels).map(([channel, icon], index) => (
            <SettingsRow first={index === 0} key={channel} title={SENSOR_CHANNELS[channel]} icon={icon}
              iconColor={theme.isDarkMode ? theme.sensor[channel] : undefined}>
              <Switch accessibilityLabel={SENSOR_CHANNELS[channel]} value={sensors[channel]}
                onValueChange={() => toggleChannel('sensors', channel)}
                trackColor={{ false: theme.borderStrong, true: theme.primary + '60' }}
                thumbColor={sensors[channel] ? theme.accent : theme.textMuted} />
            </SettingsRow>
          ))}
        </SettingsGroup>
      ))}
      <Modal visible={pickerOpen} transparent animationType="fade" onRequestClose={close}>
        <View style={styles.overlay}>
          <Pressable accessible={false} onPress={close} style={StyleSheet.absoluteFill} />
          <SettingsCard style={styles.picker}>
            <View accessibilityViewIsModal role="dialog" aria-label="Choose a device">
              <View style={styles.pickerHeader}>
                <Text accessibilityRole="header" style={[typography.h3, { color: theme.text }]}>Choose a device</Text>
                <Pressable accessibilityRole="button" accessibilityLabel="Close device picker" onPress={close} style={styles.close}>
                  <X size={20} color={theme.text} />
                </Pressable>
              </View>
              <ScrollView style={styles.deviceList} keyboardShouldPersistTaps="handled">
                {devices.map((device, index) => <SettingsRow key={device.deviceId} first={!index} icon={Cpu} title={device.name}
                  description={device.activeCrop ?? 'No crop assigned'} onPress={() => {
                    close();
                    router.push({ pathname: '/device-thresholds', params: { deviceId: device.deviceId, returnTo: 'settings' } });
                  }} />)}
                {!devices.length && directory.loading ? <ActivityIndicator style={styles.pickerHeader} color={theme.accent} />
                  : !devices.length && <SettingsRow first title={directory.error ? 'Retry device list' : 'Add device'} icon={Cpu}
                    onPress={directory.error ? () => void refreshOwnedDevices() : () => {
                      close();
                      router.push('/manage-devices');
                    }} />}
              </ScrollView>
            </View>
          </SettingsCard>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  groups: { gap: spacing.lg },
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.md, backgroundColor: 'rgba(0,0,0,0.48)' },
  picker: { width: '100%', maxWidth: 440, overflow: 'hidden' },
  pickerHeader: { minHeight: 60, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: spacing.md },
  close: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
  deviceList: { maxHeight: 320 },
});
