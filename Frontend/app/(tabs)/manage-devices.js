import React, { useRef } from 'react';
import { Platform } from 'react-native';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { ManagedDevicesPanel } from '../../src/components/ManagedDevicesPanel';
import { PageScrollView } from '../../src/components/layout/PageScrollView';

export default function ManageDevicesScreen() {
  const router = useRouter();
  const { calibrationDeviceId } = useLocalSearchParams();
  const scrollRef = useRef(null);

  if (typeof calibrationDeviceId === 'string' && calibrationDeviceId) {
    return <Redirect href={{ pathname: '/manage-devices/[deviceId]', params: { deviceId: calibrationDeviceId, view: 'calibration' } }} />;
  }

  return (
    <PageScrollView ref={scrollRef} testID="manage-devices-page" automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}>
      <ManagedDevicesPanel onBack={() => router.canGoBack() ? router.back() : router.replace('/settings')}
        onStartSetup={() => scrollRef.current?.scrollTo({ y: 0, animated: true })}
        onOpenDevice={deviceId => router.push({ pathname: '/manage-devices/[deviceId]', params: { deviceId, returnTo: 'devices' } })} />
    </PageScrollView>
  );
}
