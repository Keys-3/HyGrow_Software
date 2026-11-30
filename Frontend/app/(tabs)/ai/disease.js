import * as ImagePicker from 'expo-image-picker';
import { useIsFocused, useRouter } from 'expo-router';
import { ArrowLeft, Camera, Check, CircleAlert, Focus, ImagePlus, Leaf, ScanLine, Sun } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import DiseaseCamera from '../../../src/components/ai/DiseaseCamera';
import { PageScrollView } from '../../../src/components/layout/PageScrollView';
import { PressableScale } from '../../../src/components/PressableScale';
import SafeImage from '../../../src/components/SafeImage';
import { captureAuthSession } from '../../../src/services/authHeaders';
import { uploadDiseaseImage } from '../../../src/services/diseaseApi';
import useAppStore from '../../../src/store/useAppStore';
import { borderRadius, buttonLabelAlignment, spacing, typography, useThemeColors } from '../../../src/theme/theme';

const exampleLeaf = require('../../../assets/crops/basil.jpg');
const tips = [
  { icon: Sun, label: 'Use daylight' },
  { icon: Focus, label: 'Focus on one leaf' },
  { icon: Leaf, label: 'Show spots or damage' },
];

export default function DiseaseScreen() {
  const router = useRouter();
  const focused = useIsFocused();
  const theme = useThemeColors();
  const { width } = useWindowDimensions();
  const wide = width >= 1000;
  const styles = useMemo(() => createStyles(theme, wide), [theme, wide]);
  const uid = useAppStore(state => state.user?.id);

  const [photo, setPhoto] = useState(null);
  const [analysis, setAnalysis] = useState(null);
  const [pickerError, setPickerError] = useState('');
  const [picking, setPicking] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraStatus, setCameraStatus] = useState('loading');
  const workPending = useRef(false);
  const cameraSession = useRef(null);
  const captureRef = useRef(null);
  const loading = analysis?.status === 'loading';
  const results = analysis?.status === 'success' ? analysis.result : null;
  const analysisError = analysis?.status === 'error' ? analysis.message : '';
  const disabled = picking || loading;

  useEffect(() => {
    cameraSession.current = null;
    setCameraOpen(false);
    setPhoto(null);
    setAnalysis(null);
    setPickerError('');
    setPicking(false);
  }, [uid]);

  const openCamera = useCallback(() => {
    const isCurrent = captureAuthSession(uid);
    if (workPending.current || !isCurrent()) return;
    setPickerError('');
    cameraSession.current = isCurrent;
    setCameraStatus('loading');
    setCameraOpen(true);
  }, [uid]);

  const closeCamera = useCallback(() => {
    cameraSession.current = null;
    setCameraOpen(false);
  }, []);

  useEffect(() => {
    if (focused) openCamera();
    else closeCamera();
  }, [focused, openCamera, closeCamera]);

  async function analyzeImage(asset, isCurrent) {
    setAnalysis({ status: 'loading' });
    try {
      const data = await uploadDiseaseImage(asset, isCurrent);
      if (!isCurrent()) return;
      setAnalysis(data.success ? { status: 'success', result: data.result } : { status: 'error', message: data.message });
    } catch {
      if (isCurrent()) setAnalysis({ status: 'error', message: 'Disease analysis is unavailable. Try again in a moment.' });
    }
  }

  async function selectPhoto() {
    const isCurrent = captureAuthSession(uid);
    if (workPending.current || !isCurrent()) return;
    closeCamera();
    workPending.current = true;
    setPickerError('');
    setPicking(true);
    try {
      const selection = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7, base64: true });
      const asset = selection.assets?.[0];
      if (selection.canceled || !asset || !isCurrent()) return;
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
    <PageScrollView testID="disease-detection-page" contentContainerStyle={styles.page}>
      <View style={styles.intro}>
        <PressableScale accessibilityRole="button" accessibilityLabel="Back to AI Tools" style={styles.back}
          onPress={() => router.canGoBack() ? router.back() : router.replace('/ai')}>
          <ArrowLeft size={17} color={theme.primary} />
          <Text style={styles.backLabel}>AI Tools</Text>
        </PressableScale>
        <Text role="heading" aria-level={1} style={styles.title}>Disease Detection</Text>
        <Text style={styles.subtitle}>Check a leaf for disease.</Text>
      </View>

      <View style={styles.layout} testID="disease-layout">
        <View style={styles.mainColumn}>
          <View style={styles.photoCard} testID="disease-photo-card">
            <View style={styles.cardHeader}>
              <View style={styles.iconTile}><ImagePlus size={19} color={theme.primary} strokeWidth={1.8} /></View>
              <Text role="heading" aria-level={2} style={styles.cardTitle}>Leaf photo</Text>
            </View>
            <View style={styles.imageFrame} testID="disease-photo-frame">
              {cameraOpen ? <DiseaseCamera visible={cameraOpen} captureRef={captureRef} onCapture={acceptCameraPhoto}
                onStatusChange={setCameraStatus} /> : <SafeImage
                source={photo ? { uri: photo.uri } : exampleLeaf}
                style={styles.image}
                useFallback={false}
                resizeMode={photo ? 'contain' : 'cover'}
                accessibilityLabel={photo ? 'Selected leaf photo' : 'Example photo of basil leaves'}
                alt={photo ? 'Selected leaf photo' : 'Example photo of basil leaves'}
              />}
              {!photo && !cameraOpen && <View style={styles.exampleLabel} pointerEvents="none">
                <Text style={styles.exampleText}>Example photo</Text>
              </View>}
            </View>
            <View style={[styles.actions, width < 385 && styles.actionsStacked]}>
              <PressableScale accessibilityRole="button" disabled={disabled || (cameraOpen && cameraStatus === 'loading')}
                style={[styles.action, styles.primaryAction, (disabled || (cameraOpen && cameraStatus === 'loading')) && styles.disabled]} onPress={takePhoto}>
                <Camera size={18} color={theme.adapt('#111914', '#FFFFFF')} />
                <Text style={[styles.actionLabel, styles.primaryActionLabel]}>{cameraOpen && cameraStatus === 'error' ? 'Retry camera'
                  : cameraOpen && cameraStatus === 'paused' ? 'Resume camera' : 'Take photo'}</Text>
              </PressableScale>
              <PressableScale accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled}
                style={[styles.action, width < 500 && styles.uploadAction, disabled && styles.disabled]} onPress={selectPhoto}>
                <ImagePlus size={18} color={theme.primary} />
                <Text style={styles.actionLabel}>Upload from device</Text>
              </PressableScale>
            </View>
            {cameraOpen && <PressableScale accessibilityRole="button" onPress={closeCamera} style={styles.cancelCamera}>
              <Text style={styles.actionLabel}>Close camera</Text>
            </PressableScale>}
            {pickerError ? <Text accessibilityRole="alert" style={styles.errorText}>{pickerError}</Text> : null}
          </View>

          {loading && <View style={styles.feedbackCard} role="status" accessibilityLiveRegion="polite">
            <ActivityIndicator color={theme.primary} />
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

        <View style={styles.guide} testID="disease-photo-guide">
          <View style={styles.cardHeader}>
            <View style={styles.iconTile}><ScanLine size={19} color={theme.primary} strokeWidth={1.8} /></View>
            <Text role="heading" aria-level={2} style={styles.cardTitle}>Photo tips</Text>
          </View>
          {tips.map(({ icon: Icon, label }) => <View key={label} style={styles.tip}>
            <Icon size={17} color={theme.primary} strokeWidth={1.8} />
            <Text style={styles.tipLabel}>{label}</Text>
          </View>)}
        </View>
      </View>

    </PageScrollView>
  );
}

