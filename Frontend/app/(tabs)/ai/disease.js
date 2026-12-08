import * as ImagePicker from 'expo-image-picker';
import { useIsFocused, useRouter } from 'expo-router';
import { ArrowLeft, Camera, Check, ChevronDown, CircleAlert, Cpu, Focus, ImagePlus, Leaf, ScanLine, Sun, Zap, ZapOff } from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import SurfaceDialog from '../../../src/components/SurfaceDialog';
import { PageScrollView } from '../../../src/components/layout/PageScrollView';
import DiseaseCamera from '../../../src/components/ai/DiseaseCamera';
import { PressableScale } from '../../../src/components/PressableScale';
import SafeImage from '../../../src/components/SafeImage';
import { captureAuthSession } from '../../../src/services/authHeaders';
import { uploadDiseaseImage } from '../../../src/services/diseaseApi';
import { useAccountWorkspace } from '../../../src/components/AccountWorkspace';
import { useWorkspaceDevices } from '../../../src/hooks/useWorkspaceDevices';
import { warmAiModel } from '../../../src/services/warmAiModel';
import useAppStore from '../../../src/store/useAppStore';
import { borderRadius, buttonLabelAlignment, spacing, typography, useThemeColors } from '../../../src/theme/theme';
import { leafScanGuidance } from '../../../src/utils/leafScanGuidance';

const tips = [
  { icon: Sun, label: 'Use daylight' },
  { icon: Focus, label: 'Focus on one leaf' },
  { icon: Leaf, label: 'Show spots or damage' },
];

