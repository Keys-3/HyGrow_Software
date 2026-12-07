import { useMemo, useState } from 'react';
import { ChevronRight, Cpu, Plus, Search, Sprout, X } from 'lucide-react-native';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';

import { PressableScale } from './PressableScale';
import SafeImage from './SafeImage';
import { borderRadius, spacing, typography, useThemeColors } from '../theme/theme';
import { getCropImage } from '../utils/cropImages';

const cardGap = 16;
const cardMaximum = 336;
const minimumColumn = 264;

function summaryItem({ label, value }) {
  const noun = label.toLowerCase();
  return value + ' ' + (Number(value) === 1 ? noun.replace(/s$/, '') : noun);
}

export default function PlantLogsCatalog({
  crops, summary = [], telemetry, onOpen, onManageCrop, loading, emptyMessage, emptyAction, addDeviceAction, footer,
}) {
  const theme = useThemeColors();
  const { width } = useWindowDimensions();
  const compact = width < 768;
  const styles = useMemo(() => makeStyles(theme, compact), [theme, compact]);
  const [search, setSearch] = useState('');
  const [gridWidth, setGridWidth] = useState(0);
  const hasDevices = crops.some(crop => crop.device);
  const searchLabel = hasDevices ? 'Search devices and crops' : 'Search crops';
  const query = search.trim().toLocaleLowerCase();
  const matchingCrops = query ? crops.filter(crop => [
    crop.name, crop.cropName, crop.variety, crop.category, crop.growingSystem, crop.deviceName, crop.stage, crop.status,
  ].some(value => typeof value === 'string' && value.toLocaleLowerCase().includes(query))) : crops;
  const columns = Math.max(1, Math.min(3, matchingCrops.length, Math.floor((gridWidth + cardGap) / (minimumColumn + cardGap))));
  const measuredCardWidth = gridWidth ? (gridWidth - (columns - 1) * cardGap) / columns : cardMaximum;
  const cardWidth = compact ? '100%' : Math.min(cardMaximum, measuredCardWidth);
  const nextAction = query ? { label: 'Clear search', onPress: () => setSearch('') } : emptyAction;

  return (
    <ScrollView testID="plant-logs-catalog" style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.headingRow}>
        <View style={styles.header}>
          <Text accessibilityRole="header" style={styles.title}>Plant logs</Text>
          {telemetry && <View style={styles.telemetry} accessibilityLiveRegion="polite">
            <View style={[styles.dot, { backgroundColor: telemetry.live ? theme.successDark : theme.textMuted }]} />
            <Text style={telemetry.live ? styles.liveText : styles.secondary}>{telemetry.label}</Text>
          </View>}
        </View>
        {addDeviceAction && <PressableScale accessibilityRole="button" onPress={addDeviceAction} style={[styles.inlineAction, styles.keepAction]}>
          <Plus size={16} color={theme.accent} /><Text style={styles.link}>Add device</Text>
        </PressableScale>}
      </View>
      {!!summary.length && <Text style={styles.summary}>{summary.map(summaryItem).join('  ·  ')}</Text>}
      {!!crops.length && <View style={styles.searchBar}>
        <Search size={18} color={theme.textMuted} />
        <TextInput style={styles.searchInput} accessibilityLabel={searchLabel} placeholder={searchLabel}
          placeholderTextColor={theme.textMuted} returnKeyType="search" value={search} onChangeText={setSearch} />
        {search ? <PressableScale style={styles.clearSearch} accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => setSearch('')}>
          <X size={17} color={theme.textMuted} />
        </PressableScale> : null}
      </View>}
      <View testID="plant-logs-divider" style={styles.divider} />
      {query ? <Text accessibilityLiveRegion="polite" style={styles.secondary}>
        {matchingCrops.length} {matchingCrops.length === 1 ? 'result' : 'results'}
      </Text> : null}

      <View style={styles.grid} onLayout={event => setGridWidth(Math.floor(event.nativeEvent.layout.width))}>
        {loading && !crops.length ? <ActivityIndicator accessibilityLabel="Loading plant records" color={theme.accent} />
          : matchingCrops.map(crop => <CropCard key={crop.key} crop={crop} width={cardWidth}
            onOpen={onOpen} onManageCrop={onManageCrop} styles={styles} theme={theme} />)}
        {!loading && !matchingCrops.length && <View style={styles.empty} {...(Platform.OS === 'web' && { dataSet: { hygrowPanel: 'true' } })}>
          <Text style={styles.secondary}>{query ? 'No results match your search.' : (emptyMessage ?? 'No plant records yet.')}</Text>
          {nextAction && <PressableScale accessibilityRole="button" style={styles.emptyButton} onPress={nextAction.onPress}>
            <Text style={styles.emptyButtonText}>{nextAction.label}</Text>
          </PressableScale>}
        </View>}
      </View>
      {footer}
    </ScrollView>
  );
}