function AnalysisResult({ result, styles, theme }) {
  const confidence = typeof result.confidence === 'number' && result.confidence >= 0 && result.confidence <= 1
    ? `${(result.confidence * 100).toFixed(1)}%`
    : null;
  const severity = typeof result.severity === 'string' && result.severity.trim();
  const recommendations = Array.isArray(result.recommendations) ? result.recommendations.filter(item => typeof item === 'string' && item.trim()) : [];

  return <View style={styles.resultCard} testID="disease-analysis-result">
    <View style={styles.resultHeader} accessibilityLiveRegion="polite">
      <Text role="heading" aria-level={2} style={styles.cardTitle}>{result.disease}</Text>
      {severity ? <View style={styles.severity}><Text style={styles.severityText}>{severity}</Text></View> : null}
    </View>
    {confidence && <Text style={styles.secondary}>Confidence {confidence}</Text>}
    {result.description ? <Text style={styles.resultDescription}>{result.description}</Text> : null}
    {recommendations.length > 0 && <View style={styles.recommendations}>
      <Text style={styles.tipTitle}>Recommendations</Text>
      {recommendations.map((item, index) => <View key={index} style={styles.recommendation}>
        <Check size={16} color={theme.primary} strokeWidth={2} />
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
    intro: { gap: spacing.xs },
    back: { minHeight: 44, flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: spacing.sm },
    backLabel: { ...typography.bodySmall, color: theme.primary, fontWeight: '700' },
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
    imageFrame: { aspectRatio: wide ? 2.1 : 1.8, width: '100%', position: 'relative', borderRadius: borderRadius.lg,
      overflow: 'hidden', backgroundColor: theme.surfaceLight },
    image: { width: '100%', height: '100%' },
    exampleLabel: { position: 'absolute', bottom: spacing.sm, left: spacing.sm, paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs, borderRadius: borderRadius.sm, backgroundColor: '#13271EEB' },
    exampleText: { ...typography.caption, color: '#FFFFFF', fontWeight: '700' },
    actions: { flexDirection: 'row', gap: spacing.sm },
    actionsStacked: { flexDirection: 'column' },
    cancelCamera: { minHeight: 44, alignSelf: 'center', justifyContent: 'center', paddingHorizontal: spacing.md },
    action: { flex: 1, minWidth: 0, minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
      gap: spacing.sm, paddingHorizontal: spacing.sm, paddingVertical: spacing.sm, borderWidth: 1, borderColor: theme.borderStrong,
      backgroundColor: theme.surface, borderRadius: borderRadius.md },
    uploadAction: { flex: 1.2 },
    primaryAction: { backgroundColor: theme.primary, borderColor: theme.primary },
    actionLabel: { ...typography.bodySmall, ...buttonLabelAlignment, fontWeight: '700', color: theme.primary, flexShrink: 1 },
    primaryActionLabel: { color: theme.adapt('#111914', '#FFFFFF') },
    disabled: { opacity: 0.55 },
    guide: { ...card, ...(wide ? { width: 286 } : {}), padding: wide ? spacing.lg : spacing.md, gap: spacing.md },
    tip: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingTop: spacing.sm,
      borderTopWidth: 1, borderTopColor: theme.border },
    tipLabel: { ...typography.bodySmall, color: theme.textSecondary, flex: 1 },
    feedbackCard: { ...card, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md },
    errorCard: { alignItems: 'flex-start', borderColor: theme.dangerBorder },
    feedbackCopy: { flex: 1, minWidth: 0, gap: spacing.sm },
    errorText: { ...typography.bodySmall, color: theme.dangerDark, lineHeight: 19, flexShrink: 1 },
    retry: { flex: 0, alignSelf: 'flex-start', paddingHorizontal: spacing.md },
    resultCard: { ...card, padding: spacing.md, gap: spacing.sm },
    resultHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    severity: { paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: borderRadius.sm, backgroundColor: theme.activeTint },
    severityText: { ...typography.caption, color: theme.text, fontWeight: '700', textTransform: 'capitalize' },
    resultDescription: { ...typography.body, color: theme.text, lineHeight: 22 },
    recommendations: { gap: spacing.sm, borderTopWidth: 1, borderTopColor: theme.border, paddingTop: spacing.sm },
    recommendation: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
    recommendationText: { ...typography.bodySmall, color: theme.textSecondary, flex: 1, lineHeight: 19 },
  });
}
