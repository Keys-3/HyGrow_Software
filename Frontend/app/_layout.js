import { ThemeTransition } from '../src/components/transitions/ThemeTransition';
import { Stack, ThemeProvider, DarkTheme, DefaultTheme } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useLayoutEffect } from 'react';
import { Appearance, Platform, StyleSheet } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { AuthBootstrap } from '../src/hooks/useAuth';
import useAppStore from '../src/store/useAppStore';
import { useThemeColors } from '../src/theme/theme';
import { ScreenTransitionProvider } from '../src/components/transitions/ScreenTransitionProvider';
import { PublicPageSeo } from '../src/components/public/PublicPageSeo';
import '../src/styles/hygrow-motion.css';

export { ErrorBoundary } from 'expo-router';

export default function RootLayout() {
  const themeColors = useThemeColors();
  const { background, isDarkMode } = themeColors;
  const baseNavigationTheme = isDarkMode ? DarkTheme : DefaultTheme;
  const navigationTheme = {
    ...baseNavigationTheme,
    colors: {
      ...baseNavigationTheme.colors,
      primary: themeColors.accent,
      background: Platform.OS === 'web' ? 'transparent' : background,
      card: themeColors.surface,
      text: themeColors.text,
      border: themeColors.border,
    },
  };
  const reduceMotion = useReducedMotion();
  // Capture activation once, including keyboard clicks and buttons in web modals.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    function pulse(event) {
      if (motion.matches) return;
      const button = event.target?.closest?.('button, [role="button"], [role="tab"], [role="link"], a[href]');
      if (!button?.animate || button.matches(':disabled, [aria-disabled="true"], [aria-busy="true"]')) return;
      button.getAnimations().find(animation => animation.id === 'hg-press')?.cancel();
      button.animate([
        { boxShadow: '0 0 0 0 var(--hg-press-ring)', scale: '0.985' },
        { scale: '1.012', offset: 0.4 },
        { boxShadow: '0 0 0 7px transparent', scale: '1' },
      ], { id: 'hg-press', easing: 'ease-out', duration: 230 });
    }
    document.addEventListener('click', pulse, true);
    return () => document.removeEventListener('click', pulse, true);
  }, []);

  const isAuthenticated = useAppStore(state => state.isAuthenticated);

  useLayoutEffect(() => {
    if (Platform.OS !== 'web') {
      Appearance.setColorScheme(isDarkMode ? 'dark' : 'light');
    } else if (typeof document !== 'undefined') {
      document.documentElement.dataset.theme = isDarkMode ? 'dark' : 'light';
      const favicon = document.querySelector('link[rel="icon"]');
      favicon?.setAttribute('href', isDarkMode ? '/icons/hygrow-dark-64.png' : '/icons/hygrow-192.png');
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', background);
    }
  }, [background, isDarkMode]);

  return (
    <GestureHandlerRootView style={[StyleSheet.absoluteFill, { backgroundColor: background }]}>
      <AuthBootstrap />
      <StatusBar style={isDarkMode ? 'light' : 'dark'} />
      <ThemeProvider value={navigationTheme}>
        <ThemeTransition>
          <ScreenTransitionProvider>
            {Platform.OS === 'web' && <PublicPageSeo />}
            <Stack
              screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: 'transparent' },
                animation: reduceMotion ? 'none' : 'fade',
                animationDuration: 180,
              }}
            >
              <Stack.Screen name="index" />
              <Stack.Screen name="home" />
              <Stack.Screen name="welcome" />
              <Stack.Screen name="products" />
              <Stack.Screen name="blogs" />
              <Stack.Screen name="faq" />
              <Stack.Screen name="contact" />
              <Stack.Screen name="google-mobile" />
              <Stack.Screen name="recover-account" />
              <Stack.Screen name="logout" />
              <Stack.Screen name="(auth)" />
              <Stack.Screen name="(tabs)" options={{ gestureEnabled: !isAuthenticated }} />
              <Stack.Screen name="(account)" />
            </Stack>
          </ScreenTransitionProvider>
        </ThemeTransition>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}
