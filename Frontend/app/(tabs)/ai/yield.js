import { useEffect, useRef, useState } from 'react';
import { useIsFocused, useRouter } from 'expo-router';
import { ArrowLeft, Check, ChevronDown, Cpu, Sprout } from 'lucide-react-native';
import { ActivityIndicator, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import SurfaceDialog from '../../../src/components/SurfaceDialog';
import { PageScrollView } from '../../../src/components/layout/PageScrollView';
import { PressableScale } from '../../../src/components/PressableScale';
import { useAccountWorkspace } from '../../../src/components/AccountWorkspace';
import { useWorkspaceDevices } from '../../../src/hooks/useWorkspaceDevices';
import { useWorkspaceTelemetry } from '../../../src/hooks/useWorkspaceTelemetry';
import { freshness } from '../../../src/utils/telemetry';
import { warmAiModel } from '../../../src/services/warmAiModel';
import useSensorData from '../../../src/hooks/useSensorData';
import { captureAuthSession } from '../../../src/services/authHeaders';
import { buildGrowthInput, GROWTH_SENSOR_FIELDS, predictGrowth } from '../../../src/services/growthPrediction';
import { managedSetId } from '../../../src/store/deviceDirectory';
import useAppStore from '../../../src/store/useAppStore';
import { borderRadius, buttonLabelAlignment, spacing, typography, useThemeColors } from '../../../src/theme/theme';
import { buildYieldReadings } from '../../../src/utils/yieldInputs';

const sourceLabels = { device: 'Live reading', target: 'Device target', crop: 'Crop reference', category: 'General reference', entered: 'Entered' };

export default function YieldScreen() {
  const router = useRouter();
  const focused = useIsFocused();
  const workspace = useAccountWorkspace();
  const actorId = useAppStore(state => state.user?.id);
  const uid = workspace?.account.id ?? actorId;
  const { directory, refresh } = useWorkspaceDevices(workspace, focused);
  useEffect(() => { if (focused) warmAiModel('growth'); }, [focused]);
  const devices = directory.uid === uid ? directory.devices : [];
  const [selection, setSelection] = useState(null);
  const [choosing, setChoosing] = useState(false);
  const preferred = selection?.uid === uid ? selection.deviceId : directory.activeDeviceId;
  const device = devices.find(item => item.deviceId === preferred) ?? devices[0];
  const theme = useThemeColors();
  const { width, height, fontScale = 1 } = useWindowDimensions();
  const wide = width >= 1000 && width >= height * 0.9 && width >= 920 * fontScale;
  const roomyGrid = wide && width >= 1200 * fontScale;
  const styles = makeStyles(theme, wide);
  const loading = !device && (!directory.error && (directory.loading || (!workspace && directory.uid !== uid)));

  const dismissPicker = () => setChoosing(false);
  const deviceTrigger = device && (
    <PressableScale accessibilityRole="button" accessibilityLabel="Select device" accessibilityState={{ expanded: choosing }}
      testID="yield-device-trigger" onPress={() => setChoosing(true)} style={[styles.deviceRow, !wide && styles.compactDeviceRow]}>
      <View style={wide && styles.icon}><Cpu size={wide ? 19 : 17} color={theme.accent} /></View>
      <View style={wide ? styles.copy : styles.deviceLabel}>
        <Text numberOfLines={1} style={styles.bold}>
          {wide ? device.name : [device.name, device.activeCrop || 'No active crop'].join(' · ')}
        </Text>
        {wide && <Text numberOfLines={1} style={styles.secondary}>{device.activeCrop || 'No active crop'}</Text>}
      </View>
      <ChevronDown size={17} color={theme.accent} />
    </PressableScale>
  );
  const deviceCard = wide && device && <View style={styles.card} testID="yield-device-card">
    <Text role="heading" aria-level={2} style={styles.heading}>Device</Text>
    {deviceTrigger}
  </View>;

  return <PageScrollView testID="yield-prediction-page" contentContainerStyle={styles.page}>
    <View style={styles.intro}>
      <PressableScale accessibilityRole="button" accessibilityLabel="Back to AI Tools" onPress={() => router.canGoBack() ? router.back() : router.replace('/ai')} style={styles.back}>
        <ArrowLeft size={17} color={theme.accent} /><Text style={styles.link}>AI Tools</Text>
      </PressableScale>
      <Text role="heading" aria-level={1} style={styles.title}>Yield Prediction</Text>
      {wide && <Text style={styles.secondary}>Estimate when your crop may be ready.</Text>}
      {!wide && deviceTrigger}
    </View>
    {!device ? <View style={styles.card}>
      {loading ? <ActivityIndicator accessibilityLabel="Loading devices" color={theme.accent} /> : <>
        <Text accessibilityRole={directory.error ? 'alert' : undefined} style={styles.secondary}>
          {directory.error || 'Pair a device to estimate a harvest.'}
        </Text>
        <Action label={directory.error ? 'Retry device list' : 'Manage devices'} styles={styles}
          onPress={() => directory.error ? refresh() : router.push('/manage-devices')} />
      </>}
    </View> : device.activeCrop ? (
      <YieldEstimate key={`${uid}:${device.deviceId}:${device.ownershipEpoch}:${device.activeCycleId}:${device.activeCrop}`}
        device={device} actorId={actorId} workspace={workspace} focused={focused} styles={styles} theme={theme} deviceCard={deviceCard} wide={wide} roomyGrid={roomyGrid} />
    ) : <View style={styles.workspace}>
      <View style={[styles.card, styles.readingsCard]}>
        <Text role="heading" aria-level={2} style={styles.heading}>Start a crop</Text>
        <Text style={styles.secondary}>Assign a crop to {device.name} to load its growing targets.</Text>
        <Action label="Start a crop" styles={styles} onPress={() => router.push({ pathname: '/plant-start', params: { deviceId: device.deviceId } })} />
      </View>
      {wide && <View style={styles.aside}>{deviceCard}</View>}
    </View>}
    {choosing && device && <SurfaceDialog title="Select device" testID="yield-device-picker" onClose={dismissPicker}>
      {devices.map(item => {
        const selected = device.deviceId === item.deviceId;
        return <PressableScale key={item.deviceId} accessibilityRole="button" accessibilityState={{ selected }}
          style={[styles.option, selected && styles.optionSelected]}
          onPress={() => { setSelection({ uid, deviceId: item.deviceId }); dismissPicker(); }}>
          <View style={styles.icon}><Cpu size={19} color={theme.accent} /></View>
          <View style={styles.copy}>
            <Text style={styles.bold}>{item.name}</Text>
            <Text style={styles.secondary}>{item.activeCrop || 'No active crop'}</Text>
          </View>
          {selected && <Check size={18} color={theme.accent} />}
        </PressableScale>;
      })}
    </SurfaceDialog>}
  </PageScrollView>;
}

function YieldEstimate({ device, actorId, workspace, focused, styles, theme, deviceCard, wide, roomyGrid }) {
  const [edited, setEdited] = useState({});
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const running = useRef(false);
  const ownReadings = useSensorData(workspace ? null : managedSetId(device.deviceId));
  const scoped = useWorkspaceTelemetry(workspace, device.deviceId, focused);
  const readings = workspace ? { current: scoped.current, stale: !scoped.current || freshness(scoped.current).stale } : ownReadings;
  const { values, sources } = buildYieldReadings(GROWTH_SENSOR_FIELDS, device, device.activeCrop, readings, edited);
  const modelFields = GROWTH_SENSOR_FIELDS.filter(field => field.requiredRange);
  const fields = GROWTH_SENSOR_FIELDS.filter(field => field.requiredRange || values[field.key] !== undefined);
  const readingColumns = roomyGrid
    ? (fields.length === 4 || fields.length >= 7 ? styles.fourReadings : styles.threeReadings)
    : undefined;
  const assumed = modelFields.filter(({ key }) => !['device', 'entered'].includes(sources[key])).length;
  const allLive = fields.length > 0 && fields.every(({ key }) => sources[key] === 'device');
  const summary = allLive ? 'All readings are live.' : assumed ? `${assumed} ${assumed === 1 ? 'sensor uses a reference value' : 'sensors use reference values'}.` : 'Required readings are available.';

  async function estimate() {
    const isCurrent = captureAuthSession(actorId);
    if (running.current || !isCurrent()) return;
    setResult(null);
    setError('');
    const payload = buildGrowthInput(device.activeCrop, values);
    if (!payload) { setError('Enter valid temperature, humidity, pH, and TDS readings.'); return; }
    running.current = true;
    setLoading(true);
    try {
      const response = await predictGrowth(payload);
      if (!isCurrent()) return;
      if (response?.success && response.prediction) {
        setResult({ ...response.prediction, local: response.localSimulation === true, assumed,
          inputs: modelFields.map(({ key, label }) => ({ key, label, value: payload[key], source: sourceLabels[sources[key]] })),
        });
      } else setError('Yield prediction is unavailable. Try again in a moment.');
    } catch {
      if (isCurrent()) setError('Yield prediction is unavailable. Try again in a moment.');
    } finally {
      running.current = false;
      if (isCurrent()) setLoading(false);
    }
  }

  const readingsCard = (
    <View style={[styles.card, styles.readingsCard]} testID="yield-readings-card">
      <View style={styles.split}>
        <View style={styles.copy}>
          <Text role="heading" aria-level={2} style={styles.heading}>Sensor readings</Text>
          <Text style={styles.secondary}>{summary}</Text>
        </View>
        <Action compact label={editing ? 'Done' : 'Edit readings'} styles={styles} disabled={loading} onPress={() => setEditing(value => !value)} />
      </View>
      <View style={styles.grid}>
        {fields.map(({ key, label }) => <View key={key} style={[styles.reading, readingColumns]}>
          <Text style={styles.secondary}>{label}</Text>
          {editing ? <TextInput accessibilityLabel={label} keyboardType="numeric" editable={!loading} value={String(values[key] ?? '')}
            onChangeText={value => { setEdited(current => ({ ...current, [key]: value })); setResult(null); setError(''); }} style={styles.input} />
            : <Text style={[styles.value, { color: theme.sensor?.[key] ?? theme.text }]}>{typeof values[key] === 'number' ? Number(values[key].toFixed(2)) : values[key] || '—'}</Text>}
          {!allLive && <Text style={sources[key] === 'device' ? styles.live : styles.secondary}>{sourceLabels[sources[key]]}</Text>}
        </View>)}
      </View>
    </View>
  );
  const estimateCard = (
    <View style={styles.card} testID="yield-estimate-card">
      <View style={styles.split}>
        <View style={styles.icon}><Sprout size={19} color={theme.accent} /></View>
        <Text role="heading" aria-level={2} style={[styles.heading, styles.copy]}>Harvest estimate</Text>
      </View>
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      <Action label={loading ? 'Estimating…' : result ? 'Estimate again' : 'Estimate harvest'} primary styles={styles} onPress={estimate} disabled={loading} />
    </View>
  );
  return <>
    {result && <View style={[styles.card, styles.report]} testID="yield-estimate-result" accessibilityLiveRegion="polite">
      <Text accessibilityRole="header" style={styles.heading}>{result.local ? 'Local harvest estimate' : 'Model harvest estimate'}</Text>
      <Text style={styles.secondary}>{device.activeCrop} · {device.name}</Text>
      <Text style={styles.resultValue}>{result.harvestTime || 'Unavailable'}</Text>
      {!!result.growthStatus && <Text style={styles.bold}>{result.growthStatus}</Text>}
      <Text style={styles.resultBody}>{result.assumed
        ? `This estimate uses ${result.assumed} reference ${result.assumed === 1 ? 'reading' : 'readings'}. Replace those values with measurements and run the estimate again for a result based on your current conditions.`
        : 'This estimate uses the readings below. Compare the range with the plant’s maturity and recent growth before scheduling harvest.'}</Text>
      <View style={styles.reportSection}>
        <Text accessibilityRole="header" style={styles.heading}>Readings used</Text>
        <View style={styles.grid}>
          {result.inputs.map(({ key, label, value, source }) => <View key={key} style={[styles.reading, wide && styles.fourReadings]}>
            <Text style={styles.bold}>{label}</Text>
            <Text style={styles.value}>{value}</Text>
            {!!source && <Text style={styles.secondary}>{source}</Text>}
          </View>)}
        </View>
      </View>
      {!!result.recommendations?.length && <View style={styles.reportSection}>
        <Text accessibilityRole="header" style={styles.heading}>Recommended next steps</Text>
        {result.recommendations.map((item, index) => <Text key={index} style={styles.resultBody}>{item}</Text>)}
      </View>}
    </View>}
    <View style={styles.workspace} testID="yield-workspace">
      {wide ? <>
        {readingsCard}
        <View style={styles.aside} testID="yield-side-column">{estimateCard}{deviceCard}</View>
      </> : <>{estimateCard}{readingsCard}</>}
    </View>
  </>;
}

function Action({ label, onPress, styles, primary, compact, disabled }) {
  return <PressableScale accessibilityRole="button" disabled={disabled} style={[styles.button, primary && styles.primary,
    compact && styles.compact, disabled && styles.disabled]} onPress={onPress}>
    <Text style={[styles.buttonText, primary && styles.primaryText]}>{label}</Text>
  </PressableScale>;
}

const makeStyles = (theme, wide) => StyleSheet.create({
  page: { maxWidth: 1480, paddingTop: spacing.sm, paddingBottom: spacing.lg, gap: spacing.md },
  intro: { gap: spacing.xs },
  back: { alignSelf: 'flex-start', minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  link: { ...typography.bodySmall, color: theme.accent, fontWeight: '700' },
  title: { ...typography.display, ...(!wide && { fontSize: 33, lineHeight: 40 }), color: theme.text },
  heading: { ...typography.h3, color: theme.text },
  secondary: { ...typography.bodySmall, color: theme.textSecondary },
  bold: { ...typography.body, color: theme.text, fontWeight: '700' },
  copy: { flex: 1, minWidth: 0, gap: spacing.xs },
  card: { backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border, borderRadius: borderRadius.xl, padding: spacing.md, gap: spacing.md },
  deviceRow: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderWidth: 1, borderColor: theme.border, borderRadius: borderRadius.lg, backgroundColor: theme.surfaceLight, padding: spacing.sm },
  compactDeviceRow: { alignSelf: 'flex-start', minHeight: 44, maxWidth: '100%', paddingVertical: spacing.xs },
  deviceLabel: { minWidth: 0, flexShrink: 1 },
  icon: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: borderRadius.md, backgroundColor: theme.activeTint },
  option: { minHeight: 56, flexDirection: 'row', alignItems: 'center', padding: spacing.sm, gap: spacing.sm, borderWidth: 1, borderColor: theme.border, borderRadius: borderRadius.md },
  optionSelected: { borderColor: theme.primary, backgroundColor: theme.activeTint },
  workspace: { flexDirection: wide ? 'row' : 'column', gap: spacing.md, alignItems: wide ? 'flex-start' : 'stretch' },
  readingsCard: wide ? { flex: 1.6, minWidth: 0 } : undefined,
  aside: { width: '34%', maxWidth: 420, minWidth: 268, gap: spacing.md },
  split: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  reading: { flexGrow: 1, flexBasis: '46%', minWidth: 0, padding: spacing.sm, gap: spacing.xs,
    backgroundColor: theme.surfaceLight, borderWidth: 1, borderColor: theme.border, borderRadius: borderRadius.md },
  threeReadings: { flexBasis: '30%' },
  fourReadings: { flexBasis: '22%' },
  value: { ...typography.h3, color: theme.text },
  live: { ...typography.bodySmall, color: theme.success },
  input: { ...typography.body, minHeight: 44, color: theme.text, backgroundColor: theme.surface, paddingHorizontal: spacing.sm, borderWidth: 1, borderColor: theme.borderStrong, borderRadius: borderRadius.sm },
  button: { minHeight: 44, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: theme.borderStrong, borderRadius: borderRadius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  compact: { paddingHorizontal: spacing.sm, flexShrink: 1 },
  primary: { backgroundColor: theme.primary, borderColor: theme.primary },
  buttonText: { ...typography.bodySmall, ...buttonLabelAlignment, color: theme.accent, fontWeight: '700' },
  primaryText: { color: theme.adapt('#111914', '#FFFFFF') },
  disabled: { opacity: 0.5 },
  resultValue: { ...typography.h2, color: theme.accent },
  report: { padding: wide ? spacing.xl : spacing.md },
  reportSection: { gap: spacing.md, borderTopWidth: 1, borderTopColor: theme.border, paddingTop: spacing.md },
  resultBody: { ...typography.body, color: theme.text, lineHeight: 24 },
  error: { ...typography.bodySmall, color: theme.danger },
});
