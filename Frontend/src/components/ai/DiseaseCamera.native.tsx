import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Camera, CameraView } from 'expo-camera';
import { useIsFocused } from 'expo-router';
import { ActivityIndicator, AppState, StyleSheet, Text, View } from 'react-native';
import { spacing, typography, useThemeColors } from '../../theme/theme';
import type { DiseaseCameraAsset, DiseaseCameraProps, DiseaseCameraStatus } from './DiseaseCamera';

const maxPhotoSide = 1920;
const maxBase64Length = 6 * 1024 * 1024;

function supportedPhotoSize(sizes: string[]) {
  const candidates = sizes.flatMap(size => {
    const [width, height] = size.split('x').map(Number);
    const side = Math.max(width, height);
    return side > 0 && side <= maxPhotoSide ? [{ size, side }] : [];
  });
  return candidates.sort((left, right) => right.side - left.side)[0]?.size;
}

type State = { phase: 'loading' | 'ready'; allowed: boolean }
  | { phase: 'error'; allowed: false; message: string };

export default function DiseaseCamera({ visible, ...props }: DiseaseCameraProps) {
  const focused = useIsFocused();
  return visible && focused ? <CameraPreview {...props} /> : null;
}

function CameraPreview({ captureRef, flash, onStatusChange, onCapture }: Omit<DiseaseCameraProps, 'visible'>) {
  const theme = useThemeColors();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const [state, setState] = useState<State>({ phase: 'loading', allowed: false });
  const [foreground, setForeground] = useState(AppState.currentState !== 'background');
  const [pictureSize, setPictureSize] = useState<string>();
  const [mountId, setMountId] = useState(0);
  const camera = useRef<CameraView>(null);
  const generation = useRef(0);
  const taking = useRef(false);

  const errorState = useCallback((message: string) => {
    setState({ phase: 'error', allowed: false, message });
  }, []);

  const startCamera = useCallback(async () => {
    const request = ++generation.current;
    setState({ phase: 'loading', allowed: false });
    try {
      const currentPermission = await Camera.getCameraPermissionsAsync();
      if (generation.current !== request) return;
      const permission = !currentPermission.granted && currentPermission.canAskAgain
        ? await Camera.requestCameraPermissionsAsync() : currentPermission;
      if (generation.current !== request) return;
      if (!permission.granted) {
        errorState('Allow camera access in your device settings.');
        return;
      }
      setState({ phase: 'loading', allowed: true });
    } catch {
      if (generation.current === request) errorState('The camera could not start.');
    }
  }, [errorState]);

  useEffect(() => {
    void startCamera();
    const subscription = AppState.addEventListener('change', status => {
      setForeground(status === 'active');
      if (status !== 'active') {
        if (camera.current) generation.current += 1;
        setMountId(previous => previous + 1);
        setState(current => current.phase === 'ready' ? { phase: 'loading', allowed: true } : current);
      }
    });
    return () => {
      generation.current += 1;
      subscription.remove();
    };
  }, [startCamera]);

  async function handleReady() {
    const preview = camera.current;
    if (!preview) return;
    let sizes: string[] = [];
    try { sizes = await preview.getAvailablePictureSizesAsync(); } catch { /* Use the platform default. */ }
    if (camera.current !== preview) return;
    setPictureSize(supportedPhotoSize(sizes));
    setState({ phase: 'ready', allowed: true });
  }

  const takePhoto = useCallback(async () => {
    const preview = camera.current;
    if (!preview || AppState.currentState !== 'active' || taking.current) return;
    taking.current = true;
    const request = generation.current;
    let asset: DiseaseCameraAsset;
    try {
      const photo = await preview.takePictureAsync({ base64: true, quality: 0.7 });
      if (generation.current !== request || camera.current !== preview) return;
      if (!photo?.base64 || !photo.uri) {
        errorState('The camera could not capture a photo.');
        return;
      }
      if (photo.base64.length > maxBase64Length) {
        errorState('This photo is too large. Choose a smaller photo.');
        return;
      }
      const { uri, base64, width, height } = photo;
      asset = { uri, base64, width, height, mimeType: 'image/jpeg', fileName: 'leaf-photo.jpg' };
    } catch {
      if (generation.current === request && camera.current === preview) errorState('The camera could not capture a photo.');
      return;
    } finally {
      taking.current = false;
    }
    onCapture(asset);
  }, [errorState, onCapture]);

  const phase: DiseaseCameraStatus = foreground ? state.phase : 'paused';
  useEffect(() => { onStatusChange?.(phase); }, [onStatusChange, phase]);
  useEffect(() => {
    captureRef.current = phase === 'ready' ? () => { void takePhoto(); }
      : phase === 'error' ? () => { void startCamera(); } : null;
    return () => { captureRef.current = null; };
  }, [captureRef, phase, startCamera, takePhoto]);

  return <View style={styles.preview} testID="disease-camera">
    {foreground && state.allowed && <CameraView key={mountId} ref={camera} style={StyleSheet.absoluteFill}
      facing="back" mode="picture" flash={flash} pictureSize={pictureSize} onCameraReady={handleReady}
      onMountError={() => errorState('The camera could not start.')} />}
    {phase !== 'ready' && <View style={styles.previewStatus} accessibilityLiveRegion="polite">
      {phase === 'loading' && <ActivityIndicator color={theme.primary} />}
      <Text accessibilityRole={phase === 'error' ? 'alert' : undefined} style={styles.status}>
        {phase === 'paused' ? 'Camera paused.' : state.phase === 'error' ? state.message : 'Starting camera…'}
      </Text>
    </View>}
  </View>;
}

const createStyles = (theme: ReturnType<typeof useThemeColors>) => StyleSheet.create({
  preview: { ...StyleSheet.absoluteFill, backgroundColor: theme.surfaceMuted, overflow: 'hidden' },
  previewStatus: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: spacing.sm, padding: spacing.md },
  status: { ...typography.body, color: theme.textSecondary, textAlign: 'center', maxWidth: 340 },
});
