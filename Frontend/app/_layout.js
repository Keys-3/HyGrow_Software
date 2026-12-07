import { Stack, ThemeProvider, DarkTheme, DefaultTheme } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Appearance, Platform, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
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
      background,
      card: themeColors.surface,
      text: themeColors.text,
      border: themeColors.border,
    },
  };
  const reduceMotion = useReducedMotion();
  const isAuthenticated = useAppStore(state => state.isAuthenticated);

  useEffect(() => {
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
    <GestureHandlerRootView style={StyleSheet.absoluteFill}>
      <AuthBootstrap />
      <LinearGradient
        colors={themeColors.globalBackground}
        style={StyleSheet.absoluteFill}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
      />
      <StatusBar style={isDarkMode ? 'light' : 'dark'} />
      <ThemeProvider value={navigationTheme}>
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
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}
