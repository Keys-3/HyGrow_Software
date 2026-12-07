import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useIsFocused } from 'expo-router';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { spacing, typography, useThemeColors } from '../../theme/theme';
import type { DiseaseCameraAsset, DiseaseCameraProps } from './DiseaseCamera';

const maxPhotoSide = 1600;

type CameraState = { phase: 'loading' | 'ready' | 'paused' }
  | { phase: 'error'; message: string; retry: boolean };

function cameraError(error: unknown): CameraState {
  const name = error instanceof Error ? error.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return { phase: 'error', message: 'Allow camera access in your browser’s site settings.', retry: true };
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return { phase: 'error', message: 'No camera was found on this device.', retry: true };
  }
  return { phase: 'error', message: 'The camera could not start. Check whether another app is using it.', retry: true };
}

function captureFrame(video: HTMLVideoElement): DiseaseCameraAsset {
  if (!video.videoWidth || !video.videoHeight) throw new Error('Camera preview is not ready');
  const scale = Math.min(1, maxPhotoSide / Math.max(video.videoWidth, video.videoHeight));
  const width = Math.max(1, Math.round(video.videoWidth * scale));
  const height = Math.max(1, Math.round(video.videoHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Camera capture is unavailable');
  context.drawImage(video, 0, 0, width, height);
  const mimeType = 'image/jpeg';
  const uri = canvas.toDataURL(mimeType, 0.86);
  const prefix = 'data:image/jpeg;base64,';
  if (!uri.startsWith(prefix) || uri.length === prefix.length) throw new Error('Camera capture failed');
  return { uri, base64: uri.slice(prefix.length), fileName: 'leaf-photo.jpg', mimeType, width, height };
}

export default function DiseaseCamera({ visible, ...props }: DiseaseCameraProps) {
  const focused = useIsFocused();
  return visible && focused ? <CameraPreview {...props} /> : null;
}

function CameraPreview({ onCapture, captureRef, fillPreview, flash, onStatusChange, onFlashAvailabilityChange }: Omit<DiseaseCameraProps, 'visible'>) {
  const theme = useThemeColors();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const [state, setState] = useState<CameraState>({ phase: 'loading' });
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const generation = useRef(0);
  const resumeOnFocus = useRef(false);

  const stopCamera = useCallback(() => {
    generation.current += 1;
    if (videoRef.current) videoRef.current.srcObject = null;
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    onFlashAvailabilityChange?.(false);
  }, [onFlashAvailabilityChange]);

  const startCamera = useCallback(async () => {
    if (document.hidden) {
      resumeOnFocus.current = true;
      setState({ phase: 'paused' });
      return;
    }
    if (!window.isSecureContext) {
      setState({ phase: 'error', message: 'Open HyGrow over HTTPS to use your camera.', retry: false });
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setState({ phase: 'error', message: 'This browser does not offer camera access.', retry: false });
      return;
    }
    const request = ++generation.current;
    setState({ phase: 'loading' });
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1600 }, height: { ideal: 1200 } },
      });
      const video = videoRef.current;
      if (generation.current !== request || !video) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      streamRef.current = stream;
      if (document.hidden) {
        resumeOnFocus.current = true;
        stopCamera();
        setState({ phase: 'paused' });
        return;
      }
      stream.getVideoTracks().forEach(track => track.addEventListener('ended', () => {
        if (generation.current !== request) return;
        stopCamera();
        setState({ phase: 'error', message: 'The camera disconnected.', retry: true });
      }, { once: true }));
      video.srcObject = stream;
      await video.play();
      if (generation.current === request) {
        const capabilities = stream.getVideoTracks()[0]?.getCapabilities?.() as (MediaTrackCapabilities & { torch?: boolean }) | undefined;
        onFlashAvailabilityChange?.(capabilities?.torch === true);
        setState({ phase: 'ready' });
      }
    } catch (error) {
      if (generation.current !== request) return;
      stopCamera();
      setState(cameraError(error));
    }
  }, [onFlashAvailabilityChange, stopCamera]);

  useEffect(() => {
    const start = setTimeout(() => { void startCamera(); }, 0);
    function syncVisibility() {
      if (document.hidden) {
        if (!streamRef.current) return;
        resumeOnFocus.current = true;
        stopCamera();
        setState({ phase: 'paused' });
      } else if (resumeOnFocus.current) {
        resumeOnFocus.current = false;
        void startCamera();
      }
    }
    document.addEventListener('visibilitychange', syncVisibility);
    return () => {
      clearTimeout(start);
      document.removeEventListener('visibilitychange', syncVisibility);
      stopCamera();
    };
  }, [startCamera, stopCamera]);

  useEffect(() => {
    if (state.phase !== 'ready') return;
    const track = streamRef.current?.getVideoTracks()[0];
    const capabilities = track?.getCapabilities?.() as (MediaTrackCapabilities & { torch?: boolean }) | undefined;
    if (!track || !capabilities?.torch) return;
    const torch: MediaTrackConstraintSet & { torch: boolean } = { torch: flash === 'on' };
    void track.applyConstraints({ advanced: [torch] }).catch(() => {
      if (streamRef.current?.getVideoTracks()[0] === track) onFlashAvailabilityChange?.(false);
    });
  }, [flash, onFlashAvailabilityChange, state.phase]);

  const capture = useCallback(() => {
    if (state.phase !== 'ready' || document.hidden || !streamRef.current || !videoRef.current) return;
    let asset: DiseaseCameraAsset;
    try {
      asset = captureFrame(videoRef.current);
    } catch {
      stopCamera();
      setState({ phase: 'error', message: 'The camera could not capture a photo.', retry: true });
      return;
    }
    onCapture(asset);
  }, [state.phase, stopCamera, onCapture]);

  const ready = state.phase === 'ready';
  const retry = state.phase === 'paused' || (state.phase === 'error' && state.retry);
  const status = state.phase === 'error' ? state.message
    : state.phase === 'paused' ? 'Camera paused.' : 'Allow camera access to see the preview.';

  const phase = state.phase === 'error' && !state.retry ? 'unavailable' : state.phase;
  useEffect(() => { onStatusChange?.(phase); }, [onStatusChange, phase]);
  useEffect(() => {
    captureRef.current = ready ? capture : retry ? () => { void startCamera(); } : null;
    return () => { captureRef.current = null; };
  }, [capture, captureRef, ready, retry, startCamera]);

  return <View style={styles.preview} testID="disease-camera">
    <video ref={videoRef} autoPlay muted playsInline aria-label="Live camera preview" aria-hidden={!ready}
      style={{ display: 'block', width: '100%', height: '100%', opacity: ready ? 1 : 0, objectFit: fillPreview ? 'cover' : 'contain' }} />
    {!ready && <View style={styles.previewStatus} accessibilityLiveRegion="polite">
      {state.phase === 'loading' && <ActivityIndicator color={theme.accent} />}
      <Text accessibilityRole={state.phase === 'error' ? 'alert' : undefined} style={styles.status}>{status}</Text>
    </View>}
  </View>;
}

const createStyles = (theme: ReturnType<typeof useThemeColors>) => StyleSheet.create({
  preview: { ...StyleSheet.absoluteFill, overflow: 'hidden' },
  previewStatus: { ...StyleSheet.absoluteFill, backgroundColor: theme.surfaceMuted, alignItems: 'center', justifyContent: 'center', gap: spacing.sm, padding: spacing.md },
  status: { ...typography.body, color: theme.textSecondary, textAlign: 'center', maxWidth: 340 },
});
