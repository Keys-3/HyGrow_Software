import * as ImagePicker from 'expo-image-picker';
import { useIsFocused, useRouter } from 'expo-router';
import { ArrowLeft, Camera, Check, ChevronDown, CircleAlert, Cpu, Focus, ImagePlus, Leaf, ScanLine, Sun, Zap, ZapOff } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import DiseaseCamera from '../../../src/components/ai/DiseaseCamera';
import { PageScrollView } from '../../../src/components/layout/PageScrollView';
import { PressableScale } from '../../../src/components/PressableScale';
import SafeImage from '../../../src/components/SafeImage';
import { captureAuthSession } from '../../../src/services/authHeaders';
import { uploadDiseaseImage } from '../../../src/services/diseaseApi';
import { useDeviceDirectory } from '../../../src/store/deviceDirectory';
import useAppStore from '../../../src/store/useAppStore';
import { borderRadius, buttonLabelAlignment, spacing, typography, useThemeColors } from '../../../src/theme/theme';

const tips = [
  { icon: Sun, label: 'Use daylight' },
  { icon: Focus, label: 'Focus on one leaf' },
  { icon: Leaf, label: 'Show spots or damage' },
];

const modelCrops = [
  { key: 'tomato', name: 'Tomato (Tamatar)', match: /\b(?:tomatoes?|tomato|tamatar)\b/i },
  { key: 'potato', name: 'Potato (Aloo)', match: /\b(?:potatoes?|potato|aloo|aaloo)\b/i },
  { key: 'pepper', name: 'Bell Pepper (Shimla Mirch)', match: /\b(?:bell pepper|shimla mirch|capsicum)\b|^pepper$/i },
];

const modelCrop = crop => modelCrops.find(item => item.match.test(crop ?? ''));
const resultCrop = label => modelCrop(label.replace(/_/g, ' ').replace(/^pepper +bell\b/i, 'Bell Pepper'));

const nextFlashMode = { auto: 'on', on: 'off', off: 'auto' };

