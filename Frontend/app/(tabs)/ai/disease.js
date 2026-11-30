import SafeImage from '../../../src/components/SafeImage';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { uploadDiseaseImage } from '../../../src/services/diseaseApi';
import { captureAuthSession } from '../../../src/services/authHeaders';
import useAppStore from '../../../src/store/useAppStore';
import {
  borderRadius,
  useThemeColors,
  shadows,
  spacing,
  typography,
  buttonLabelAlignment,
} from '../../../src/theme/theme';

export default function DiseaseScreen() {
  const router = useRouter();
  const themeColors = useThemeColors();
  const styles = useMemo(() => createStyles(themeColors), [themeColors]);
  const uid = useAppStore(state => state.user?.id);

  const [photo, setPhoto] = useState(null);
  const [loading, setLoading] = useState(false);
  const [picking, setPicking] = useState(false);
  const [results, setResults] = useState(null);
  const [error, setError] = useState('');
  const busy = useRef(false);

  const analyzeImage = async (asset, isCurrent) => {
    setLoading(true);
    setError('');
    setResults(null);
    try {
      const data = await uploadDiseaseImage(asset, isCurrent);
      if (!isCurrent()) return;
      if (data.success) setResults(data.result);
      else setError(data.message);
    } catch {
      if (isCurrent()) setError('Disease analysis is unavailable. Try again in a moment.');
    } finally {
      if (isCurrent()) setLoading(false);
    }
  };

  const selectPhoto = async (camera) => {
    const isCurrent = captureAuthSession(uid);
    if (busy.current || !isCurrent()) return;
    busy.current = true;
    setPicking(true);
    try {
      if (camera && Platform.OS !== 'web' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
        if (isCurrent()) setError('Enable camera access in Settings or choose a photo from your library.');
        return;
      }
      if (!isCurrent()) return;
      const options = { mediaTypes: ['images'], quality: 0.7, base64: true };
      const selection = camera
        ? await ImagePicker.launchCameraAsync({ ...options, cameraType: ImagePicker.CameraType.back })
        : await ImagePicker.launchImageLibraryAsync(options);
      const asset = selection.assets?.[0];
      if (selection.canceled || !asset || !isCurrent()) return;
      setPhoto(asset);
      setPicking(false);
      await analyzeImage(asset, isCurrent);
    } catch {
      if (isCurrent()) setError('The photo picker could not open. Try again.');
    } finally {
      busy.current = false;
      if (isCurrent()) setPicking(false);
    }
  };

  const retry = async () => {
    const isCurrent = captureAuthSession(uid);
    if (!photo || busy.current || !isCurrent()) return;
    busy.current = true;
    try {
      await analyzeImage(photo, isCurrent);
    } finally {
      busy.current = false;
    }
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
    >
      <Pressable
        onPress={() => router.canGoBack() ? router.back() : router.replace('/ai')}
        style={styles.backBtn}
      >
        <Text style={styles.backText}>← Back</Text>
      </Pressable>

      <Text style={styles.title}>
        Disease Detection
      </Text>

      <Text style={styles.subtitle}>
        Upload a leaf image for AI analysis.
      </Text>

      <View style={styles.uploadArea}>
        {photo ? (
          <SafeImage
            source={{ uri: photo.uri }}
            style={styles.previewImage}
            resizeMode="cover"
          />
        ) : (
          <View style={styles.placeholder}>
            <Text style={styles.placeholderEmoji}>
              📸
            </Text>

            <Text style={styles.placeholderText}>
              No image selected
            </Text>
          </View>
        )}
      </View>

      <View style={styles.buttonRow}>
        <Pressable accessibilityRole="button" style={styles.actionBtn} onPress={() => selectPhoto(true)} disabled={picking || loading}>
          <Text style={styles.actionBtnText}>Take Photo</Text>
        </Pressable>
        <Pressable accessibilityRole="button" style={[styles.actionBtn, styles.secondaryBtn]} onPress={() => selectPhoto(false)} disabled={picking || loading}>
          <Text style={styles.actionBtnText}>Choose Photo</Text>
        </Pressable>
      </View>

      {error ? (
        <View style={styles.feedback}>
          <Text accessibilityRole="alert" style={styles.errorText}>{error}</Text>
          {photo && (
            <Pressable accessibilityRole="button" onPress={retry} disabled={picking || loading}>
              <Text style={styles.backText}>Try analysis again</Text>
            </Pressable>
          )}
        </View>
      ) : null}

      {loading && (
        <View style={styles.loadingArea}>
          <ActivityIndicator
            size="large"
            color={themeColors.success}
          />

          <Text style={styles.loadingText}>
            Analyzing image...
          </Text>
        </View>
      )}

      {results && !loading && (
        <View style={styles.resultsCard}>
          <View style={styles.resultHeader}>
            <Text style={styles.resultTitle}>
              {results.disease}
            </Text>

            {results.severity && (
              <View
                style={[
                  styles.badge,
                  results.severity === 'moderate'
                    ? styles.badgeWarning
                    : styles.badgeDanger,
                ]}
              >
                <Text style={styles.badgeText}>
                  {results.severity}
                </Text>
              </View>
            )}
          </View>

          <Text style={styles.confidence}>
            Confidence:{' '}
            {typeof results.confidence === 'number'
              ? `${(results.confidence * 100).toFixed(1)}%`
              : 'N/A'}
          </Text>

          {results.description && (
            <Text style={styles.desc}>
              {results.description}
            </Text>
          )}

          {Array.isArray(results.recommendations) &&
            results.recommendations.length > 0 && (
              <>
                <Text style={styles.recTitle}>
                  Recommendations
                </Text>

                {results.recommendations.map(
                  (item, index) => (
                    <View
                      key={index}
                      style={styles.recItem}
                    >
                      <Text style={styles.recIcon}>
                        ✅
                      </Text>

                      <Text style={styles.recText}>
                        {item}
                      </Text>
                    </View>
                  )
                )}
              </>
            )}
        </View>
      )}
    </ScrollView>
  );
}

