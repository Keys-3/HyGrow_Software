import { useMemo, useState } from 'react';
import { ChevronRight, Cpu, MapPin, Search, Sprout, X } from 'lucide-react-native';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';

import AtmosphericBackground from './AtmosphericBackground';
import { PlantLogsHeading } from './PlantEvidenceWorkspace';
import { PressableScale } from './PressableScale';
import SafeImage from './SafeImage';
import { borderRadius, spacing, typography, useThemeColors } from '../theme/theme';
import { getCropImage } from '../utils/cropImages';

function toneColor(theme, tone) {
  if (tone === 'success') return theme.successDark;
  if (tone === 'warning') return theme.warningDark;
  return theme.text;
}

export default function PlantLogsCatalog({ crops, summary = [], compactSummary = summary, onOpen, loading, emptyMessage, emptyAction, footer }) {
  const theme = useThemeColors();
  const { width } = useWindowDimensions();
  const compact = width < 768;
  const visibleSummary = compact ? compactSummary : summary;
  const styles = useMemo(() => makeStyles(theme, compact), [theme, compact]);
  const [search, setSearch] = useState('');
  const [gridWidth, setGridWidth] = useState(0);
  const hasDevices = crops.some(crop => crop.device);
  const searchLabel = hasDevices ? 'Search devices and crops' : 'Search crops';
  const query = search.trim().toLocaleLowerCase();
  const nextAction = query ? { label: 'Clear search', onPress: () => setSearch('') } : emptyAction;
  const matchingCrops = query ? crops.filter((crop) => [
    crop.name, crop.cropName, crop.variety, crop.category, crop.growingSystem, crop.deviceName, crop.deviceLabel, crop.stage, crop.status,
  ].some(value => typeof value === 'string' && value.toLocaleLowerCase().includes(query))) : crops;
  const countLabel = hasDevices ? 'result' : 'crop';
  const columns = Math.max(1, Math.floor((gridWidth + spacing.md) / (320 + spacing.md)));
  const cardWidth = gridWidth ? (gridWidth - (columns - 1) * spacing.md) / columns : '100%';

  return (
    <AtmosphericBackground style={styles.screen}>
      <ScrollView testID="plant-logs-catalog" contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <PlantLogsHeading />
        {visibleSummary.length > 0 && <View style={styles.summary}>
          {visibleSummary.map(({ label, value, description, tone }) => (
            <View key={label} style={styles.summaryCard}>
              <Text style={styles.summaryLabel}>{label}</Text>
              <View style={styles.summaryValueRow}>
                {tone && <View style={[styles.dot, { backgroundColor: toneColor(theme, tone) }]} />}
                <Text style={[styles.summaryValue, { color: toneColor(theme, tone) }]}>{value}</Text>
              </View>
              {!compact && description ? <Text style={styles.summaryDescription}>{description}</Text> : null}
            </View>
          ))}
        </View>}
        <View style={styles.searchCard}>
          <View style={styles.searchBar}>
            <Search size={18} color={theme.textMuted} />
            <TextInput
              style={styles.searchInput}
              accessibilityLabel={searchLabel}
              placeholder={compact || hasDevices ? searchLabel : 'Search crops by name, variety, device, system, or stage'}
              placeholderTextColor={theme.textMuted}
              returnKeyType="search"
              value={search}
              onChangeText={setSearch}
            />
            {search ? <PressableScale style={styles.clearSearch} accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => setSearch('')}>
              <X size={17} color={theme.textMuted} />
            </PressableScale> : null}
          </View>
          <Text accessibilityLiveRegion="polite" style={styles.count}>
            {loading && crops.length === 0 ? 'Loading plant records…' : `Showing ${matchingCrops.length} ${countLabel}${matchingCrops.length === 1 ? '' : 's'}`}
          </Text>
        </View>

        <View style={styles.grid} onLayout={(event) => setGridWidth(Math.floor(event.nativeEvent.layout.width))}>
          {loading && crops.length === 0 ? <ActivityIndicator color={theme.primary} /> : matchingCrops.map(crop => (
            <CropCard key={crop.key} crop={crop} width={cardWidth} onOpen={onOpen} styles={styles} theme={theme} />
          ))}
          {!loading && matchingCrops.length === 0 && <View>
            <Text style={styles.emptyMessage}>
              {query ? 'No results match your search.' : (emptyMessage ?? 'No plant records yet.')}
            </Text>
            {nextAction && <PressableScale accessibilityRole="button" style={styles.emptyButton} onPress={nextAction.onPress}>
              <Text style={styles.emptyButtonText}>{nextAction.label}</Text>
            </PressableScale>}
          </View>}
        </View>
        {footer}
      </ScrollView>
    </AtmosphericBackground>
  );
}

