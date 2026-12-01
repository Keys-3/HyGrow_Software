import React, { useCallback, useRef } from 'react';
import { Platform, StyleSheet, useWindowDimensions } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ManagedDevicesPanel } from '../../src/components/ManagedDevicesPanel';
import { SettingsPage } from '../../src/components/SettingsLayout';
import { useOpenDeviceScreen } from '../../src/components/transitions/ScreenTransitionProvider';
import { spacing } from '../../src/theme/theme';

export default function ManageDevicesScreen() {
  const router = useRouter();
  const { calibrationDeviceId } = useLocalSearchParams();
  const clearCalibrationRequest = useCallback(() => router.setParams({ calibrationDeviceId: '' }), [router]);
  const openDeviceScreen = useOpenDeviceScreen();
  const scrollRef = useRef(null);
  const { width } = useWindowDimensions();
  const desktop = Platform.OS === 'web' && width >= 1024;

  return (
    <SettingsPage title="Manage devices" backLabel="Back" onBack={() => router.canGoBack() ? router.back() : router.replace('/settings')}
      scrollRef={scrollRef} testID="manage-devices-page" contentContainerStyle={[styles.content, desktop && styles.desktopContent]}>
      <ManagedDevicesPanel onStartSetup={() => scrollRef.current?.scrollTo({ y: 0, animated: true })}
        calibrationDeviceId={typeof calibrationDeviceId === 'string' ? calibrationDeviceId : undefined}
        onCalibrationShown={clearCalibrationRequest}
        onOpenCrop={deviceId => openDeviceScreen('/plant-log', deviceId)}
        onOpenThresholds={deviceId => openDeviceScreen('/device-thresholds', deviceId)} />
    </SettingsPage>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: spacing.sm },
  desktopContent: { maxWidth: 1200, paddingTop: spacing.lg },
});