export default function DiseaseScreen() {
  const router = useRouter();
  const focused = useIsFocused();
  const theme = useThemeColors();
  const { width } = useWindowDimensions();
  const desktop = Platform.OS === 'web' && width >= 768;
  const native = Platform.OS !== 'web';
  const wide = desktop && width >= 1000;
  const styles = useMemo(() => createStyles(theme, wide), [theme, wide]);
  const uid = useAppStore(state => state.user?.id);
  const directory = useDeviceDirectory();
  const devices = directory.uid === uid ? directory.devices : [];
  const [selection, setSelection] = useState(null);
  const [choosing, setChoosing] = useState(false);
  const defaultDevice = devices.find(device => device.deviceId === directory.activeDeviceId && device.activeCrop) ?? devices.find(device => device.activeCrop);
  const chosenDevice = selection?.deviceId ? devices.find(device => device.deviceId === selection.deviceId) : selection ? undefined : defaultDevice;
  const chosenCrop = selection?.crop ?? chosenDevice?.activeCrop;
  const supported = modelCrop(chosenCrop);
  const analysisScope = JSON.stringify([uid, chosenDevice?.deviceId, chosenDevice?.activeCycleId, chosenCrop]);
  const currentScope = useRef(analysisScope);
  currentScope.current = analysisScope;

  const [photo, setPhoto] = useState(null);
  const [analysis, setAnalysis] = useState(null);
  const [pickerError, setPickerError] = useState('');
  const [picking, setPicking] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraStatus, setCameraStatus] = useState('loading');
  const [flash, setFlash] = useState('auto');
  const workPending = useRef(false);
  const cameraSession = useRef(null);
  const captureRef = useRef(null);
  const loading = analysis?.status === 'loading';
  const results = analysis?.status === 'success' ? analysis.result : null;
  const analysisError = analysis?.status === 'error' ? analysis.message : '';
  const disabled = picking || loading || !supported;
  const captureDisabled = disabled || (cameraOpen && cameraStatus === 'loading');
  const flashDisabled = disabled || !cameraOpen || cameraStatus !== 'ready';
  const captureLabel = cameraOpen && cameraStatus === 'error' ? 'Retry camera'
    : cameraOpen && cameraStatus === 'paused' ? 'Resume camera' : 'Take photo';
  const FlashIcon = flash === 'off' ? ZapOff : Zap;

  useEffect(() => {
    setSelection(null);
    setChoosing(false);
  }, [uid]);

  useEffect(() => {
    cameraSession.current = null;
    setCameraOpen(false);
    setPhoto(null);
    setAnalysis(null);
    setPickerError('');
    setPicking(false);
  }, [analysisScope]);

  const openCamera = useCallback(() => {
    const isCurrent = captureAuthSession(uid);
    if (!supported || workPending.current || !isCurrent()) return;
    setPickerError('');
    cameraSession.current = isCurrent;
    setCameraStatus('loading');
    setCameraOpen(true);
  }, [supported, uid]);

  const closeCamera = useCallback(() => {
    cameraSession.current = null;
    setCameraOpen(false);
  }, []);

  useEffect(() => {
    if (!focused) closeCamera();
  }, [focused, closeCamera]);

  async function analyzeImage(asset, isCurrent) {
    if (!supported) return;
    const scope = analysisScope;
    const inScope = () => isCurrent() && currentScope.current === scope;
    setAnalysis({ status: 'loading' });
    try {
      const data = await uploadDiseaseImage(asset, inScope);
      if (!inScope()) return;
      if (!data.success) {
        setAnalysis({ status: 'error', message: data.message });
        return;
      }
      const predicted = resultCrop(data.result.disease);
      if (predicted?.key !== supported.key) {
        setAnalysis({ status: 'error', message: predicted
          ? 'The model matched a different crop. Confirm your selection and take a new leaf photo.'
          : 'The model returned an unrecognized result. Try a clearer photo of the selected crop.' });
        return;
      }
      setAnalysis({ status: 'success', result: data.result });
    } catch {
      if (inScope()) setAnalysis({ status: 'error', message: 'Disease analysis is unavailable. Try again in a moment.' });
    }
  }

  async function selectPhoto() {
    const isCurrent = captureAuthSession(uid);
    if (!supported || workPending.current || !isCurrent()) return;
    workPending.current = true;
    setPickerError('');
    setPicking(true);
    try {
      const selection = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7, base64: true });
      const asset = selection.assets?.[0];
      if (selection.canceled || !asset || !isCurrent()) return;
      closeCamera();
      setPhoto(asset);
      setPicking(false);
      await analyzeImage(asset, isCurrent);
    } catch {
      if (isCurrent()) setPickerError('The photo picker could not open. Try again.');
    } finally {
      workPending.current = false;
      if (isCurrent()) setPicking(false);
    }
  }

  function takePhoto() {
    if (cameraOpen) { captureRef.current?.(); return; }
    openCamera();
  }

  async function acceptCameraPhoto(asset) {
    const isCurrent = cameraSession.current;
    closeCamera();
    if (!asset || workPending.current || !isCurrent?.()) return;
    workPending.current = true;
    setPhoto(asset);
    try {
      await analyzeImage(asset, isCurrent);
    } finally {
      workPending.current = false;
    }
  }

  async function retry() {
    const isCurrent = captureAuthSession(uid);
    if (!photo || workPending.current || !isCurrent()) return;
    workPending.current = true;
    try {
      await analyzeImage(photo, isCurrent);
    } finally {
      workPending.current = false;
    }
  }

  return (
    <PageScrollView testID="disease-detection-page" contentContainerStyle={[styles.page, !desktop && styles.mobilePage]}>
      <View style={styles.intro}>
        <PressableScale accessibilityRole="button" accessibilityLabel="Back to AI Tools" style={styles.back}
          onPress={() => router.canGoBack() ? router.back() : router.replace('/ai')}>
          <ArrowLeft size={17} color={theme.accent} />
          <Text style={styles.backLabel}>AI Tools</Text>
        </PressableScale>
        <Text role="heading" aria-level={1} style={styles.title}>Disease Detection</Text>
        {desktop && <Text style={styles.subtitle}>Check a leaf for disease.</Text>}
      </View>

      <View style={[styles.layout, !desktop && styles.fillAvailableSpace]} testID="disease-layout">
        <View style={[styles.mainColumn, !desktop && styles.fillAvailableSpace]}>
          <View style={styles.photoCard} testID="disease-crop-selection">
            <Text role="heading" aria-level={2} style={styles.cardTitle}>Device or crop</Text>
            <PressableScale accessibilityRole="button" accessibilityLabel="Select device or crop" accessibilityState={{ expanded: choosing }}
              disabled={picking || loading} onPress={() => setChoosing(current => !current)} style={[styles.action, styles.cropChoice]}>
              {chosenDevice ? <Cpu size={18} color={theme.info} /> : <Leaf size={18} color={theme.accent} />}
              <View style={styles.feedbackCopy}>
                <Text style={styles.actionLabel}>{chosenDevice?.name ?? chosenCrop ?? 'Choose a device or crop'}</Text>
                {chosenDevice && <Text style={styles.secondary}>{chosenCrop ?? 'No active crop'}</Text>}
              </View>
              <ChevronDown size={17} color={theme.accent} />
            </PressableScale>
            {choosing && <View style={styles.cropOptions}>
              {devices.map(device => <PressableScale key={device.deviceId} accessibilityRole="button"
                accessibilityState={{ selected: chosenDevice?.deviceId === device.deviceId }}
                onPress={() => { setSelection({ deviceId: device.deviceId }); setChoosing(false); }} style={[styles.action, styles.cropChoice]}>
                <Cpu size={16} color={theme.info} />
                <View style={styles.feedbackCopy}><Text style={styles.actionLabel}>{device.name}</Text>
                  <Text style={styles.secondary}>{device.activeCrop ?? 'No active crop'}</Text></View>
              </PressableScale>)}
              <Text style={styles.secondary}>Check a crop without a device</Text>
              {modelCrops.map(crop => <PressableScale key={crop.key} accessibilityRole="button"
                accessibilityState={{ selected: selection?.crop === crop.name }}
                onPress={() => { setSelection({ crop: crop.name }); setChoosing(false); }} style={[styles.action, styles.cropChoice]}>
                <Leaf size={16} color={theme.accent} /><Text style={styles.actionLabel}>{crop.name}</Text>
              </PressableScale>)}
            </View>}
            {!supported && <Text style={styles.secondary}>{chosenCrop
              ? 'The photo model has no labels for this crop. Choose tomato, potato, or bell pepper to analyze a leaf.'
              : 'Choose tomato, potato, or bell pepper to analyze a leaf.'}</Text>}
          </View>
          <View style={[styles.photoCard, !desktop && styles.fillAvailableSpace]} testID="disease-photo-card">
            <View style={styles.cardHeader}>
              <View style={styles.iconTile}><ImagePlus size={19} color={theme.accent} strokeWidth={1.8} /></View>
              <Text role="heading" aria-level={2} style={styles.cardTitle}>Leaf photo</Text>
            </View>
            {(cameraOpen || photo) && <View style={[styles.imageFrame, cameraOpen && styles.cameraFrame,
              desktop ? styles.desktopFrame : styles.mobileFrame]}
              testID="disease-photo-frame">
              {cameraOpen ? <DiseaseCamera visible={cameraOpen} captureRef={captureRef} onCapture={acceptCameraPhoto}
                flash={flash} fillPreview={!desktop} onStatusChange={setCameraStatus} /> : photo ? <SafeImage source={{ uri: photo.uri }}
                style={styles.image} useFallback={false} resizeMode="contain" accessibilityLabel="Selected leaf photo"
                alt="Selected leaf photo" /> : null}
            </View>}
            <View style={styles.actions} testID="disease-photo-actions">
              {native && <PressableScale accessibilityRole="button" accessibilityLabel={`Flash ${flash}`}
                accessibilityHint={`Switches to flash ${nextFlashMode[flash]}`} accessibilityState={{ disabled: flashDisabled }}
                disabled={flashDisabled} onPress={() => setFlash(current => nextFlashMode[current])}
                style={[styles.action, styles.nativeAction, flashDisabled && styles.disabled]}>
                <FlashIcon size={20} color={theme.accent} />
                <Text style={[styles.actionLabel, styles.nativeActionLabel]}>Flash {flash}</Text>
              </PressableScale>}
              <PressableScale accessibilityRole="button" accessibilityLabel={captureLabel} disabled={captureDisabled}
                accessibilityState={{ disabled: captureDisabled }} onPress={takePhoto}
                style={[styles.action, native && styles.nativeAction, styles.primaryAction, captureDisabled && styles.disabled]}>
                <Camera size={native ? 22 : 18} color={theme.adapt('#111914', '#FFFFFF')} />
                <Text style={[styles.actionLabel, native && styles.nativeActionLabel, styles.primaryActionLabel]}>{captureLabel}</Text>
              </PressableScale>
              <PressableScale accessibilityRole="button" accessibilityLabel={native ? 'Select from gallery' : 'Upload from device'}
                accessibilityState={{ disabled }} disabled={disabled} onPress={selectPhoto}
                style={[styles.action, native && styles.nativeAction, disabled && styles.disabled]}>
                <ImagePlus size={native ? 20 : 18} color={theme.accent} />
                <Text style={[styles.actionLabel, native && styles.nativeActionLabel]}>{native ? 'Gallery' : 'Upload from device'}</Text>
              </PressableScale>
            </View>
            {pickerError ? <Text accessibilityRole="alert" style={styles.errorText}>{pickerError}</Text> : null}
          </View>

          {loading && <View style={styles.feedbackCard} role="status" accessibilityLiveRegion="polite">
            <ActivityIndicator color={theme.accent} />
            <Text style={styles.secondary}>Analyzing photo…</Text>
          </View>}
          {analysisError ? <View style={[styles.feedbackCard, styles.errorCard]}>
            <CircleAlert size={20} color={theme.dangerDark} />
            <View style={styles.feedbackCopy}>
              <Text accessibilityRole="alert" style={styles.errorText}>{analysisError}</Text>
              <PressableScale accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled}
                onPress={retry} style={[styles.action, styles.retry]}>
                <Text style={styles.actionLabel}>Try again</Text>
              </PressableScale>
            </View>
          </View> : null}
          {results && <AnalysisResult result={results} styles={styles} theme={theme} />}
        </View>

        {desktop && <View style={styles.guide} testID="disease-photo-guide">
          <View style={styles.cardHeader}>
            <View style={styles.iconTile}><ScanLine size={19} color={theme.accent} strokeWidth={1.8} /></View>
            <Text role="heading" aria-level={2} style={styles.cardTitle}>Photo tips</Text>
          </View>
          {tips.map(({ icon: Icon, label }) => <View key={label} style={styles.tip}>
            <Icon size={17} color={theme.accent} strokeWidth={1.8} />
            <Text style={styles.tipLabel}>{label}</Text>
          </View>)}
        </View>}
      </View>

    </PageScrollView>
  );
}

