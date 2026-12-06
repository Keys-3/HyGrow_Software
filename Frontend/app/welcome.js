import { useEffect, useRef } from 'react';
import { Redirect, useRouter } from 'expo-router';
import { ArrowRight, Droplets, Sparkles, Sun } from 'lucide-react-native';
import { Animated, Easing, Image, Platform, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useReducedMotion } from 'react-native-reanimated';

import useAuth, { signedInHomePath } from '../src/hooks/useAuth';
import { PressableScale } from '../src/components/PressableScale';
import { borderRadius, buttonLabelAlignment, spacing, typography, useThemeColors } from '../src/theme/theme';

const sprout = require('../assets/branding/welcome-sprout.png');

export default function Welcome() {
  const { authInitialized, isAuthenticated, user } = useAuth();
  if (Platform.OS === 'web' || !authInitialized) return <Redirect href="/" />;
  if (isAuthenticated && user) return <Redirect href={signedInHomePath(user.role)} />;
  return <WelcomeScreen />;
}

function WelcomeScreen() {
  const router = useRouter();
  const theme = useThemeColors();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const wide = width >= 600;
  const artSize = Math.min(wide ? 320 : 270, width - 64, Math.max(140, height * 0.33));
  const styles = createStyles(theme);
  const reduceMotion = useReducedMotion();
  const bud = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (reduceMotion) { bud.setValue(1); return; }
    bud.setValue(0);
    const entrance = Animated.timing(bud, { toValue: 1, duration: 680, easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web', isInteraction: false });
    entrance.start();
    return () => entrance.stop();
  }, [bud, reduceMotion]);

  return <ScrollView testID="mobile-welcome" style={styles.screen}
    contentContainerStyle={{ flexGrow: 1, justifyContent: wide ? 'center' : undefined, paddingTop: Math.max(insets.top, spacing.lg),
      paddingBottom: Math.max(insets.bottom, spacing.lg), paddingHorizontal: spacing.lg }}>
    <View style={[styles.content, wide && styles.contentWide]}>
      <View style={styles.body}>
        <View aria-hidden importantForAccessibility="no-hide-descendants"
          style={[styles.scene, { width: artSize, height: artSize, borderRadius: artSize / 2 }]}>
          <View style={[styles.sun, styles.symbol]}><Sun size={23} color={theme.warningDark} strokeWidth={1.8} /></View>
          <Animated.View style={{ opacity: bud.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }),
            transform: [{ translateY: bud.interpolate({ inputRange: [0, 1], outputRange: [22, 0] }) },
              { scale: bud.interpolate({ inputRange: [0, 1], outputRange: [0.75, 1] }) }] }}>
            <Image source={sprout} style={[styles.sprout, { width: artSize, height: artSize }]} resizeMode="contain" />
          </Animated.View>
          <View style={[styles.drop, styles.symbol]}><Droplets size={21} color={theme.info} strokeWidth={1.8} /></View>
          <Sparkles size={23} color={theme.adapt('#C084FC', '#7C3AED')} strokeWidth={1.8} style={styles.sparkle} />
        </View>
        <View style={styles.copy}>
          <Text accessibilityRole="header" style={styles.title}>Welcome to HyGrow</Text>
          <Text style={styles.subtitle}>Track your hydroponic crops from the first sprout to harvest.</Text>
        </View>
      </View>
      <View style={styles.actions}>
        <PressableScale accessibilityRole="button" accessibilityLabel="Create an account" style={[styles.button, styles.primary]}
          onPress={() => router.push('/signup')}>
          <Text style={styles.primaryLabel}>Create an account</Text>
          <ArrowRight size={18} color={styles.primaryLabel.color} aria-hidden />
        </PressableScale>
        <PressableScale accessibilityRole="button" style={[styles.button, styles.outline]}
          onPress={() => router.push('/login')}>
          <Text style={styles.secondaryLabel}>Sign in</Text>
        </PressableScale>
      </View>
    </View>
  </ScrollView>;
}

function createStyles(theme) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.background },
    content: { flexGrow: 1, width: '100%', maxWidth: 400, alignSelf: 'center', gap: spacing.lg },
    contentWide: { flexGrow: 0, maxWidth: 432, gap: spacing.xl },
    body: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.lg },
    scene: { backgroundColor: theme.adapt(theme.surfaceLight, '#DDEBDD'), borderWidth: 1, borderColor: theme.border,
      alignItems: 'center', justifyContent: 'center' },
    sprout: { marginTop: -spacing.sm },
    symbol: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
      backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1, position: 'absolute' },
    sun: { top: spacing.md, right: spacing.xs, zIndex: 1 },
    drop: { bottom: spacing.lg, left: -spacing.xs },
    sparkle: { position: 'absolute', left: spacing.md, top: spacing.lg },
    copy: { alignItems: 'center', gap: spacing.sm },
    title: { fontSize: 40, lineHeight: 46, fontWeight: '700', color: theme.text, textAlign: 'center',
      fontFamily: Platform.select({ web: 'Fraunces, Georgia, serif', ios: 'Georgia', android: 'serif' }) },
    subtitle: { ...typography.body, maxWidth: 280, color: theme.textSecondary, lineHeight: 23, textAlign: 'center' },
    actions: { gap: spacing.sm },
    button: { minHeight: 52, paddingVertical: spacing.sm, paddingHorizontal: spacing.md, borderRadius: borderRadius.lg,
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
    primary: { backgroundColor: theme.primary },
    outline: { borderWidth: 1, borderColor: theme.borderStrong, backgroundColor: theme.surface },
    primaryLabel: { ...typography.body, ...buttonLabelAlignment, color: theme.adapt('#151515', '#FFFFFF'), fontWeight: '700', flexShrink: 1 },
    secondaryLabel: { ...typography.body, ...buttonLabelAlignment, color: theme.accent, fontWeight: '700', flexShrink: 1 },
  });
}
