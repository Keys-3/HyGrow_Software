import { useEffect, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowRight, Cpu, X } from 'lucide-react-native';
import { fetchDeviceFirmware } from '../services/ownedDevices';
import { useDeviceDirectory } from '../store/deviceDirectory';
import { borderRadius, shadows, useThemeColors } from '../theme/theme';

type Props = { deviceId: string; deviceName: string; reportedVersion?: string; hidden?: boolean };

export function FirmwareUpdateBanner(props: Props) {
  const { uid, devices, activeDeviceId } = useDeviceDirectory();
  const device = devices.find(item => item.deviceId === props.deviceId);
  if (!uid || !device || activeDeviceId !== props.deviceId) return null;
  const scope = 'hygrow-dismissed-firmware:' + JSON.stringify([uid, props.deviceId, device.ownershipEpoch]);
  return <FirmwareNotice key={scope} {...props} scope={scope} />;
}

function FirmwareNotice({ deviceId, deviceName, reportedVersion, scope, hidden }: Props & { scope: string }) {
  const router = useRouter();
  const theme = useThemeColors('dashboard');
  const { width, fontScale } = useWindowDimensions();
  const { bottom } = useSafeAreaInsets();
  const compact = width < 768 || fontScale > 1.2;
  const [version, setVersion] = useState<string | null>(null);
  const dismissedHere = useRef<string | null>(null);

  useEffect(() => {
    let request: AbortController | undefined;
    async function check() {
      request?.abort();
      const controller = new AbortController();
      request = controller;
      try {
        const [status, dismissed] = await Promise.all([
          fetchDeviceFirmware(deviceId, controller.signal),
          AsyncStorage.getItem(scope).catch(() => null),
        ]);
        if (controller.signal.aborted) return;
        const { availableVersion, currentVersion, canUpdate, ready, job } = status;
        const installing = job?.state === 'queued' || job?.state === 'downloading';
        setVersion(canUpdate && ready && !installing && currentVersion && availableVersion &&
          availableVersion !== currentVersion && availableVersion !== reportedVersion &&
          availableVersion !== dismissed && availableVersion !== dismissedHere.current
          ? availableVersion : null);
      } catch {
        if (!controller.signal.aborted) setVersion(null);
      }
    }
    void check();
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void check();
    }, 10 * 60_000);
    const resume = AppState.addEventListener('change', state => {
      if (state === 'active') void check();
    });
    return () => { request?.abort(); clearInterval(timer); resume.remove(); };
  }, [deviceId, scope, reportedVersion]);

  if (hidden || !version || reportedVersion === version) return null;
  return (
    <View pointerEvents="box-none" testID="firmware-update-notice" style={[styles.position,
      { bottom: bottom + 16, alignItems: width < 768 ? 'center' : 'flex-end' }]}>
      <View style={[styles.banner, { backgroundColor: theme.isDarkMode ? theme.surfaceLight : theme.surface, borderColor: theme.borderStrong }]}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Review firmware ${version} for ${deviceName}`}
          style={({ pressed }) => [styles.review, pressed && styles.pressed]} onPress={() => router.push({
            pathname: '/manage-devices/[deviceId]', params: { deviceId, view: 'firmware', returnTo: 'dashboard' },
          })}>
          <Cpu size={22} color={theme.accent} />
          <View style={styles.copy}>
            <Text accessibilityLiveRegion="polite" style={[styles.title, { color: theme.text }]}>
              Firmware {version} available{compact ? '' : ` for ${deviceName}`}
            </Text>
            <View style={styles.action}>
              <Text style={[styles.label, { color: theme.accent }]}>Review update</Text>
              <ArrowRight size={16} color={theme.accent} />
            </View>
          </View>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={`Dismiss firmware ${version} notification`}
          style={({ pressed }) => [styles.close, pressed && styles.pressed]} onPress={() => {
            dismissedHere.current = version;
            setVersion(null);
            void AsyncStorage.setItem(scope, version).catch(() => {});
          }}>
          <X size={21} color={theme.text} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  position: { position: 'absolute', left: 16, right: 16, zIndex: 10 },
  banner: { ...shadows.cardHover, width: '100%', maxWidth: 420, flexDirection: 'row', alignItems: 'center',
    borderWidth: 1, borderRadius: borderRadius.lg, paddingRight: 6 },
  review: { flex: 1, flexDirection: 'row', alignItems: 'center', paddingLeft: 16, paddingVertical: 14, gap: 12 },
  copy: { flex: 1, alignItems: 'flex-start', gap: 4 },
  pressed: { opacity: 0.65 },
  title: { flexShrink: 1, fontWeight: '600', fontSize: 15, lineHeight: 21 },
  action: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  label: { fontSize: 14, fontWeight: '700', lineHeight: 20, flexShrink: 1 },
  close: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
});
