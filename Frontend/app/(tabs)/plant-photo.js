import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ArrowLeft, Camera, ImagePlus } from 'lucide-react-native';

import { PressableScale } from '../../src/components/PressableScale';
import SafeImage from '../../src/components/SafeImage';
import { usePlantProfiles } from '../../src/hooks/usePlantProfiles';
import { queueCycleObservation } from '../../src/services/deviceCycleDrafts';
import { listDeviceCycles } from '../../src/services/ownedDevices';
import { useDeviceDirectory } from '../../src/store/deviceDirectory';
import useAppStore from '../../src/store/useAppStore';
import { borderRadius, spacing, typography, useThemeColors } from '../../src/theme/theme';
import { getFarmDateString } from '../../src/utils/plantThresholds';

export default function PlantPhotoRoute() {
  const { deviceId, cycleId, plantId } = useLocalSearchParams();
  if (typeof deviceId === 'string' && typeof cycleId === 'string') {
    return <DevicePhotoScreen key={deviceId + ':' + cycleId} deviceId={deviceId} cycleId={cycleId} />;
  }
  if (typeof plantId === 'string') return <LegacyPhotoScreen key={plantId} plantId={plantId} />;
  return <PhotoScreen />;
}

function DevicePhotoScreen({ deviceId, cycleId }) {
  const uid = useAppStore(state => state.user?.id);
  const device = useDeviceDirectory(state => state.uid === uid ? state.devices.find(item => item.deviceId === deviceId) : undefined);
  const loadingDevices = useDeviceDirectory(state => state.loading);
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (!uid) return;
    let active = true;
    const load = async () => {
      let cycles;
      try {
        ({ cycles } = await listDeviceCycles(deviceId));
      } catch (error) {
        if (error?.status === 401 || error?.status === 403 || error?.status === 404) return null;
        const cached = await AsyncStorage.getItem('hygrow-crop-cycles:' + uid);
        cycles = cached ? JSON.parse(cached) : [];
      }
      return cycles.find(item => item.id === cycleId && item.deviceId === deviceId && item.status === 'active');
    };
    void load().then(cycle => { if (active) setResult({ uid, cycle }); })
      .catch(() => { if (active) setResult({ uid, cycle: null }); });
    return () => { active = false; };
  }, [uid, deviceId, cycleId]);

  const cycle = result?.uid === uid ? result?.cycle : null;
  const current = cycle && device?.activeCycleId === cycle.id && device.ownershipEpoch === cycle.ownershipEpoch;
  return <PhotoScreen loading={!!uid && (result?.uid !== uid || (!device && loadingDevices))} crop={current ? cycle.crop : undefined}
    device={device?.name} timeZone={cycle?.timeZone}
    onSave={current ? photo => queueCycleObservation(uid, cycle, { notes: '', stage: '', photo }) : undefined}
    savedMessage="Saved on this device. The photo syncs automatically." />;
}

function LegacyPhotoScreen({ plantId }) {
  const { profiles, sensorSets, loading, addGrowthPhotoToPlant } = usePlantProfiles();
  const plant = profiles.find(item => item.id === plantId);
  const device = sensorSets.find(item => item.id === plant?.sensorSetId);
  return <PhotoScreen crop={plant?.name} device={device?.name} loading={loading && !plant}
    timeZone={plant?.thresholdPolicy?.timeZone}
    onSave={plant ? (photo, day) => addGrowthPhotoToPlant({ plantId, stage: '', imageUrl: photo.uri,
      imageBase64: photo.base64, dateString: day }) : undefined} savedMessage="Photo saved to today's log." />;
}