const modelCrops = [
  { key: 'tomato', name: 'Tomato (Tamatar)', match: /^(?:(?:cherry|roma|grape) )?(?:tomatoes|tomato|tamatar)\b/i },
  { key: 'potato', name: 'Potato (Aloo)', match: /^(?:potatoes|potato|aloo|aaloo)\b/i },
  { key: 'pepper', name: 'Bell Pepper (Shimla Mirch)', match: /^(?:bell pepper|shimla mirch|capsicum)\b|^pepper(?:\s*\(|$)/i },
];

const modelCrop = crop => modelCrops.find(item => item.match.test((crop ?? '').trim()));
const resultCrop = label => modelCrop(label.replace(/_/g, ' ').replace(/^pepper +bell\b/i, 'Bell Pepper'));

const nextFlashMode = { auto: 'on', on: 'off', off: 'auto' };

export default function DiseaseScreen() {
  const router = useRouter();
  const focused = useIsFocused();
  const theme = useThemeColors();
  const { width, height, fontScale } = useWindowDimensions();
  const native = Platform.OS !== 'web';
  const short = height < 560;
  const wide = !short && width >= 1000 && width >= height * 0.9 && width >= 920 * (fontScale ?? 1);
  const styles = useMemo(() => createStyles(theme, wide, short), [theme, wide, short]);
  const workspace = useAccountWorkspace();
  const actorId = useAppStore(state => state.user?.id);
  const uid = workspace?.account.id ?? actorId;
  const { directory } = useWorkspaceDevices(workspace, focused);
  useEffect(() => { if (focused) warmAiModel('disease'); }, [focused]);
  const devices = directory.uid === uid ? directory.devices : [];
  const [selection, setSelection] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [showModelCrops, setShowModelCrops] = useState(false);
  const defaultDevice = devices.find(device => device.deviceId === directory.activeDeviceId)
    ?? devices.find(device => device.activeCrop) ?? devices[0];
  const chosenDevice = selection?.deviceId ? devices.find(device => device.deviceId === selection.deviceId) : selection ? undefined : defaultDevice;
  const chosenCrop = selection?.crop ?? chosenDevice?.activeCrop;
  const supported = modelCrop(chosenCrop);
  const analysisScope = JSON.stringify([uid, chosenDevice?.deviceId, chosenDevice?.activeCycleId, chosenCrop]);
  const currentScope = useRef(analysisScope);
  currentScope.current = analysisScope;
  const mounted = useRef(true);

  const [photo, setPhoto] = useState(null);
  const [analysis, setAnalysis] = useState(null);
  const [pickerError, setPickerError] = useState('');
  const [picking, setPicking] = useState(false);
  const [cameraStatus, setCameraStatus] = useState('loading');
  const [flash, setFlash] = useState(native ? 'auto' : 'off');
  const [webFlashAvailable, setWebFlashAvailable] = useState(false);
  const workPending = useRef(false);
  const pendingGallery = useRef(null);
  const captureRef = useRef(null);
  const loading = analysis?.status === 'loading';
  const results = analysis?.status === 'success' ? analysis.result : null;
  const analysisError = analysis?.status === 'error' ? analysis.message : '';
  const disabled = picking || loading || !supported;
  const galleryDisabled = picking || loading;
  const captureDisabled = cameraStatus === 'error' || cameraStatus === 'paused'
    ? picking || loading
    : disabled || cameraStatus !== 'ready';
  const flashAvailable = native || webFlashAvailable;
  const flashDisabled = !flashAvailable || cameraStatus !== 'ready' || picking || loading;
  const captureLabel = cameraStatus === 'error' ? 'Retry camera'
    : cameraStatus === 'paused' ? 'Resume camera' : 'Take photo';
  const flashLabel = flashAvailable ? `Flash ${flash}` : 'Flash unavailable';
  const nextFlash = native ? nextFlashMode[flash] : flash === 'on' ? 'off' : 'on';
  const FlashIcon = flash === 'off' ? ZapOff : Zap;

  useEffect(() => {
    pendingGallery.current = null;
    setSelection(null);
    setDialog(null);
  }, [uid]);

  useEffect(() => {
    const pending = pendingGallery.current;
    if (pending?.uid === uid && supported) {
      pendingGallery.current = null;
      setPhoto(pending.asset);
      setAnalysis(null);
      setPickerError('');
      if (!wide) setDialog('photo');
      return;
    }
    setPhoto(null);
    setAnalysis(null);
    setPickerError('');
    setPicking(false);
  }, [analysisScope]);

  useEffect(() => {
    if (!focused) {
      setCameraStatus('loading');
      setWebFlashAvailable(false);
      setDialog(null);
    }
  }, [focused]);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  function openDeviceDialog() {
    setShowModelCrops(false);
    setDialog('device');
  }

  function select(next) {
    setSelection(next);
    setDialog(null);
  }

  function currentAnalysis() {
    const scope = analysisScope;
    const isCurrent = captureAuthSession(actorId);
    return () => mounted.current && isCurrent() && currentScope.current === scope;
  }

  async function analyzeImage(asset, isCurrent) {
    if (!supported || !isCurrent()) return;
    setAnalysis({ status: 'loading' });
    try {
      const data = await uploadDiseaseImage(asset, isCurrent);
      if (!isCurrent()) return;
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
      if (isCurrent()) setAnalysis({ status: 'error', message: 'Disease analysis is unavailable. Try again in a moment.' });
    }
  }

  async function selectPhoto() {
    const isCurrent = currentAnalysis();
    if (workPending.current || !isCurrent()) return;
    workPending.current = true;
    setPickerError('');
    setPicking(true);
    try {
      const selection = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7, base64: true });
      const asset = selection.assets?.[0];
      if (selection.canceled || !asset || !isCurrent()) return;
      if (!supported) {
        pendingGallery.current = { uid, asset };
        setShowModelCrops(true);
        setDialog('device');
        return;
      }
      setPhoto(asset);
      setPicking(false);
      if (!wide) setDialog('photo');
      await analyzeImage(asset, isCurrent);
    } catch {
      if (isCurrent()) setPickerError('The photo picker could not open. Try again.');
    } finally {
      workPending.current = false;
      if (isCurrent()) setPicking(false);
    }
  }

  async function acceptCameraPhoto(asset) {
    const isCurrent = currentAnalysis();
    if (!asset || !supported || workPending.current || !isCurrent()) return;
    workPending.current = true;
    setPickerError('');
    setPhoto(asset);
    if (!wide) setDialog('photo');
    try {
      await analyzeImage(asset, isCurrent);
    } finally {
      workPending.current = false;
    }
  }

  async function retry() {
    const isCurrent = currentAnalysis();
    if (!photo || !supported || workPending.current || !isCurrent()) return;
    workPending.current = true;
    try {
      await analyzeImage(photo, isCurrent);
    } finally {
      workPending.current = false;
    }
  }

  const closeDialog = () => setDialog(null);
  const deviceTrigger = (
    <PressableScale testID="disease-crop-selection" accessibilityRole="button"
      accessibilityLabel={supported ? 'Change device or crop' : 'Select device or crop'}
      accessibilityState={{ expanded: dialog === 'device', disabled: picking || loading }}
      disabled={picking || loading} onPress={openDeviceDialog} style={[styles.action, styles.cropChoice, !wide && styles.compactChoice]}>
      {chosenDevice ? <Cpu size={17} color={theme.info} /> : <Leaf size={17} color={theme.accent} />}
      <View style={[styles.selectionCopy, styles.fullSelectionCopy]}>
        <Text numberOfLines={1} style={styles.selectionLabel}>
          {wide && chosenDevice ? chosenDevice.name : [chosenDevice?.name, chosenCrop].filter(Boolean).join(' · ') || 'Device or crop'}
        </Text>
        {wide && chosenDevice && <Text numberOfLines={1} style={styles.secondary}>{chosenCrop ?? 'No active crop'}</Text>}
      </View>
      {!supported && <Text style={styles.actionLabel}>SELECT</Text>}
      <ChevronDown size={16} color={theme.accent} />
    </PressableScale>
  );

  const photoReview = photo && (
    <View style={styles.reviewBody}>
      <View style={styles.reviewImageFrame}>
        <SafeImage source={{ uri: photo.uri }} style={styles.image} useFallback={false}
          resizeMode="contain" accessibilityLabel="Selected leaf photo" alt="Selected leaf photo" />
      </View>
      {loading && <View style={styles.feedbackCard} role="status" accessibilityLiveRegion="polite">
        <ActivityIndicator color={theme.accent} />
        <Text style={styles.secondary}>Analyzing photo…</Text>
      </View>}
      {analysisError ? <View style={[styles.feedbackCard, styles.errorCard]}>
        <CircleAlert size={20} color={theme.dangerDark} />
        <View style={styles.feedbackCopy}>
          <Text accessibilityRole="alert" style={styles.errorText}>{analysisError}</Text>
          <PressableScale accessibilityRole="button" disabled={disabled} onPress={retry} style={[styles.action, styles.retry]}>
            <Text style={styles.actionLabel}>Try again</Text>
          </PressableScale>
        </View>
      </View> : null}
      {!analysis && supported && <PressableScale accessibilityRole="button" onPress={retry}
        style={[styles.action, styles.retry]}><Text style={styles.actionLabel}>Analyze photo</Text></PressableScale>}
    </View>
  );

  if (results) return <PageScrollView testID="disease-result-page" contentContainerStyle={styles.resultPage}>
    <PressableScale accessibilityRole="button" accessibilityLabel="Back to disease scan" style={styles.back}
      onPress={() => { setPhoto(null); setAnalysis(null); setDialog(null); }}>
      <ArrowLeft size={17} color={theme.accent} />
      <Text style={styles.backLabel}>Scan another photo</Text>
    </PressableScale>
    <Text accessibilityRole="header" style={styles.title}>Leaf scan result</Text>
    <AnalysisResult result={results} crop={supported?.name} photo={photo} styles={styles} theme={theme} />
  </PageScrollView>;

  return (
    <View testID="disease-detection-page" style={styles.page}>
      <View style={styles.intro}>
        <PressableScale accessibilityRole="button" accessibilityLabel="Back to AI Tools" style={styles.back}
          onPress={() => router.canGoBack() ? router.back() : router.replace('/ai')}>
          <ArrowLeft size={17} color={theme.accent} />
          <Text style={styles.backLabel}>AI Tools</Text>
        </PressableScale>
        <Text role="heading" aria-level={1} style={styles.title}>Disease Detection</Text>
        {!wide && deviceTrigger}
      </View>

      <View style={styles.layout} testID="disease-layout">
        <View style={styles.cameraCard} testID="disease-photo-card">
          <View style={styles.imageFrame} testID="disease-photo-frame">
            <DiseaseCamera visible={focused} captureRef={captureRef} onCapture={acceptCameraPhoto}
              flash={flash} fillPreview onStatusChange={setCameraStatus} onFlashAvailabilityChange={setWebFlashAvailable} />
          </View>
          <View style={styles.actions} testID="disease-photo-actions">
            <PressableScale accessibilityRole="button" accessibilityLabel={flashLabel}
              accessibilityHint={flashAvailable ? 'Switches to flash ' + nextFlash : undefined}
              accessibilityState={{ disabled: flashDisabled }} disabled={flashDisabled} onPress={() => setFlash(nextFlash)}
              style={[styles.action, !wide && styles.compactAction, flashDisabled && styles.disabled]}>
              <FlashIcon size={19} color={theme.accent} />
              <Text style={styles.actionLabel}>{flashAvailable ? flashLabel : 'No flash'}</Text>
            </PressableScale>
            <PressableScale accessibilityRole="button" accessibilityLabel={captureLabel} disabled={captureDisabled}
              accessibilityState={{ disabled: captureDisabled }} onPress={() => captureRef.current?.()}
              style={[styles.action, !wide && styles.compactAction, styles.primaryAction, captureDisabled && styles.disabled]}>
              <Camera size={20} color={theme.adapt('#111914', '#FFFFFF')} />
              <Text style={[styles.actionLabel, styles.primaryActionLabel]}>{captureLabel}</Text>
            </PressableScale>
            <PressableScale accessibilityRole="button" accessibilityLabel="Select from gallery"
              accessibilityState={{ disabled: galleryDisabled }} disabled={galleryDisabled} onPress={selectPhoto}
              style={[styles.action, !wide && styles.compactAction, galleryDisabled && styles.disabled]}>
              <ImagePlus size={19} color={theme.accent} />
              <Text style={styles.actionLabel}>Gallery</Text>
            </PressableScale>
          </View>
          {pickerError ? <Text accessibilityRole="alert" style={styles.errorText}>{pickerError}</Text> : null}
        </View>

        {wide && <View style={styles.aside} testID="disease-side-column">
          <View style={[styles.sideCard, photo && styles.photoReviewCard]}>
            <View style={styles.cardHeader}>
              <View style={styles.iconTile}>{photo ? <ImagePlus size={19} color={theme.accent} />
                : <ScanLine size={19} color={theme.accent} />}</View>
              <Text role="heading" aria-level={2} style={styles.cardTitle}>{photo ? 'Leaf photo' : 'Photo tips'}</Text>
            </View>
            {photo ? <ScrollView style={styles.reviewScroll} showsVerticalScrollIndicator={false}>{photoReview}</ScrollView>
              : <View testID="disease-photo-guide">{tips.map(({ icon: Icon, label }) => <View key={label} style={styles.tip}>
                <Icon size={17} color={theme.accent} strokeWidth={1.8} />
                <Text style={styles.tipLabel}>{label}</Text>
              </View>)}</View>}
          </View>
          <View style={styles.sideCard}>
            <Text role="heading" aria-level={2} style={styles.cardTitle}>Device or crop</Text>
            {deviceTrigger}
          </View>
        </View>}
      </View>

      {focused && dialog === 'device' && (
        <SurfaceDialog title={showModelCrops ? 'Supported crops' : 'Select a device or crop'}
          testID="disease-device-dialog" onClose={closeDialog}>
          {showModelCrops ? <>
            {pendingGallery.current && <Text style={styles.secondary}>Choose the crop in your gallery photo.</Text>}
            <PressableScale accessibilityRole="button" onPress={() => setShowModelCrops(false)} style={styles.back}>
              <ArrowLeft size={16} color={theme.accent} />
              <Text style={styles.backLabel}>Back to devices</Text>
            </PressableScale>
            {modelCrops.map(crop => (
              <PressableScale key={crop.key} accessibilityRole="button" accessibilityState={{ selected: selection?.crop === crop.name }}
                onPress={() => select({ crop: crop.name })} style={[styles.action, styles.option]}>
                <Leaf size={17} color={theme.accent} />
                <Text style={styles.selectionLabel}>{crop.name}</Text>
                {selection?.crop === crop.name && <Check size={17} color={theme.accent} />}
              </PressableScale>
            ))}
          </> : <>
            {devices.length === 0 && <Text style={styles.secondary}>No paired devices.</Text>}
            {devices.map(device => {
              const available = Boolean(modelCrop(device.activeCrop));
              return <PressableScale key={device.deviceId} accessibilityRole="button"
                accessibilityLabel={device.name + ', ' + (device.activeCrop ?? 'No active crop') + (available ? '' : ', unavailable')}
                accessibilityState={{ disabled: !available, selected: available && chosenDevice?.deviceId === device.deviceId }}
                disabled={!available} onPress={() => select({ deviceId: device.deviceId })}
                style={[styles.action, styles.option, !available && styles.unavailable]}>
                <Cpu size={17} color={available ? theme.info : theme.textSecondary} />
                <View style={[styles.selectionCopy, styles.fullSelectionCopy]}>
                  <Text style={styles.selectionLabel}>{device.name}</Text>
                  <Text style={styles.secondary}>{device.activeCrop ?? 'No active crop'}</Text>
                  {!available && device.activeCrop && <Text style={styles.secondary}>Crop not supported</Text>}
                </View>
                {available && chosenDevice?.deviceId === device.deviceId && <Check size={17} color={theme.accent} />}
              </PressableScale>;
            })}
            <PressableScale accessibilityRole="button" onPress={() => setShowModelCrops(true)} style={[styles.action, styles.option]}>
              <Leaf size={17} color={theme.accent} />
              <Text style={[styles.actionLabel, styles.selectionCopy]}>Select supported crops</Text>
              <ChevronDown size={16} color={theme.accent} />
            </PressableScale>
          </>}
        </SurfaceDialog>
      )}
      {focused && dialog === 'photo' && photo && (
        <SurfaceDialog title="Leaf photo" testID="disease-photo-review" onClose={closeDialog}>
          {photoReview}
        </SurfaceDialog>
      )}
    </View>
  );
}

