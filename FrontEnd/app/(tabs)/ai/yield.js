import SafeImage from '../../../src/components/SafeImage';
import React, { useState, useMemo } from 'react';
import { View, Text, TextInput, Pressable, StyleSheet, ScrollView, ActivityIndicator, Modal, FlatList } from 'react-native';
import { useRouter } from 'expo-router';
import { useThemeColors, spacing, borderRadius, typography, shadows } from '../../../src/theme/theme';
import useEffectiveSensorData from '../../../src/hooks/useEffectiveSensorData';
import useAppStore from '../../../src/store/useAppStore';
import { predictGrowth } from "../../../src/services/growthPrediction";
import { getProduceImageUrl } from '../../../src/utils/produceImages';

const CROP_OPTIONS = ['Butterhead Lettuce', 'Tomatoes', 'Basil', 'Spinach', 'Strawberries']
  .map(label => ({ label }));

export default function YieldScreen() {
  const router = useRouter();
  const { current, source, stale } = useEffectiveSensorData();
  const readingsAvailable = (source === 'local' || source === 'cloud') && !stale && current;
  const farmerFeatures = useAppStore((state) => state.farmerFeatures);
  const themeColors = useThemeColors();
  const styles = useMemo(() => createStyles(themeColors), [themeColors]);
  
  const [crop, setCrop] = useState(CROP_OPTIONS[0].label);
  const [showCropModal, setShowCropModal] = useState(false);

  const isSensorActive = (key) => farmerFeatures?.sensors?.[key] !== false;

  const [temperature, setTemperature] = useState('');
  const [humidity, setHumidity] = useState('');
  const [ph, setPh] = useState('');
  const [tds, setTds] = useState('');
  const [waterLevel, setWaterLevel] = useState('');
  const [lightIntensity, setLightIntensity] = useState('');
  const [vpd, setVpd] = useState('');
  const [waterTemp, setWaterTemp] = useState('');
  const [co2, setCo2] = useState('');
  
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState(null);
  const [inputSource, setInputSource] = useState('Manual readings');
  const [error, setError] = useState('');

  const handleSelectCrop = (selectedCrop) => {
    setCrop(selectedCrop.label);
    setResults(null);
    setError('');
    setShowCropModal(false);
  };

  const handleUseCurrentSensors = () => {
    if (!readingsAvailable) return;
    setInputSource('Current device readings');
    setResults(null);
    setError('');
    setTemperature(current.temperature?.toString() ?? '');
    setHumidity(current.humidity?.toString() ?? '');
    setPh(current.ph?.toString() ?? '');
    setTds(current.tds?.toString() ?? '');
    setWaterLevel(current.waterLevel?.toString() ?? '');
    setLightIntensity(current.lightIntensity?.toString() ?? '');
    setVpd(current.vpd?.toString() ?? '');
    setWaterTemp(current.waterTemp?.toString() ?? '');
    setCo2(current.co2?.toString() ?? '');
  };

  const handlePredict = async () => {
    if (loading) return;
    setError('');
    setResults(null);
    const required = { temperature, humidity, ph, tds };
    const limits = { temperature: [-20, 80], humidity: [0, 100], ph: [0, 14], tds: [0, 10000] };
    const invalid = Object.entries(required).some(([key, value]) => {
      const number = Number(value);
      const [min, max] = limits[key];
      return !value.trim() || !Number.isFinite(number) || number < min || number > max;
    });
    if (invalid) {
      setError('Enter valid temperature, humidity, pH, and TDS readings.');
      return;
    }
    const input = { ...required, waterLevel, lightIntensity, vpd, waterTemp, co2 };
    const payload = { crop, ...Object.fromEntries(Object.entries(input).filter(([, value]) => value.trim() && Number.isFinite(Number(value))).map(([key, value]) => [key, Number(value)])) };
    setLoading(true);
    try {
      const response = await predictGrowth(payload);
      if (response?.success && response.prediction) {
        setResults({ ...response.prediction, local: response.localSimulation === true, inputSource });
      } else {
        setError('Yield prediction is unavailable. Try again in a moment.');
      }
    } catch {
      setError('Yield prediction is unavailable. Try again in a moment.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Pressable onPress={() => router.canGoBack() ? router.back() : router.replace('/ai')} style={styles.backBtn}>
        <Text style={styles.backText}>← Back</Text>
      </Pressable>

      <Text style={styles.title}>Yield Prediction</Text>
      <Text style={styles.subtitle}>Estimate crop yield based on conditions</Text>

      <View style={styles.formCard}>
        <View style={styles.inputGroup}>
          <Text style={styles.label}>Crop Type</Text>
          <Pressable style={styles.dropdown} onPress={() => setShowCropModal(true)}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <SafeImage
                source={{ uri: getProduceImageUrl(crop, 'Vegetables') }}
                style={{ width: 28, height: 28, borderRadius: 6 }}
              />
              <Text style={[styles.dropdownText, !crop && { color: themeColors.textMuted }]}>
                {crop || 'Select a crop'}
              </Text>
            </View>
            <Text style={styles.dropdownIcon}>▼</Text>
          </Pressable>
        </View>

        <View style={styles.currentConditions}>
          <View style={styles.conditionsHeader}>
            <Text style={styles.label}>Environmental Readings</Text>
            <Pressable onPress={handleUseCurrentSensors} disabled={!readingsAvailable || loading}>
              <Text style={[styles.useSensorsText, !readingsAvailable && { color: themeColors.textMuted }]}>{readingsAvailable ? 'Use device readings' : 'Device readings unavailable'}</Text>
            </Pressable>
          </View>

          <Text style={styles.conditionText}>{inputSource}</Text>
          <View style={styles.readingsGrid}>
              <View style={styles.readingInputWrapper}>
                <Text style={styles.readingLabel}>Temp (°C)</Text>
                <TextInput
                  style={styles.readingInput}
                  value={temperature}
                  onChangeText={value => { setTemperature(value); setInputSource('Manual or edited readings'); }}
                  keyboardType="numeric"
                  placeholderTextColor={themeColors.textMuted}
                />
              </View>

              <View style={styles.readingInputWrapper}>
                <Text style={styles.readingLabel}>Humidity (%)</Text>
                <TextInput
                  style={styles.readingInput}
                  value={humidity}
                  onChangeText={value => { setHumidity(value); setInputSource('Manual or edited readings'); }}
                  keyboardType="numeric"
                  placeholderTextColor={themeColors.textMuted}
                />
              </View>

              <View style={styles.readingInputWrapper}>
                <Text style={styles.readingLabel}>pH Level</Text>
                <TextInput
                  style={styles.readingInput}
                  value={ph}
                  onChangeText={value => { setPh(value); setInputSource('Manual or edited readings'); }}
                  keyboardType="numeric"
                  placeholderTextColor={themeColors.textMuted}
                />
              </View>

              <View style={styles.readingInputWrapper}>
                <Text style={styles.readingLabel}>TDS (ppm)</Text>
                <TextInput
                  style={styles.readingInput}
                  value={tds}
                  onChangeText={value => { setTds(value); setInputSource('Manual or edited readings'); }}
                  keyboardType="numeric"
                  placeholderTextColor={themeColors.textMuted}
                />
              </View>

            {isSensorActive('waterLevel') && (
              <View style={styles.readingInputWrapper}>
                <Text style={styles.readingLabel}>Water Lvl (%)</Text>
                <TextInput
                  style={styles.readingInput}
                  value={waterLevel}
                  onChangeText={value => { setWaterLevel(value); setInputSource('Manual or edited readings'); }}
                  keyboardType="numeric"
                  placeholderTextColor={themeColors.textMuted}
                />
              </View>
            )}

            {isSensorActive('lightIntensity') && (
              <View style={styles.readingInputWrapper}>
                <Text style={styles.readingLabel}>Light (lux)</Text>
                <TextInput
                  style={styles.readingInput}
                  value={lightIntensity}
                  onChangeText={value => { setLightIntensity(value); setInputSource('Manual or edited readings'); }}
                  keyboardType="numeric"
                  placeholderTextColor={themeColors.textMuted}
                />
              </View>
            )}

            {isSensorActive('vpd') && (
              <View style={styles.readingInputWrapper}>
                <Text style={styles.readingLabel}>VPD (kPa)</Text>
                <TextInput
                  style={styles.readingInput}
                  value={vpd}
                  onChangeText={value => { setVpd(value); setInputSource('Manual or edited readings'); }}
                  keyboardType="numeric"
                  placeholderTextColor={themeColors.textMuted}
                />
              </View>
            )}

            {isSensorActive('waterTemp') && (
              <View style={styles.readingInputWrapper}>
                <Text style={styles.readingLabel}>Water Temp (°C)</Text>
                <TextInput
                  style={styles.readingInput}
                  value={waterTemp}
                  onChangeText={value => { setWaterTemp(value); setInputSource('Manual or edited readings'); }}
                  keyboardType="numeric"
                  placeholderTextColor={themeColors.textMuted}
                />
              </View>
            )}

            {isSensorActive('co2') && (
              <View style={styles.readingInputWrapper}>
                <Text style={styles.readingLabel}>CO2 (ppm)</Text>
                <TextInput
                  style={styles.readingInput}
                  value={co2}
                  onChangeText={value => { setCo2(value); setInputSource('Manual or edited readings'); }}
                  keyboardType="numeric"
                  placeholderTextColor={themeColors.textMuted}
                />
              </View>
            )}
          </View>
        </View>
        
        {error ? <Text accessibilityRole="alert" style={{ color: themeColors.danger }}>{error}</Text> : null}
        <Pressable 
          style={({ pressed }) => [styles.predictBtn, pressed && styles.pressed, loading && styles.disabledBtn]}
          onPress={handlePredict}
          disabled={loading}
        >
          {loading ? (
            <ActivityIndicator color={themeColors.background} />
          ) : (
            <Text style={styles.predictBtnText}>Predict Yield</Text>
          )}
        </Pressable>
      </View>

      {results && !loading && (
        <View style={styles.resultsArea}>
          <Text style={styles.resultsTitle}>{results.local ? 'Offline growth estimate' : 'AI growth estimate'}</Text>
          <Text style={styles.conditionText}>{results.inputSource}</Text>

          <View style={styles.primaryResultCard}>
            <View style={styles.timeBox}>
              <Text style={styles.timeLabel}>Est. Harvest</Text>
              <Text style={styles.timeValue}>{results.harvestTime || 'N/A'}</Text>
            </View>
            <View style={styles.verticalDivider} />
            <View style={styles.timeBox}>
              <Text style={styles.timeLabel}>Status</Text>
              <Text style={styles.stageText}>{results.growthStatus || 'N/A'}</Text>
            </View>
          </View>

          <Text style={styles.factorsTitle}>Recommendations</Text>
          {results.recommendations?.map((item, index) => (
            <Text key={index} style={styles.conditionText}>
              • {item}
            </Text>
          ))}
        </View>
      )}
      
      <View style={{ height: 40 }} />

      {/* Crop Selection Modal */}
      <Modal visible={showCropModal} transparent animationType="fade" onRequestClose={() => setShowCropModal(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select Crop</Text>
              <Pressable onPress={() => setShowCropModal(false)} style={styles.closeBtn}>
                <Text style={styles.closeBtnText}>✕</Text>
              </Pressable>
            </View>
            <FlatList
              data={CROP_OPTIONS}
              keyExtractor={(item) => item.label}
              renderItem={({ item }) => (
                <Pressable
                  style={styles.cropOption}
                  onPress={() => handleSelectCrop(item)}
                >
                  <SafeImage
                    source={{ uri: getProduceImageUrl(item.label, 'Vegetables') }}
                    style={styles.cropOptionThumb}
                  />
                  <Text style={[styles.cropOptionText, crop === item.label && { color: themeColors.primary, fontWeight: '700' }]}>
                    {item.label}
                  </Text>
                </Pressable>
              )}
            />
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const createStyles = (theme) => StyleSheet.create({
  container: { flex: 1, backgroundColor: 'transparent' },
  content: {
    padding: spacing.lg,
    paddingTop: 60,
    width: '100%',
    maxWidth: 960,
    alignSelf: 'center',
  },
  backBtn: { marginBottom: spacing.md },
  backText: { color: theme.primary, ...typography.body, fontWeight: '600' },
  title: { ...typography.h1, color: theme.text },
  subtitle: { ...typography.body, color: theme.textSecondary, marginBottom: spacing.lg },
  
  formCard: {
    backgroundColor: theme.cardBackground || theme.surface,
    padding: spacing.lg,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    borderColor: theme.border,
    ...shadows.card,
    marginBottom: spacing.xl,
  },
  inputGroup: { marginBottom: spacing.lg },
  label: { ...typography.label, marginBottom: spacing.sm, color: theme.text },
  dropdown: {
    backgroundColor: theme.surfaceLight,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: borderRadius.md,
    padding: spacing.md,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  dropdownText: {
    color: theme.text,
    fontSize: 18,
  },
  dropdownIcon: {
    color: theme.textSecondary,
    fontSize: 13,
  },
  currentConditions: {
    backgroundColor: theme.surfaceLight,
    padding: spacing.md,
    borderRadius: borderRadius.md,
    marginBottom: spacing.lg,
    borderWidth: 1,
    borderColor: theme.border,
  },
  conditionsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  useSensorsText: {
    color: theme.primary,
    ...typography.bodySmall,
    fontWeight: '700',
  },
  readingsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  readingInputWrapper: {
    width: '48%',
    marginBottom: spacing.md,
  },
  readingLabel: {
    ...typography.caption,
    color: theme.textSecondary,
    marginBottom: 4,
  },
  readingInput: {
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: borderRadius.sm,
    padding: spacing.sm,
    color: theme.text,
    fontSize: 15,
  },
  conditionText: { color: theme.textSecondary, ...typography.bodySmall, marginBottom: 4 },
  predictBtn: {
    backgroundColor: theme.action,
    padding: spacing.md,
    borderRadius: borderRadius.md,
    alignItems: 'center',
  },
  pressed: { opacity: 0.8 },
  disabledBtn: { opacity: 0.5 },
  predictBtnText: { color: theme.adapt('#030705', theme.actionText), ...typography.body, fontWeight: '700' },

  resultsArea: {
    backgroundColor: theme.cardBackground || theme.surface,
    padding: spacing.lg,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    borderColor: theme.primary + '40',
    ...shadows.card,
  },
  resultsTitle: { ...typography.h3, marginBottom: spacing.md, color: theme.text },
  primaryResultCard: {
    flexDirection: 'row',
    backgroundColor: theme.surfaceLight,
    padding: spacing.lg,
    borderRadius: borderRadius.md,
    alignItems: 'center',
    marginBottom: spacing.lg,
  },
  timeBox: { flex: 1, alignItems: 'center' },
  timeLabel: { ...typography.caption, color: theme.textSecondary, marginBottom: 4 },
  timeValue: { ...typography.h3, color: theme.text, textAlign: 'center' },
  stageText: { ...typography.h3, color: theme.primary, textAlign: 'center', fontWeight: '700' },
  verticalDivider: { width: 1, height: '80%', backgroundColor: theme.border, marginHorizontal: spacing.md },
  factorsTitle: { ...typography.body, fontWeight: '600', marginBottom: spacing.sm, color: theme.text },
  
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  modalContent: {
    backgroundColor: theme.cardBackground || theme.surface,
    borderRadius: borderRadius.lg,
    padding: spacing.lg,
    maxHeight: '80%',
    ...shadows.card,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  modalTitle: {
    ...typography.h3,
    color: theme.text,
  },
  closeBtn: {
    padding: spacing.xs,
  },
  closeBtnText: {
    color: theme.textSecondary,
    fontSize: 18,
  },
  cropOption: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: theme.border,
  },
  cropOptionThumb: {
    width: 32,
    height: 32,
    borderRadius: 8,
    marginRight: 12,
  },
  cropOptionText: {
    ...typography.body,
    color: theme.text,
  },
  factorsList: { gap: spacing.sm },
  factorItem: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4 },
  factorLeft: { flexDirection: 'row', gap: spacing.md, alignItems: 'center' },
  factorName: { ...typography.body, color: theme.textSecondary, width: 100 },
  factorStatus: { ...typography.caption, textTransform: 'uppercase' },
  factorImpact: { ...typography.body, fontWeight: '600' },
});