function AnalysisResult({ result, styles, theme }) {
  const confidence = typeof result.confidence === 'number' && result.confidence >= 0 && result.confidence <= 1
    ? `${(result.confidence * 100).toFixed(1)}%`
    : null;
  const label = result.disease.replace(/^(?:pepper_+bell|tomato|potato)_+/i, '').replace(/_+/g, ' ');
  const recommendations = Array.isArray(result.recommendations) ? result.recommendations.filter(item => typeof item === 'string' && item.trim()) : [];

  return <View style={styles.resultCard} testID="disease-analysis-result">
    <View style={styles.resultHeader} accessibilityLiveRegion="polite">
      <Text role="heading" aria-level={2} style={styles.cardTitle}>{label.charAt(0).toUpperCase() + label.slice(1)}</Text>
    </View>
    {confidence && <Text style={styles.secondary}>Confidence {confidence}</Text>}
    {recommendations.length > 0 && <View style={styles.recommendations}>
      <Text style={styles.tipTitle}>Recommendations</Text>
      {recommendations.map((item, index) => <View key={index} style={styles.recommendation}>
        <Check size={16} color={theme.accent} strokeWidth={2} />
        <Text style={styles.recommendationText}>{item}</Text>
      </View>)}
    </View>}
  </View>;
}

