import React, { useRef } from 'react';
import { StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { ManagedDevicesPanel } from '../../src/components/ManagedDevicesPanel';
import { SettingsPage } from '../../src/components/SettingsLayout';
import { spacing } from '../../src/theme/theme';

export default function ManageDevicesScreen() {
  const router = useRouter();
  const scrollRef = useRef(null);

  return (
    <SettingsPage title="Manage devices" backLabel="Back" onBack={() => router.canGoBack() ? router.back() : router.replace('/settings')}
      scrollRef={scrollRef} testID="manage-devices-page" contentContainerStyle={styles.content}>
      <ManagedDevicesPanel onStartSetup={() => scrollRef.current?.scrollTo({ y: 0, animated: true })}
        onOpenCrop={deviceId => router.push({ pathname: '/plant-log', params: { deviceId } })}
        onOpenThresholds={deviceId => router.push({ pathname: '/device-thresholds', params: { deviceId } })} />
    </SettingsPage>
  );
}

const styles = StyleSheet.create({ content: { paddingTop: spacing.sm } });