function CropCard({ crop, width, onOpen, styles, theme }) {
  const cropName = crop.device ? crop.cropName : crop.name;
  const image = (cropName && getCropImage(cropName)) || (crop.imageUrl ? { uri: crop.imageUrl } : undefined);
  const details = [crop.cropName, crop.variety, crop.deviceName, crop.stage, crop.status].filter(Boolean).join(', ');

  return (
    <PressableScale
      testID="plant-log-card"
      accessibilityRole="button"
      accessibilityLabel={`Open ${crop.name}${crop.device ? '' : ' log'}${details ? `, ${details}` : ''}`}
      activeScale={0.99}
      style={[styles.card, { width }]}
      onPress={() => onOpen(crop)}
    >
      <View style={styles.imageFrame}>
        {image ? <SafeImage source={image} style={styles.image} accessible={false} resizeMode="cover" />
          : crop.device && !cropName ? <Cpu size={32} color={theme.textMuted} /> : <Sprout size={32} color={theme.textMuted} />}
        {crop.stage || crop.category ? <View style={styles.imageBadges}>
          {crop.stage ? <Text numberOfLines={1} style={[styles.imageBadge, styles.stage]}>{crop.stage}</Text> : null}
          {crop.category ? <Text numberOfLines={1} style={[styles.imageBadge, styles.category]}>{crop.category}</Text> : null}
        </View> : null}
      </View>
      <View style={styles.cardBody}>
        <View style={styles.cardTitleRow}>
          <Text style={styles.cardTitle} numberOfLines={2}>{crop.name}</Text>
          <ChevronRight size={18} color={theme.primary} />
        </View>
        {crop.cropName || crop.variety || crop.deviceName ? <View style={styles.details}>
          {crop.cropName ? <Text style={styles.variety} numberOfLines={1}>{crop.cropName}</Text> : null}
          {crop.variety ? <Text style={styles.variety} numberOfLines={1}>{crop.variety}</Text> : null}
          {crop.deviceName ? <View style={styles.detailDevice}>
            <MapPin size={13} color={theme.primary} />
            <Text style={styles.device} numberOfLines={1}>{crop.deviceName}</Text>
          </View> : null}
        </View> : null}
        {crop.growingSystem || crop.deviceLabel || crop.status ? <View style={styles.details}>
          {crop.growingSystem ? <View style={styles.tag}>
            <Cpu size={11} color={theme.primary} />
            <Text style={styles.tagText} numberOfLines={1}>{crop.growingSystem}</Text>
          </View> : null}
          {crop.deviceLabel ? <Text style={[styles.status, styles.deviceBadge]} numberOfLines={1}>{crop.deviceLabel}</Text> : null}
          {crop.status ? <Text style={[styles.status, styles.cropStatus]} numberOfLines={1}>{crop.status}</Text> : null}
        </View> : null}
      </View>
    </PressableScale>
  );
}

function makeStyles(theme, compact) {
  const panel = { backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1 };

  return StyleSheet.create({
    screen: { minWidth: 0 },
    content: {
      paddingHorizontal: compact ? spacing.md : spacing.lg,
      paddingTop: compact ? spacing.md : spacing.lg,
      paddingBottom: spacing.xxl,
      gap: spacing.md,
    },
    summary: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    summaryCard: { ...panel, flex: 1, flexBasis: compact ? 0 : 140, minWidth: 0,
      padding: compact ? spacing.sm : 12, borderRadius: borderRadius.md, gap: spacing.xs },
    summaryLabel: { ...typography.label, fontSize: 11, color: theme.textMuted },
    summaryValueRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    summaryValue: { ...typography.h4, fontWeight: '800', flexShrink: 1 },
    summaryDescription: { ...typography.caption, fontSize: 11, color: theme.textSecondary },
    dot: { width: 8, height: 8, borderRadius: borderRadius.full },
    searchCard: { ...panel, borderRadius: borderRadius.xl, padding: spacing.sm, gap: spacing.sm },
    searchBar: {
      flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingLeft: 12, borderRadius: borderRadius.md,
      backgroundColor: theme.surfaceLight, borderColor: theme.border, borderWidth: 1,
    },
    searchInput: { ...typography.bodySmall, color: theme.text, flex: 1, minWidth: 0, minHeight: 44, paddingVertical: 0, paddingHorizontal: spacing.sm },
    clearSearch: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    count: { ...typography.bodySmall, color: theme.textSecondary, fontWeight: '600' },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
    emptyMessage: { ...typography.bodySmall, color: theme.textSecondary, paddingVertical: spacing.sm },
    emptyButton: {
      minHeight: 44, alignSelf: 'flex-start', justifyContent: 'center', paddingHorizontal: spacing.md,
      backgroundColor: theme.action, borderRadius: borderRadius.md,
    },
    emptyButtonText: { ...typography.bodySmall, fontWeight: '700', color: theme.actionText },
    card: { ...panel, borderRadius: borderRadius.xl, overflow: 'hidden', flexShrink: 0, flexGrow: 0 },
    imageFrame: { height: 180, backgroundColor: theme.surfaceLight, alignItems: 'center', justifyContent: 'center' },
    image: { width: '100%', height: '100%' },
    imageBadges: {
      position: 'absolute', top: spacing.sm, left: spacing.sm, right: spacing.sm,
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm,
    },
    imageBadge: {
      ...typography.caption, fontWeight: '800', color: '#FFFFFF', borderRadius: borderRadius.sm,
      paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, flexShrink: 1,
    },
    stage: { backgroundColor: theme.adapt(theme.surfaceLight, theme.successDark), color: theme.adapt(theme.success, '#FFFFFF') },
    category: { backgroundColor: 'rgba(0, 0, 0, 0.68)', marginLeft: 'auto' },
    cardBody: { padding: spacing.md, gap: spacing.sm },
    cardTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    cardTitle: { ...typography.h3, color: theme.text, fontWeight: '800', flexShrink: 1 },
    details: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
    variety: { ...typography.bodySmall, color: theme.textSecondary, fontWeight: '600', maxWidth: '100%' },
    detailDevice: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minWidth: 0, maxWidth: '100%' },
    device: { ...typography.bodySmall, color: theme.primary, fontWeight: '700', flexShrink: 1 },
    tag: { ...panel, backgroundColor: theme.surfaceLight, borderRadius: borderRadius.xs, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, maxWidth: '100%' },
    tagText: { ...typography.caption, color: theme.textSecondary, flexShrink: 1 },
    status: { ...typography.caption, color: theme.textSecondary, flexShrink: 1 },
    deviceBadge: { maxWidth: '100%', textTransform: 'uppercase' },
    cropStatus: { maxWidth: '100%', textTransform: 'capitalize' },
  });
}