const createStyles = (theme) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  content: {
    padding: spacing.lg,
    paddingTop: 60,
    paddingBottom: 40,
    width: '100%',
    maxWidth: 1120,
    alignSelf: 'center',
  },
  backBtn: {
    marginBottom: spacing.md,
  },
  backText: {
    color: theme.primary,
    ...typography.body,
    fontWeight: '600',
  },
  title: {
    ...typography.h1,
    color: theme.text,
  },
  subtitle: {
    ...typography.body,
    color: theme.textSecondary,
    marginBottom: spacing.lg,
  },
  uploadArea: {
    height: 250,
    backgroundColor: theme.cardBackground || theme.surface,
    borderRadius: borderRadius.lg,
    borderWidth: 2,
    borderColor: theme.border,
    borderStyle: 'dashed',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: spacing.md,
    overflow: 'hidden',
  },
  previewImage: {
    width: '100%',
    height: '100%',
  },
  placeholder: {
    alignItems: 'center',
  },
  placeholderEmoji: {
    fontSize: 48,
    marginBottom: spacing.sm,
  },
  placeholderText: {
    color: theme.textSecondary,
    ...typography.body,
  },
  buttonRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: spacing.xl,
  },
  actionBtn: {
    flex: 1,
    backgroundColor: theme.action,
    paddingVertical: spacing.md,
    borderRadius: borderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: spacing.xs,
  },
  secondaryBtn: {
    backgroundColor: theme.surfaceLight,
  },
  actionBtnText: {
    color: theme.text,
    ...typography.body,
    ...buttonLabelAlignment,
    fontWeight: '600',
  },
  feedback: { gap: spacing.sm, marginVertical: spacing.md },
  errorText: { color: theme.danger, ...typography.body },
  loadingArea: {
    alignItems: 'center',
    padding: spacing.xl,
  },
  loadingText: {
    marginTop: spacing.md,
    color: theme.textSecondary,
    ...typography.body,
  },
  resultsCard: {
    backgroundColor: theme.cardBackground || theme.surface,
    borderRadius: borderRadius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: theme.warning + '50',
    ...shadows.card,
  },
  resultHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
    flexWrap: 'wrap',
  },
  resultTitle: {
    ...typography.h2,
    color: theme.warning,
    flex: 1,
    marginRight: 8,
    minWidth: 150,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: borderRadius.sm,
  },
  badgeWarning: {
    backgroundColor: theme.warning + '20',
  },
  badgeDanger: {
    backgroundColor: theme.danger + '20',
  },
  badgeText: {
    ...typography.caption,
    color: theme.text,
    fontWeight: '600',
    textTransform: 'uppercase',
  },
  confidence: {
    ...typography.bodySmall,
    color: theme.textSecondary,
    marginBottom: spacing.md,
  },
  desc: {
    ...typography.body,
    marginBottom: spacing.lg,
    lineHeight: 22,
    color: theme.text,
  },
  recTitle: {
    ...typography.body,
    fontWeight: '700',
    marginBottom: spacing.sm,
    color: theme.text,
  },
  recItem: {
    flexDirection: 'row',
    marginBottom: spacing.sm,
    alignItems: 'flex-start',
  },
  recIcon: {
    marginRight: spacing.sm,
    fontSize: 15,
    marginTop: 2,
  },
  recText: {
    ...typography.body,
    color: theme.textSecondary,
    flex: 1,
  },
});