function CropCard({ crop, width, onOpen, onManageCrop, styles, theme }) {
  const cropName = crop.device ? crop.cropName : crop.name;
  const image = (cropName && getCropImage(cropName)) || (crop.imageUrl ? { uri: crop.imageUrl } : undefined);
  const unassigned = Boolean(crop.device && !crop.device.activeCycleId);
  const manage = crop.device && onManageCrop ? () => onManageCrop(crop.device) : undefined;
  const details = [crop.cropName, crop.variety, crop.deviceName, crop.stage, crop.status].filter(Boolean).join(', ');

  return <View style={[styles.card, { width }]} {...(Platform.OS === 'web' && { dataSet: { hygrowPanel: 'true' } })}>
    <PressableScale testID="plant-log-card" accessibilityRole="button" activeScale={0.99}
      accessibilityLabel={'Open ' + crop.name + (details ? ', ' + details : '')}
      onPress={() => onOpen?.(crop)}>
      {unassigned ? null : <View style={styles.imageFrame}>
        {image ? <SafeImage source={image} style={styles.image} accessible={false} resizeMode="cover" />
          : <Sprout size={32} color={theme.textMuted} />}
        {crop.stage ? <Text accessibilityLabel={crop.stage + ', estimated'} style={styles.stage}>{crop.stage}</Text> : null}
      </View>}
      <View style={styles.cardBody}>
        <View style={styles.cardTitleRow}>
          {unassigned && <Cpu size={20} color={theme.accent} />}
          <Text style={styles.cardTitle} numberOfLines={2}>{crop.name}</Text>
          <ChevronRight size={19} color={theme.accent} />
        </View>
        {crop.cropName || crop.variety || crop.deviceName ? <Text style={styles.secondary} numberOfLines={2}>
          {[crop.cropName, crop.variety, crop.deviceName].filter(Boolean).join(' · ')}
        </Text> : null}
      </View>
    </PressableScale>
    {(crop.status || manage) && <View style={styles.cardFooter}>
      {crop.status ? <Text style={[styles.secondary, styles.cardStatus]}>{crop.status}</Text> : null}
      {manage && <PressableScale accessibilityRole="button" accessibilityLabel={(unassigned ? 'Choose crop for ' : 'Change crop on ') + crop.name}
        style={[styles.inlineAction, styles.keepAction]} onPress={manage}>
        <Text style={styles.link}>{unassigned ? 'Choose crop' : 'Change crop'}</Text>
      </PressableScale>}
    </View>}
  </View>;
}

function makeStyles(theme, compact) {
  const panel = { backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1 };
  const inset = 16;

  return StyleSheet.create({
    screen: { minWidth: 0 },
    content: {
      paddingHorizontal: compact ? 16 : 32, paddingTop: compact ? 20 : 32,
      paddingBottom: spacing.xxl, gap: spacing.md,
    },
    headingRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    header: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: compact ? spacing.sm : spacing.md },
    title: { color: theme.text, fontSize: compact ? 36 : 52, lineHeight: compact ? 43 : 60, fontWeight: '700',
      fontFamily: Platform.select({ web: 'Fraunces, Georgia, serif', ios: 'Georgia', android: 'serif' }) },
    telemetry: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm },
    dot: { width: 8, height: 8, borderRadius: 4, alignSelf: 'center' },
    liveText: { ...typography.bodySmall, color: theme.successDark, fontWeight: '700' },
    summary: { ...typography.body, color: theme.textSecondary },
    secondary: { ...typography.bodySmall, color: theme.textSecondary },
    searchBar: { width: '100%', maxWidth: compact ? undefined : 450, minHeight: 46, flexDirection: 'row', alignItems: 'center',
      paddingLeft: 12, borderRadius: borderRadius.full, borderColor: theme.borderStrong, borderWidth: 1 },
    searchInput: { ...typography.bodySmall, color: theme.text, minWidth: 0, flex: 1, minHeight: 44, paddingVertical: 0, paddingHorizontal: 12 },
    clearSearch: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    divider: { height: StyleSheet.hairlineWidth, backgroundColor: theme.borderStrong },
    grid: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: cardGap },
    empty: { alignItems: 'flex-start', gap: spacing.md },
    emptyButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.md,
      backgroundColor: theme.action, borderRadius: borderRadius.md },
    emptyButtonText: { ...typography.bodySmall, fontWeight: '700', color: theme.actionText },
    card: { ...panel, borderRadius: borderRadius.xl, overflow: 'hidden', flexShrink: 0 },
    imageFrame: { width: '100%', aspectRatio: 2, maxHeight: compact ? 208 : undefined, backgroundColor: theme.surfaceLight, alignItems: 'center', justifyContent: 'center' },
    image: { width: '100%', height: '100%' },
    stage: { ...typography.caption, position: 'absolute', top: 10, left: 10, color: theme.adapt(theme.accent, '#FFFFFF'),
      backgroundColor: theme.adapt('#303030', '#005748'), fontWeight: '800', borderRadius: borderRadius.sm, paddingHorizontal: 9, paddingVertical: 5 },
    cardBody: { padding: inset, paddingBottom: 7, gap: 7 },
    cardTitleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    cardTitle: { ...typography.h3, color: theme.text, fontWeight: '800', flex: 1, minWidth: 0 },
    cardFooter: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs,
      paddingLeft: inset, paddingRight: inset - 4, paddingBottom: 5, minHeight: 42 },
    cardStatus: { flex: 1, minWidth: 0 },
    inlineAction: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 44, paddingHorizontal: 4 },
    keepAction: { flexShrink: 0, marginLeft: 'auto' },
    link: { ...typography.bodySmall, color: theme.accent, fontWeight: '700' },
  });
}
