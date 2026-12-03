import { Image, Platform, StyleSheet, Text, View } from 'react-native';
import { ArrowRight, Plus, Smartphone, Sprout } from 'lucide-react-native';
import { getCropImage } from '../utils/cropImages';
import { isDeviceTransportAvailable } from '../services/deviceTransport';
import { borderRadius, spacing, typography, useThemeColors } from '../theme/theme';
import { PressableScale } from './PressableScale';

const cropPhoto = getCropImage('Fenugreek (Methi)');
const webSteps = ['Open the HyGrow mobile app', 'Go to Manage devices', 'Select your HyGrow board'];
const pairingSteps = ['Open Manage devices', 'Hold BOOT for 3 seconds, then release', 'Select your HyGrow board'];

export function DashboardDeviceSetup({ wide, compact, onAddDevice }) {
  const theme = useThemeColors();
  const styles = createStyles(theme, wide, compact);
  const web = Platform.OS === 'web';
  const needsMobileApp = web && !isDeviceTransportAvailable();
  const steps = needsMobileApp ? webSteps : pairingSteps;
  const buttonText = theme.adapt('#171717', '#FFFFFF');

  return <View style={styles.wrapper} testID="dashboard-device-setup">
    <View style={styles.card}>
      <View style={styles.hero}>
        <View style={styles.copy}>
          <Text role="heading" aria-level={2} style={styles.title}>Add your first device</Text>
          <Text style={styles.description}>Connect a HyGrow device to see sensor readings and track your plants.</Text>
          <PressableScale accessibilityRole="button" onPress={onAddDevice} style={styles.addButton}>
            <Plus size={20} color={buttonText} />
            <Text style={[styles.addLabel, { color: buttonText }]}>Add a device</Text>
          </PressableScale>
          {needsMobileApp && <View style={styles.pairingNote}>
            <Smartphone size={16} color={theme.primary} />
            <Text style={styles.noteText}>You’ll finish pairing in the mobile app.</Text>
          </View>}
        </View>
        <View aria-hidden style={styles.illustration} testID="dashboard-setup-illustration">
          <View style={styles.cropFrame}>
            <Image source={cropPhoto} resizeMode="cover" style={styles.cropPhoto} />
          </View>
          <View style={styles.cropBadge}>
            <Sprout size={26} color={theme.primary} />
            <View style={styles.plusBadge}><Plus size={13} color={buttonText} /></View>
          </View>
        </View>
      </View>
      <View style={styles.instructions}>
        <Text role="heading" aria-level={3} style={styles.stepsHeading}>How to connect</Text>
        <View style={styles.steps}>
          {steps.map((step, index) => <View key={step} style={styles.step} testID="dashboard-setup-step">
            <View style={styles.stepNumber}><Text style={styles.stepNumberText}>{index + 1}</Text></View>
            <Text style={styles.stepText}>{step}</Text>
            {wide && index < steps.length - 1 && <ArrowRight size={17} color={theme.textMuted} />}
          </View>)}
        </View>
      </View>
    </View>
    <Text style={styles.footer}>Your dashboard will update once a device is connected.</Text>
  </View>;
}

const createStyles = (theme, wide, compact) => StyleSheet.create({
  wrapper: { width: '100%', maxWidth: 1160, alignSelf: 'center', gap: spacing.md },
  card: { padding: compact ? spacing.md : spacing.xl, gap: spacing.lg, backgroundColor: theme.surface,
    borderWidth: 1, borderColor: theme.border, borderRadius: borderRadius.xl },
  hero: { flexDirection: wide ? 'row' : 'column', alignItems: wide ? 'center' : 'stretch', gap: wide ? spacing.xl : spacing.lg },
  copy: { ...(wide && { flex: 1 }), minWidth: 0, gap: spacing.md },
  title: { ...typography.display, fontSize: compact ? 28 : 36, lineHeight: compact ? 34 : 42, color: theme.text },
  description: { ...typography.body, maxWidth: 420, color: theme.textSecondary },
  addButton: { minHeight: 48, alignSelf: compact ? 'stretch' : 'flex-start', borderRadius: borderRadius.md, backgroundColor: theme.primary,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  addLabel: { ...typography.body, fontWeight: '700' },
  pairingNote: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  noteText: { ...typography.bodySmall, color: theme.textSecondary, flexShrink: 1 },
  illustration: { width: wide ? '37%' : '100%', maxWidth: 318, height: compact ? 138 : wide ? 224 : 182,
    alignSelf: 'center', position: 'relative', padding: spacing.sm, backgroundColor: theme.activeTint, borderRadius: borderRadius.xxl },
  cropFrame: { flex: 1, borderRadius: borderRadius.xl, overflow: 'hidden' },
  cropPhoto: { width: '100%', height: '100%' },
  cropBadge: { position: 'absolute', top: spacing.md, right: spacing.md, width: 54, height: 54,
    alignItems: 'center', justifyContent: 'center', borderRadius: borderRadius.lg, backgroundColor: theme.surface,
    borderColor: theme.border, borderWidth: 1 },
  plusBadge: { position: 'absolute', right: -4, bottom: -4, width: 23, height: 23, borderRadius: borderRadius.full,
    alignItems: 'center', justifyContent: 'center', backgroundColor: theme.primary },
  instructions: { gap: spacing.md, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: theme.border },
  stepsHeading: { ...typography.h3, color: theme.text },
  steps: { flexDirection: wide ? 'row' : 'column', gap: spacing.md },
  step: { ...(wide && { flex: 1 }), flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minWidth: 0 },
  stepNumber: { width: 30, height: 30, flexShrink: 0, alignItems: 'center', justifyContent: 'center',
    borderRadius: borderRadius.full, backgroundColor: theme.activeTint },
  stepNumberText: { ...typography.bodySmall, color: theme.primary, fontWeight: '700' },
  stepText: { ...typography.bodySmall, color: theme.text, flex: 1 },
  footer: { ...typography.bodySmall, color: theme.textSecondary, textAlign: 'center' },
});
