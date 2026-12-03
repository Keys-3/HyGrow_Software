import { Animated, Image, Platform, StyleSheet, Text, View } from 'react-native';
import { Plus, Smartphone, Sprout } from 'lucide-react-native';
import { useIllustrationProgress } from '../hooks/useIllustrationProgress';
import { getCropImage } from '../utils/cropImages';
import { isDeviceTransportAvailable } from '../services/deviceTransport';
import { borderRadius, spacing, typography, useThemeColors } from '../theme/theme';
import { PressableScale } from './PressableScale';

const cropPhoto = getCropImage('Fenugreek (Methi)');
const appSteps = [
  ['Open the HyGrow app', 'Sign in with the same account.'],
  ['Open Manage devices', 'Find it under Settings. The app will look for nearby boards.'],
  ['Select your board', 'Hold BOOT for 3 seconds, then release. Select your board when it appears.'],
];

export function DashboardDeviceSetup({ wide, compact, windowHeight, onAddDevice }) {
  const theme = useThemeColors();
  const leafMotion = useIllustrationProgress({ duration: 2600 });
  const imageHeight = compact ? Math.min(160, Math.max(108, windowHeight * 0.18))
    : Math.min(440, Math.max(216, windowHeight - (wide ? 410 : 605)));
  const styles = createStyles(theme, wide, compact, imageHeight);
  const web = Platform.OS === 'web';
  const needsMobileApp = web && !isDeviceTransportAvailable();
  const steps = needsMobileApp ? appSteps : [
    ['Open Manage devices', web ? 'Keep your HyGrow powered on and nearby.' : 'The app will look for nearby boards.'],
    ['Prepare your board', 'Hold BOOT for 3 seconds, then release.'],
    ['Select your board', web ? 'Click Add device and choose your board in the Bluetooth picker.' : 'Choose it from the devices found nearby.'],
  ];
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
            <Animated.View testID="dashboard-setup-sprout" style={{
              transform: [{ rotate: leafMotion.interpolate({
                inputRange: [0, 0.22, 0.48, 0.72, 1], outputRange: ['0deg', '-8deg', '6deg', '-3deg', '0deg'],
              }) }],
            }}>
              <Sprout size={26} color={theme.primary} />
            </Animated.View>
            <View style={styles.plusBadge}><Plus size={13} color={buttonText} /></View>
          </View>
        </View>
      </View>
      <View style={styles.instructions}>
        <Text role="heading" aria-level={3} style={styles.stepsHeading}>How to connect</Text>
        <View style={styles.steps}>
          {steps.map(([title, detail], index) => <View key={title} style={styles.step} testID="dashboard-setup-step">
            <View style={styles.stepNumber}><Text style={styles.stepNumberText}>{index + 1}</Text></View>
            <View style={styles.stepCopy}>
              <Text style={styles.stepTitle}>{title}</Text>
              <Text style={styles.stepDetail}>{detail}</Text>
            </View>
          </View>)}
        </View>
      </View>
    </View>
  </View>;
}

const createStyles = (theme, wide, compact, imageHeight) => StyleSheet.create({
  wrapper: { width: '100%' },
  card: { padding: compact ? spacing.md : spacing.xl, gap: compact ? spacing.lg : spacing.xl, backgroundColor: theme.surface,
    borderWidth: 1, borderColor: theme.border, borderRadius: borderRadius.xl },
  hero: { flexDirection: wide ? 'row' : 'column', alignItems: wide ? 'center' : 'stretch', gap: wide ? spacing.xl : spacing.lg },
  copy: { ...(wide && { flex: 1, paddingStart: spacing.md }), minWidth: 0, gap: spacing.md },
  title: { ...typography.display, fontSize: compact ? 28 : wide ? 42 : 36, lineHeight: compact ? 34 : wide ? 50 : 42, color: theme.text },
  description: { ...typography.body, maxWidth: 420, color: theme.textSecondary },
  addButton: { minHeight: 48, alignSelf: compact ? 'stretch' : 'flex-start', borderRadius: borderRadius.md, backgroundColor: theme.primary,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  addLabel: { ...typography.body, fontWeight: '700' },
  pairingNote: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  noteText: { ...typography.bodySmall, color: theme.textSecondary, flexShrink: 1 },
  illustration: { width: wide ? '47%' : '100%', height: imageHeight, alignSelf: 'center', position: 'relative' },
  cropFrame: { flex: 1, borderRadius: borderRadius.lg, overflow: 'hidden', backgroundColor: theme.activeTint },
  cropPhoto: { width: '100%', height: '100%' },
  cropBadge: { position: 'absolute', top: spacing.md, right: spacing.md, width: 54, height: 54,
    alignItems: 'center', justifyContent: 'center', borderRadius: borderRadius.lg, backgroundColor: theme.surface,
    borderColor: theme.border, borderWidth: 1 },
  plusBadge: { position: 'absolute', right: -4, bottom: -4, width: 23, height: 23, borderRadius: borderRadius.full,
    alignItems: 'center', justifyContent: 'center', backgroundColor: theme.primary },
  instructions: { gap: spacing.md, paddingTop: spacing.lg, borderTopWidth: 1, borderTopColor: theme.border },
  stepsHeading: { ...typography.h3, color: theme.text },
  steps: { flexDirection: compact ? 'column' : 'row', gap: compact ? spacing.sm : spacing.md },
  step: { ...(!compact && { flex: 1 }), flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, minWidth: 0,
    padding: spacing.md, borderRadius: borderRadius.md, backgroundColor: theme.adapt(theme.surfaceLight, '#F0F5EF') },
  stepNumber: { width: 30, height: 30, flexShrink: 0, alignItems: 'center', justifyContent: 'center',
    borderRadius: borderRadius.full, backgroundColor: theme.activeTint },
  stepNumberText: { ...typography.bodySmall, color: theme.primary, fontWeight: '700' },
  stepCopy: { flex: 1, minWidth: 0, gap: spacing.xs },
  stepTitle: { ...typography.bodySmall, color: theme.text, fontWeight: '700' },
  stepDetail: { ...typography.bodySmall, color: theme.textSecondary },
});
