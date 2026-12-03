import React, { useRef } from 'react';
import { Platform } from 'react-native';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { ManagedDevicesPanel } from '../../../src/components/ManagedDevicesPanel';
import { PageScrollView } from '../../../src/components/layout/PageScrollView';
import { useOpenDeviceScreen } from '../../../src/components/transitions/ScreenTransitionProvider';

export default function ManageDeviceScreen() {
  const router = useRouter();
  const { deviceId, view, returnTo } = useLocalSearchParams();
  const openDeviceScreen = useOpenDeviceScreen();
  const scrollRef = useRef(null);
  if (typeof deviceId !== 'string' || !deviceId) return <Redirect href="/manage-devices" />;
  const back = () => {
    if ((returnTo === 'devices' || returnTo === 'dashboard') && router.canGoBack()) router.back();
    else router.navigate('/manage-devices');
  };

  return <PageScrollView ref={scrollRef} testID="manage-device-page" automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}>
    <ManagedDevicesPanel key={`${deviceId}:${view ?? ''}`} deviceId={deviceId} initialView={view === 'calibration' ? 'calibration' : 'actions'}
      onBack={back} onRemoved={() => router.replace('/manage-devices')}
      onStartSetup={() => scrollRef.current?.scrollTo({ y: 0, animated: true })}
      onOpenCrop={id => openDeviceScreen('/plant-log', id)}
      onAssignCrop={device => router.push({ pathname: '/plant-start', params: { deviceId: device.deviceId, returnTo: 'device',
        ...(device.activeCycleId && { replaceCycleId: device.activeCycleId }) } })}
      onOpenThresholds={id => openDeviceScreen('/device-thresholds', id)} />
  </PageScrollView>;
}
