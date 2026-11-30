import React from 'react';
import { useRouter } from 'expo-router';
import { ManagedDevicesPanel } from '../../src/components/ManagedDevicesPanel';
import { SettingsPage } from '../../src/components/SettingsLayout';

export default function ManageDevicesScreen() {
  const router = useRouter();

  return (
    <SettingsPage title="Manage devices" onBack={() => router.replace('/settings')} testID="manage-devices-page">
      <ManagedDevicesPanel onOpenCrop={deviceId => router.push({ pathname: '/plant-log', params: { deviceId } })} />
    </SettingsPage>
  );
}