function PhotoScreen({ crop, device, timeZone, onSave, savedMessage, loading }) {
  const router = useRouter();
  const { deviceId, cycleId, plantId } = useLocalSearchParams();
  const theme = useThemeColors();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const [photo, setPhoto] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  useFocusEffect(useCallback(() => {
    setPhoto(null);
    setSaved(false);
    setError('');
  }, []));
  const today = getFarmDateString(new Date(), timeZone);
  const date = new Date(today + 'T12:00:00Z').toLocaleDateString(undefined, { day: 'numeric', month: 'long' });

  async function choosePhoto(camera = false) {
    setError('');
    try {
      if (camera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
        throw new Error('Allow camera access in your phone settings.');
      }
      const options = { mediaTypes: ['images'], quality: 0.7, base64: true };
      const result = await (camera ? ImagePicker.launchCameraAsync(options) : ImagePicker.launchImageLibraryAsync(options));
      if (!result.canceled && result.assets[0]) setPhoto(result.assets[0]);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not open the photo picker.');
    }
  }

  async function savePhoto() {
    if (!photo || !onSave || saving || saved) return;
    setError('');
    setSaving(true);
    try {
      await onSave(photo, getFarmDateString(new Date(), timeZone));
      setSaved(true);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save the photo.');
    } finally {
      setSaving(false);
    }
  }

  const goBack = () => {
    if (typeof deviceId === 'string' && typeof cycleId === 'string') {
      router.navigate({ pathname: '/plant-log', params: { mode: 'paired', deviceId, cycleId } });
    } else if (typeof plantId === 'string') {
      router.navigate({ pathname: '/plant-log', params: { mode: 'legacy', plantId } });
    } else {
      router.navigate('/plants');
    }
  };
  return <ScrollView contentContainerStyle={styles.content} testID="plant-photo-screen">
    <PressableScale accessibilityRole="button" onPress={goBack} disabled={saving} style={styles.back}>
      <ArrowLeft size={18} color={theme.primary} /><Text style={styles.link}>Plant logs</Text>
    </PressableScale>
    <Text accessibilityRole="header" style={styles.title}>Add today’s photo</Text>
    {crop ? <Text style={styles.secondary}>{[crop, device, date].filter(Boolean).join(' · ')}</Text> : null}
    <View style={styles.panel}>
      {loading ? <ActivityIndicator color={theme.primary} /> : !onSave ? <Text style={styles.secondary}>Select a growing crop in Plant logs to add a photo.</Text> : <>
        {photo && <SafeImage source={{ uri: photo.uri }} accessibilityLabel="Selected crop photo"
          style={styles.preview} resizeMode="contain" useFallback={false} />}
        {saved ? <>
          <Text accessibilityLiveRegion="polite" style={styles.secondary}>{savedMessage}</Text>
          <PressableScale accessibilityRole="button" onPress={goBack} style={[styles.button, styles.primary]}>
            <Text style={styles.primaryText}>Back to Plant logs</Text>
          </PressableScale>
        </> : <>
          <View style={styles.actions}>
            <PressableScale accessibilityRole="button" onPress={() => choosePhoto()} disabled={saving} style={styles.button}>
              <ImagePlus size={19} color={theme.primary} /><Text style={styles.link}>{photo ? 'Replace photo' : 'Choose photo'}</Text>
            </PressableScale>
            {Platform.OS !== 'web' && <PressableScale accessibilityRole="button" onPress={() => choosePhoto(true)} disabled={saving} style={styles.button}>
              <Camera size={19} color={theme.primary} /><Text style={styles.link}>Take photo</Text>
            </PressableScale>}
          </View>
          <PressableScale accessibilityRole="button" onPress={savePhoto} disabled={!photo || saving}
            style={[styles.button, styles.primary, (!photo || saving) && styles.disabled]}>
            <Text style={styles.primaryText}>{saving ? 'Saving…' : 'Save photo'}</Text>
          </PressableScale>
        </>}
      </>}
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    </View>
  </ScrollView>;
}

function createStyles(theme) {
  const primaryText = theme.adapt('#111914', '#FFFFFF');
  return StyleSheet.create({
    content: { width: '100%', maxWidth: 660, alignSelf: 'center', padding: spacing.md, paddingBottom: spacing.xl, gap: spacing.sm },
    back: { minHeight: 44, flexDirection: 'row', alignSelf: 'flex-start', alignItems: 'center', gap: spacing.sm },
    title: { ...typography.h1, color: theme.text },
    secondary: { ...typography.body, color: theme.textSecondary },
    panel: { padding: spacing.md, gap: spacing.md, backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.borderStrong, borderRadius: borderRadius.xl },
    preview: { width: '100%', height: 250, backgroundColor: theme.surfaceLight, borderRadius: borderRadius.md },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    button: { minHeight: 44, paddingHorizontal: spacing.md, borderWidth: 1, borderColor: theme.borderStrong, borderRadius: borderRadius.md,
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
    primary: { backgroundColor: theme.primary, borderColor: theme.primary },
    link: { ...typography.bodySmall, color: theme.primary, fontWeight: '700' },
    primaryText: { ...typography.bodySmall, color: primaryText, fontWeight: '700' },
    disabled: { opacity: 0.55 },
    error: { ...typography.bodySmall, color: theme.danger },
  });
}