function AnalysisResult({ result, crop, photo, styles, theme }) {
  const confidence = typeof result.confidence === 'number' && result.confidence >= 0 && result.confidence <= 1
    ? `${(result.confidence * 100).toFixed(1)}%`
    : null;
  const label = result.disease.replace(/^(?:pepper_+bell|tomato|potato)_+/i, '').replace(/_+/g, ' ');
  const recommendations = Array.isArray(result.recommendations) ? result.recommendations.filter(item => typeof item === 'string' && item.trim()) : [];
  const guidance = leafScanGuidance(label);

  return <View style={styles.resultCard} testID="disease-analysis-result">
    <View style={styles.resultHeader} accessibilityLiveRegion="polite">
      <View style={styles.resultSummary}>
        {!!crop && <Text style={styles.secondary}>{crop}</Text>}
        <Text role="heading" aria-level={2} style={styles.resultTitle}>{label.charAt(0).toUpperCase() + label.slice(1)}</Text>
        {confidence && <Text style={styles.resultText}>Model confidence {confidence}</Text>}
        <Text style={styles.resultText}>The model matched the photo to this category. Check the whole plant and nearby leaves before deciding what to do.</Text>
      </View>
      {!!photo?.uri && <SafeImage source={{ uri: photo.uri }} useFallback={false}
        accessibilityLabel="Analyzed leaf photo" style={styles.resultPhoto} resizeMode="contain" />}
    </View>
    <View style={styles.recommendations}>
      <Text accessibilityRole="header" style={styles.cardTitle}>{guidance.heading}</Text>
      {guidance.advice.map(item => <View key={item} style={styles.recommendation}>
        <Check size={17} color={theme.accent} strokeWidth={2} />
        <Text style={styles.resultText}>{item}</Text>
      </View>)}
    </View>
    {recommendations.length > 0 && <View style={styles.recommendations}>
      <Text accessibilityRole="header" style={styles.cardTitle}>General care</Text>
      {recommendations.map((item, index) => <View key={index} style={styles.recommendation}>
        <Check size={16} color={theme.accent} strokeWidth={2} />
        <Text style={styles.resultText}>{item}</Text>
      </View>)}
    </View>}
  </View>;
}

