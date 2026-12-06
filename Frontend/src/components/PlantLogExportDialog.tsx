import { useId, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { Archive, CalendarDays, Download, FileJson, FileSpreadsheet } from 'lucide-react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { borderRadius, buttonLabelAlignment, spacing, typography, useThemeColors } from '../theme/theme';
import { PressableScale } from './PressableScale';

const formats = [
  { value: 'csv', label: 'CSV', detail: 'Spreadsheet', Icon: FileSpreadsheet },
  { value: 'json', label: 'JSON', detail: 'Structured records', Icon: FileJson },
  { value: 'zip', label: 'ZIP', detail: 'CSV and photos', Icon: Archive },
] as const;

const scopes = [
  { value: 'current', label: 'Current view' },
  { value: 'all', label: 'All available dates' },
  { value: 'custom', label: 'Custom dates' },
] as const;

type Format = (typeof formats)[number]['value'];
type Scope = (typeof scopes)[number]['value'];
type DateRange = { from: string; to: string };
type Props = {
  cropName: string;
  dates: readonly string[];
  currentDates: readonly string[];
  onClose: () => void;
  onExport: (selection: DateRange & { format: Format }) => Promise<void>;
};

const shortDate = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const dateLabel = (day: string) => shortDate.format(new Date(`${day}T00:00:00Z`));

function isDateKey(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

function rangeOf(days: readonly string[]): DateRange {
  return { from: days[0] ?? '', to: days.at(-1) ?? '' };
}

export function PlantLogExportDialog({ cropName, dates, currentDates, onClose, onExport }: Props) {
  const theme = useThemeColors();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const { width } = useWindowDimensions();
  const narrow = width < 440;
  const styles = createStyles(theme, narrow);
  const titleId = useId();
  const initialFocus = useRef<ComponentRef<typeof View>>(null);
  const pending = useRef(false);
  const available = [...new Set(dates.filter(isDateKey))].sort();
  const currentDayKeys = new Set(currentDates);
  const current = available.filter(day => currentDayKeys.has(day));
  const allRange = rangeOf(available);
  const currentRange = rangeOf(current);
  const defaultScope = current.length > 0 ? 'current' : 'all';
  const [scope, setScope] = useState<Scope>(defaultScope);
  const [custom, setCustom] = useState(() => current.length > 0 ? currentRange : allRange);
  const [format, setFormat] = useState<Format>('csv');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');

  const range = scope === 'custom' ? custom : scope === 'current' ? currentRange : allRange;
  const validDays = isDateKey(range.from) && isDateKey(range.to);
  const count = validDays ? available.filter(day => day >= range.from && day <= range.to).length : 0;
  const rangeError = !available.length ? 'There are no saved logs to export.'
    : !validDays ? 'Enter a valid start and end date.'
      : range.from > range.to ? 'The end date must be on or after the start date.'
        : !count ? 'No logs were saved in this date range.' : '';
  const disabled = exporting || Boolean(rangeError);
  const dateSummary = !rangeError && (range.from === range.to ? dateLabel(range.from) : `${dateLabel(range.from)} – ${dateLabel(range.to)}`);

  function cancel() {
    if (!pending.current) onClose();
  }

  async function exportLogs() {
    if (disabled || pending.current) return;
    pending.current = true;
    setExporting(true);
    setExportError('');
    try {
      await onExport({ format, ...range });
    } catch (failure) {
      setExportError(failure instanceof Error && failure.message ? failure.message : 'Couldn’t export your logs. Try again.');
      return;
    } finally {
      pending.current = false;
      setExporting(false);
    }
    onClose();
  }

  function dateField(key: keyof DateRange, label: string) {
    const onChange = (value: string) => {
      setCustom(previous => ({ ...previous, [key]: value }));
      setExportError('');
    };
    return <View style={styles.dateField}>
      <Text style={styles.controlLabel}>{label}</Text>
      {Platform.OS === 'web' ? <input
        type="date" aria-label={label} value={custom[key]} onChange={event => onChange(event.currentTarget.value)}
        disabled={exporting} style={{
          boxSizing: 'border-box', minWidth: 0, width: '100%', minHeight: 44, padding: '8px 10px', borderRadius: borderRadius.md,
          border: `1px solid ${theme.borderStrong}`, color: theme.text, backgroundColor: theme.surfaceLight,
          font: 'inherit', colorScheme: theme.isDarkMode ? 'dark' : 'light',
        }}
      /> : <TextInput accessibilityLabel={label} style={styles.dateInput} value={custom[key]} onChangeText={onChange}
        autoCapitalize="none" autoCorrect={false} editable={!exporting} maxLength={10}
        placeholder="YYYY-MM-DD" placeholderTextColor={theme.textMuted} />}
    </View>;
  }

  return (
    <Modal visible transparent animationType={reducedMotion ? 'none' : 'fade'} aria-labelledby={titleId}
      statusBarTranslucent navigationBarTranslucent onRequestClose={cancel}
      onShow={Platform.OS === 'web' ? () => initialFocus.current?.focus?.() : undefined}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[styles.overlay, {
        paddingTop: Math.max(spacing.sm, insets.top), paddingBottom: Math.max(spacing.sm, insets.bottom),
        paddingLeft: Math.max(spacing.sm, insets.left), paddingRight: Math.max(spacing.sm, insets.right),
      }]}>
        <View accessibilityViewIsModal onAccessibilityEscape={cancel} testID="plant-log-export-dialog" style={styles.dialog}>
          <View style={styles.header}>
            <View style={styles.headerIcon} aria-hidden><Download size={21} color={theme.accent} /></View>
            <View style={styles.headerCopy}>
              <Text nativeID={titleId} accessibilityRole="header" style={styles.title}>Export plant logs</Text>
              <Text style={styles.secondary}>{cropName}</Text>
            </View>
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content} style={styles.scroll}>
            <View style={styles.section} role="radiogroup" accessibilityLabel="Date range">
              <Text style={styles.sectionLabel}>Date range</Text>
              <View style={styles.choiceRow}>
                {scopes.map(item => {
                  const selected = scope === item.value;
                  return <PressableScale key={item.value} ref={item.value === defaultScope ? initialFocus : undefined}
                    accessibilityRole="radio" aria-checked={selected} disabled={exporting || (item.value === 'current' && !current.length)}
                    onPress={() => { setScope(item.value); setExportError(''); }}
                    style={[styles.choice, selected && styles.selected, item.value === 'current' && !current.length && styles.unavailable]}>
                    <Text style={[styles.choiceLabel, selected && styles.selectedLabel]}>{item.label}</Text>
                  </PressableScale>;
                })}
              </View>
            </View>

            {scope === 'custom' && <View style={styles.dateRow}>
              {dateField('from', 'Start date')}
              {dateField('to', 'End date')}
            </View>}

            <View style={styles.summary}>
              <CalendarDays size={16} color={theme.accent} aria-hidden />
              {rangeError ? <Text accessibilityLiveRegion="polite" style={styles.error}>{rangeError}</Text>
                : <Text accessibilityLiveRegion="polite" style={styles.secondary}>{dateSummary} · {count} {count === 1 ? 'saved day' : 'saved days'}</Text>}
            </View>

            <View style={styles.section} role="radiogroup" accessibilityLabel="File format">
              <Text style={styles.sectionLabel}>File format</Text>
              <View style={styles.choiceRow}>
                {formats.map(({ value, label, detail, Icon }) => {
                  const selected = value === format;
                  return <PressableScale key={value} accessibilityRole="radio" aria-checked={selected}
                    accessibilityLabel={`${label}, ${detail}`} disabled={exporting}
                    onPress={() => { setFormat(value); setExportError(''); }}
                    style={[styles.choice, styles.format, selected && styles.selected]}>
                    <Icon size={18} color={selected ? theme.accent : theme.textSecondary} aria-hidden />
                    <Text style={[styles.choiceLabel, selected && styles.selectedLabel]}>{label}</Text>
                    <Text style={styles.formatDetail}>{detail}</Text>
                  </PressableScale>;
                })}
              </View>
            </View>
          </ScrollView>

          <View style={styles.footer}>
            {!!exportError && <Text accessibilityRole="alert" style={[styles.error, styles.exportError]}>{exportError}</Text>}
            <View style={styles.buttonRow}>
              <PressableScale accessibilityRole="button" disabled={exporting} onPress={cancel}
                style={[styles.button, styles.cancel, exporting && styles.unavailable]}>
                <Text style={styles.cancelLabel}>Cancel</Text>
              </PressableScale>
              <PressableScale accessibilityRole="button" accessibilityState={{ busy: exporting }} disabled={disabled}
                onPress={exportLogs} style={[styles.button, styles.exportButton, disabled && styles.unavailable]}>
                {exporting ? <ActivityIndicator size="small" color={theme.actionText} /> : <Download size={16} color={theme.actionText} aria-hidden />}
                <Text style={styles.exportLabel}>{exporting ? 'Exporting…' : 'Export'}</Text>
              </PressableScale>
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const createStyles = (theme: ReturnType<typeof useThemeColors>, narrow: boolean) => StyleSheet.create({
  overlay: { flex: 1, backgroundColor: theme.overlay, alignItems: 'center', justifyContent: 'center' },
  dialog: { width: '100%', maxWidth: 500, maxHeight: '100%', borderWidth: 1, borderColor: theme.border,
    borderRadius: borderRadius.xl, backgroundColor: theme.surface, overflow: 'hidden' },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: narrow ? spacing.md : spacing.lg,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.border },
  headerIcon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: borderRadius.md, backgroundColor: theme.surfaceLight },
  headerCopy: { flex: 1, minWidth: 0, gap: 2 },
  title: { ...typography.h2, color: theme.text },
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { padding: narrow ? spacing.md : spacing.lg, gap: spacing.md },
  section: { gap: spacing.sm },
  sectionLabel: { ...typography.body, fontWeight: '700', color: theme.text },
  choiceRow: { flexDirection: 'row', gap: spacing.xs },
  choice: { flex: 1, minWidth: 0, minHeight: 46, paddingVertical: spacing.sm, paddingHorizontal: spacing.xs,
    justifyContent: 'center', alignItems: 'center', borderRadius: borderRadius.md, borderWidth: 1, borderColor: theme.border,
    backgroundColor: theme.surfaceLight },
  selected: { borderColor: theme.accent, backgroundColor: theme.activeTint },
  choiceLabel: { ...typography.bodySmall, fontWeight: '700', textAlign: 'center', color: theme.text },
  selectedLabel: { color: theme.accent },
  format: { minHeight: 86, gap: 3 },
  formatDetail: { ...typography.caption, textAlign: 'center', color: theme.textSecondary },
  dateRow: { flexDirection: narrow ? 'column' : 'row', gap: spacing.sm },
  dateField: { flex: narrow ? undefined : 1, minWidth: 0, gap: spacing.xs },
  controlLabel: { ...typography.bodySmall, fontWeight: '600', color: theme.text },
  dateInput: { ...typography.body, minHeight: 44, paddingHorizontal: spacing.sm, color: theme.text,
    backgroundColor: theme.surfaceLight, borderRadius: borderRadius.md, borderWidth: 1, borderColor: theme.borderStrong },
  summary: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  secondary: { ...typography.bodySmall, flexShrink: 1, color: theme.textSecondary },
  error: { ...typography.bodySmall, flexShrink: 1, color: theme.danger },
  exportError: { textAlign: 'center', maxHeight: 96 },
  footer: { padding: narrow ? spacing.md : spacing.lg, gap: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border },
  buttonRow: { flexDirection: 'row', gap: spacing.sm, width: '100%', maxWidth: 340, alignSelf: 'center' },
  button: { flex: 1, minWidth: 0, minHeight: 46, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs, borderRadius: borderRadius.md, borderWidth: 1 },
  cancel: { backgroundColor: theme.surfaceLight, borderColor: theme.border },
  cancelLabel: { ...typography.bodySmall, ...buttonLabelAlignment, fontWeight: '700', flexShrink: 1, color: theme.text },
  exportButton: { backgroundColor: theme.action, borderColor: theme.action },
  exportLabel: { ...typography.bodySmall, ...buttonLabelAlignment, fontWeight: '700', flexShrink: 1, color: theme.actionText },
  unavailable: { opacity: 0.5 },
});