function createStyles(theme, wide) {
  const card = { backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border, borderRadius: borderRadius.xl };
  const mainGap = wide ? spacing.lg : spacing.md;
  return StyleSheet.create({
    page: { maxWidth: 1140, gap: mainGap, paddingTop: wide ? spacing.xl : spacing.md },
    mobilePage: { flexGrow: 1, paddingBottom: spacing.sm },
    fillAvailableSpace: { flexGrow: 1 },
    intro: { gap: spacing.xs },
    back: { minHeight: 44, flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: spacing.sm },
    backLabel: { ...typography.bodySmall, color: theme.accent, fontWeight: '700' },
    title: {
      fontFamily: Platform.select({ web: 'Fraunces, Georgia, serif', ios: 'Georgia', android: 'serif' }),
      fontSize: wide ? 44 : 32, lineHeight: wide ? 52 : 39, color: theme.text, fontWeight: '700', letterSpacing: -0.75,
    },
    subtitle: { ...typography.body, color: theme.textSecondary },
    layout: { flexDirection: wide ? 'row' : 'column', alignItems: wide ? 'flex-start' : 'stretch', gap: mainGap },
    mainColumn: { ...(wide ? { flex: 1 } : {}), minWidth: 0, gap: spacing.md },
    photoCard: { ...card, padding: wide ? spacing.lg : spacing.md, gap: spacing.md },
    cardHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    iconTile: { width: 38, height: 38, borderRadius: borderRadius.md, backgroundColor: theme.activeTint, alignItems: 'center', justifyContent: 'center' },
    cardTitle: { ...typography.h3, color: theme.text, fontWeight: '700', flexShrink: 1 },
    secondary: { ...typography.bodySmall, color: theme.textSecondary, lineHeight: 19, flexShrink: 1 },
    imageFrame: { width: '100%', position: 'relative', borderRadius: borderRadius.lg,
      overflow: 'hidden', backgroundColor: theme.surfaceLight },
    cameraFrame: { backgroundColor: theme.surfaceMuted },
    mobileFrame: { flexGrow: 1, minHeight: 180 },
    desktopFrame: { aspectRatio: wide ? 2.1 : 1.8, backgroundColor: card.backgroundColor },
    image: { width: '100%', height: '100%' },
    actions: { flexDirection: 'row', gap: spacing.sm },
    action: { flex: 1, minWidth: 0, minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
      gap: spacing.sm, paddingHorizontal: spacing.sm, paddingVertical: spacing.sm, borderWidth: 1, borderColor: theme.borderStrong,
      backgroundColor: theme.surface, borderRadius: borderRadius.md },
    nativeAction: { minHeight: 58, flexDirection: 'column', gap: spacing.xs, paddingHorizontal: spacing.xs },
    primaryAction: { backgroundColor: theme.primary, borderColor: theme.primary },
    actionLabel: { ...typography.bodySmall, ...buttonLabelAlignment, fontWeight: '700', color: theme.accent, flexShrink: 1 },
    nativeActionLabel: { ...typography.caption, fontWeight: '700' },
    primaryActionLabel: { color: theme.adapt('#111914', '#FFFFFF') },
    disabled: { opacity: 0.55 },
    guide: { ...card, ...(wide ? { width: 286 } : {}), padding: wide ? spacing.lg : spacing.md, gap: spacing.md },
    tip: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingTop: spacing.sm,
      borderTopWidth: 1, borderTopColor: theme.border },
    tipLabel: { ...typography.bodySmall, color: theme.textSecondary, flex: 1 },
    tipTitle: { ...typography.bodySmall, color: theme.text, fontWeight: '700' },
    feedbackCard: { ...card, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md },
    errorCard: { alignItems: 'flex-start', borderColor: theme.dangerBorder },
    feedbackCopy: { flex: 1, minWidth: 0, gap: spacing.sm },
    errorText: { ...typography.bodySmall, color: theme.dangerDark, lineHeight: 19, flexShrink: 1 },
    cropChoice: { flex: 0, justifyContent: 'flex-start' },
    cropOptions: { gap: spacing.xs },
    retry: { flex: 0, alignSelf: 'flex-start', paddingHorizontal: spacing.md },
    resultCard: { ...card, padding: spacing.md, gap: spacing.sm },
    resultHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    recommendations: { gap: spacing.sm, borderTopWidth: 1, borderTopColor: theme.border, paddingTop: spacing.sm },
    recommendation: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
    recommendationText: { ...typography.bodySmall, color: theme.textSecondary, flex: 1, lineHeight: 19 },
  });
}
