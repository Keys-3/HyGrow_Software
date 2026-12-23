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
  const hardwareView = view === 'hardware';
  const fromThresholds = hardwareView && returnTo === 'thresholds';
  const firmwareView = view === 'firmware';
  const fromDashboard = firmwareView && returnTo === 'dashboard';
  const back = () => {
    if ((Platform.OS !== 'web' || fromThresholds || returnTo === 'devices' || returnTo === 'dashboard') && router.canGoBack()) router.back();
    else if (fromThresholds) router.replace({ pathname: '/device-thresholds', params: { deviceId } });
    else if (fromDashboard) router.replace('/dashboard');
    else if (hardwareView || firmwareView) router.replace({ pathname: '/manage-devices/[deviceId]', params: { deviceId } });
    else router.replace('/manage-devices');
  };

  return <PageScrollView ref={scrollRef} testID="manage-device-page" automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}>
    <ManagedDevicesPanel key={`${deviceId}:${view ?? ''}`} deviceId={deviceId}
      initialView={firmwareView ? 'firmware' : hardwareView ? 'hardware' : view === 'calibration' ? 'calibration' : 'actions'}
      initialBackLabel={fromDashboard ? 'Dashboard' : fromThresholds ? 'Adjust thresholds' : undefined}
      onBack={back} onRemoved={() => Platform.OS === 'web'
        ? router.replace('/manage-devices')
        : router.dismissTo('/manage-devices')}
      onStartSetup={() => scrollRef.current?.scrollTo({ y: 0, animated: true })}
      onOpenCrop={id => openDeviceScreen('/plant-log', id)}
      onAssignCrop={device => router.push({ pathname: '/plant-start', params: { deviceId: device.deviceId, returnTo: 'device',
        ...(device.activeCycleId && { replaceCycleId: device.activeCycleId }) } })}
      onOpenThresholds={id => openDeviceScreen('/device-thresholds', id)} />
  </PageScrollView>;
}