function createStyles(theme, wide, short) {
  const card = { backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border, borderRadius: borderRadius.xl };
  const mainGap = wide ? spacing.lg : spacing.sm;
  return StyleSheet.create({
    page: { flex: 1, minHeight: 0, width: '100%', maxWidth: 1480, alignSelf: 'center', gap: mainGap,
      paddingHorizontal: wide ? spacing.lg : spacing.sm, paddingTop: wide ? spacing.md : spacing.xs, paddingBottom: spacing.sm },
    intro: { gap: short ? 0 : spacing.xs },
    back: { minHeight: 44, flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: spacing.sm },
    backLabel: { ...typography.bodySmall, color: theme.accent, fontWeight: '700' },
    title: {
      fontFamily: Platform.select({ web: 'Fraunces, Georgia, serif', ios: 'Georgia', android: 'serif' }),
      fontSize: wide ? 44 : short ? 26 : 32, lineHeight: wide ? 52 : short ? 31 : 39,
      color: theme.text, fontWeight: '700', letterSpacing: -0.75,
    },
    layout: { flex: 1, minHeight: 0, maxHeight: wide ? 800 : undefined, flexDirection: wide ? 'row' : 'column', gap: mainGap },
    cameraCard: { ...card, flex: 1, minHeight: 0, minWidth: 0, padding: wide ? spacing.md : spacing.xs, gap: spacing.sm },
    aside: { width: '31%', minWidth: 250, maxWidth: 340, minHeight: 0, gap: spacing.md },
    sideCard: { ...card, gap: spacing.md, padding: spacing.md },
    photoReviewCard: { flexShrink: 1, minHeight: 0 },
    cardHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    iconTile: { width: 38, height: 38, borderRadius: borderRadius.md, backgroundColor: theme.activeTint, alignItems: 'center', justifyContent: 'center' },
    cardTitle: { ...typography.h3, color: theme.text, fontWeight: '700', flexShrink: 1 },
    secondary: { ...typography.bodySmall, color: theme.textSecondary, lineHeight: 19, flexShrink: 1 },
    imageFrame: { flex: 1, minHeight: 0, position: 'relative', borderRadius: borderRadius.lg,
      overflow: 'hidden', backgroundColor: theme.surfaceMuted },
    reviewImageFrame: { width: '100%', aspectRatio: 4 / 3, borderRadius: borderRadius.md, overflow: 'hidden',
      backgroundColor: theme.surfaceMuted },
    image: { width: '100%', height: '100%' },
    reviewScroll: { minHeight: 0, flexShrink: 1 },
    reviewBody: { gap: spacing.sm },
    actions: { flexDirection: 'row', gap: spacing.sm },
    action: { flex: 1, minWidth: 0, minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
      gap: spacing.sm, paddingHorizontal: spacing.sm, paddingVertical: spacing.sm, borderWidth: 1, borderColor: theme.borderStrong,
      backgroundColor: theme.surface, borderRadius: borderRadius.md },
    compactAction: { minHeight: short ? 46 : 54, flexDirection: short ? 'row' : 'column', gap: spacing.xs,
      paddingHorizontal: spacing.xs, paddingVertical: spacing.xs },
    primaryAction: { backgroundColor: theme.primary, borderColor: theme.primary },
    actionLabel: { ...typography.bodySmall, ...buttonLabelAlignment, fontWeight: '700', color: theme.accent, flexShrink: 1 },
    primaryActionLabel: { color: theme.adapt('#111914', '#FFFFFF') },
    disabled: { opacity: 0.55 },
    tip: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm,
      borderTopWidth: 1, borderTopColor: theme.border },
    tipLabel: { ...typography.bodySmall, color: theme.textSecondary, flex: 1 },
    feedbackCard: { ...card, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md },
    errorCard: { alignItems: 'flex-start', borderColor: theme.dangerBorder },
    feedbackCopy: { flex: 1, minWidth: 0, gap: spacing.sm },
    errorText: { ...typography.bodySmall, color: theme.dangerDark, lineHeight: 19, flexShrink: 1 },
    cropChoice: { flexGrow: 0, flexBasis: 'auto', justifyContent: 'flex-start' },
    compactChoice: { alignSelf: 'stretch', minHeight: 44, paddingVertical: spacing.xs },
    option: { flex: 0, justifyContent: 'flex-start' },
    unavailable: { opacity: 0.55, backgroundColor: theme.surfaceMuted },
    selectionCopy: { flexShrink: 1, minWidth: 0 },
    fullSelectionCopy: { flexGrow: 1 },
    selectionLabel: { ...typography.bodySmall, fontWeight: '700', color: theme.text, flexShrink: 1 },
    retry: { flex: 0, alignSelf: 'flex-start', paddingHorizontal: spacing.md },
    resultPage: { gap: spacing.md },
    resultCard: { ...card, padding: wide ? spacing.xl : spacing.md, gap: spacing.lg },
    resultHeader: { flexDirection: wide ? 'row' : 'column', alignItems: 'stretch', gap: spacing.lg },
    resultSummary: { ...(wide && { flex: 1 }), minWidth: 0, gap: spacing.sm },
    resultTitle: { ...typography.h2, color: theme.text },
    resultPhoto: { width: wide ? '30%' : '100%', height: 180, borderRadius: borderRadius.md, backgroundColor: theme.surfaceMuted },
    recommendations: { gap: spacing.md, borderTopWidth: 1, borderTopColor: theme.border, paddingTop: spacing.md },
    recommendation: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
    resultText: { ...typography.body, color: theme.text, flexShrink: 1, lineHeight: 24 },
  });
}
