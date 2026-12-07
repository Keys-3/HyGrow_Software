/**
 * HyGrow — Nature-Tech SaaS Design System & Tokens
 *
 * Visual Identity: Modern Nature-Tech SaaS
 * - Primary: Deep Forest Green (#0A4D3C) or Neutral Grey (#E0E5ED)
 * - Secondary: Sage Green (#4D7C6F) or Neutral Grey (#AAA)
 * - Background: White (#FFFFFF) or Graphite (#2A2E37)
 * - Cards: Pure White with neutral dividers
 * - Typography: Inter / Geist aesthetic with tight negative tracking
 * - Clean minimal data visualization and enterprise component states
 */

import { Platform, TextStyle } from 'react-native';
import useAppStore from '../store/useAppStore';

export const darkColors = {
  leaf: '#2F9E6B',
  sage: '#363940',
  sage2: '#2C2F37',
  activeTint: '#424B58',
  studioAccent: '#8AE3BB',
  studioAction: '#E0E5ED',
  studioActionText: '#16181D',
  studioRail: ['#191B20', '#111216', '#101115'] as const,
  studioPanel: ['#2B2E36', '#1B1D23'] as const,
  purple: '#A855F7',
  purpleTint: '#2A1B3B',
  // Accent is for foreground icons, links and data marks. Surface fills use neutral tokens.
  accent: '#6EE7B7',
  primary: '#E0E5ED',
  primaryDark: '#939AA7',
  primaryLight: '#EEF1F6',
  primaryGlow: 'rgba(210, 210, 210, 0.14)',
  action: '#E0E5ED',
  actionText: '#16181D',
  
  secondary: '#AAAAAA',
  secondaryDark: '#777777',
  secondaryLight: '#C2C2C2',

  success: '#10B981',
  warning: '#F59E0B',
  danger: '#EF4444',
  info: '#38BDF8',
  
  // Charcoal backgrounds and translucent surfaces
  globalBackground: ['#454C59', '#303640', '#262A32'] as const,
  background: '#2A2E37',
  ambientGlow: 'rgba(0, 0, 0, 0)',
  
  // Elevated Surfaces
  surface: '#303540',
  surfaceLight: '#3B424E',
  surfaceMuted: '#343A45',
  surfaceGlass: 'rgba(29, 32, 39, 0.94)',
  
  // Text
  text: '#F3F5F8',
  textSecondary: '#CDD2DC',
  textMuted: '#A9B0BD',
  
  // Borders and dividers
  border: '#373B45',
  borderStrong: '#515662',
  borderActive: '#10B981',
  card: '#303540',
  cardBackground: '#303540',
  overlay: 'rgba(0, 0, 0, 0.75)',
  tabBar: 'rgba(29, 32, 39, 0.93)',
  tabBarBorder: '#373B45',

  // Sensor accent colors
  sensor: {
    temperature: '#F97316',
    humidity: '#06B6D4',
    ph: '#C084FC',
    tds: '#A3E635',
    waterLevel: '#10B981',
    lightIntensity: '#F59E0B',
    vpd: '#EC4899',
    waterTemp: '#38BDF8',
    co2: '#14B8A6',
  },
  
  // Refined Gradients
  gradients: {
    primary: ['#111216', '#24272E'],
    primaryVertical: ['#1D2027', '#111216'],
    heroGlow: ['rgba(255, 255, 255, 0.06)', 'rgba(255, 255, 255, 0.02)', 'transparent'],
    temperature: ['#F97316', '#EA580C'],
    humidity: ['#06B6D4', '#0284C7'],
    ph: ['#A855F7', '#7E22CE'],
    waterLevel: ['#10B981', '#059669'],
    lightIntensity: ['#F59E0B', '#B45309'],
    vpd: ['#EC4899', '#BE185D'],
    waterTemp: ['#0284C7', '#0369A1'],
    co2: ['#14B8A6', '#0F766E'],
  },

  cardGradients: { default: ['#2B2E36', '#1B1D23'] },

  successLight: 'rgba(210, 210, 210, 0.12)',
  warningLight: 'rgba(245, 158, 11, 0.15)',
  dangerLight: 'rgba(239, 68, 68, 0.15)',
  infoLight: 'rgba(56, 189, 248, 0.15)',
  
  successDark: '#10B981',
  warningDark: '#F59E0B',
  dangerDark: '#EF4444',
  dangerBorder: 'rgba(239, 68, 68, 0.35)',
};

export const lightColors = {
  leaf: '#2F9E6B',
  sage: '#EAEAEA',
  sage2: '#B5B5B5',
  activeTint: '#E6F2EC',
  studioAccent: '#0E4F3B',
  studioAction: 'rgba(14, 79, 59, 0.86)',
  studioActionText: '#FFFFFF',
  studioRail: ['rgba(255, 255, 255, 0.42)', 'rgba(255, 252, 244, 0.30)', 'rgba(222, 206, 177, 0.24)'] as const,
  studioPanel: ['rgba(255, 255, 255, 0.40)', 'rgba(255, 248, 232, 0.22)'] as const,
  purple: '#A855F7',
  purpleTint: '#F1E4FD',
  // Brand accents: Deep Forest Green
  accent: '#0E4F3B',
  primary: '#0E4F3B', // Deep forest green from the AI Tools reference
  primaryDark: '#0A3E2F',
  primaryLight: '#2F9E6B',
  primaryGlow: 'rgba(14, 79, 59, 0.14)',
  
  // Neutral secondary controls
  secondary: '#EAEAEA',
  secondaryDark: '#B5B5B5',
  secondaryLight: '#B5B5B5',

  action: 'rgba(14, 79, 59, 0.86)',
  actionText: '#FFFFFF',

  success: '#0A5C44',
  warning: '#D97706',
  danger: '#DC2626',
  info: '#0284C7',
  
  // Warm cream canvas
  globalBackground: ['#FCF6EA', '#E8DCC6', '#F5EDDE'] as const,
  background: '#F5EDDE',
  ambientGlow: 'transparent',
  
  // Elevated Surfaces
  surface: 'rgba(255, 255, 255, 0.56)',
  surfaceLight: 'rgba(255, 252, 244, 0.48)',
  surfaceMuted: 'rgba(133, 113, 82, 0.09)',
  surfaceGlass: 'rgba(255, 252, 244, 0.52)',
  
  // Text
  text: '#191919',
  textSecondary: '#575757',
  textMuted: '#575757',
  
  // Borders & Dividers
  border: '#D9CEBB',
  borderStrong: '#BDBDBD',
  borderActive: '#0A4D3C',
  card: 'rgba(255, 255, 255, 0.48)',
  cardBackground: 'rgba(255, 255, 255, 0.48)',
  overlay: 'rgba(10, 25, 18, 0.45)',
  tabBar: 'rgba(255, 252, 244, 0.62)',
  tabBarBorder: '#E4E4E4',

  sensor: {
    temperature: '#EA580C',
    humidity: '#0284C7',
    ph: '#7C3AED',
    tds: '#4D7C0F',
    waterLevel: '#0A4D3C',
    lightIntensity: '#D97706',
    vpd: '#DB2777',
    waterTemp: '#0EA5E9',
    co2: '#0D9488',
  },
  
  gradients: {
    primary: ['#0A4D3C', '#1E6B55'],
    primaryVertical: ['#0A4D3C', '#06372B'],
    heroGlow: ['rgba(10, 77, 60, 0.12)', 'rgba(77, 124, 111, 0.03)', 'transparent'],
    temperature: ['#EA580C', '#C2410C'],
    humidity: ['#0284C7', '#0369A1'],
    ph: ['#7C3AED', '#6D28D9'],
    waterLevel: ['#0A4D3C', '#136F58'],
    lightIntensity: ['#D97706', '#B45309'],
    vpd: ['#DB2777', '#BE185D'],
    waterTemp: ['#0EA5E9', '#0284C7'],
    co2: ['#0D9488', '#0F766E'],
  },

  cardGradients: {
    default: ['rgba(255, 255, 255, 0.44)', 'rgba(255, 250, 238, 0.24)'],
    temperature: ['rgba(234, 88, 12, 0.06)', 'rgba(234, 88, 12, 0.01)'],
    humidity: ['rgba(2, 132, 199, 0.06)', 'rgba(2, 132, 199, 0.01)'],
    ph: ['rgba(124, 58, 237, 0.06)', 'rgba(124, 58, 237, 0.01)'],
    waterLevel: ['rgba(10, 77, 60, 0.06)', 'rgba(10, 77, 60, 0.01)'],
    lightIntensity: ['rgba(217, 119, 6, 0.06)', 'rgba(217, 119, 6, 0.01)'],
    vpd: ['rgba(219, 39, 119, 0.06)', 'rgba(219, 39, 119, 0.01)'],
    waterTemp: ['rgba(14, 165, 233, 0.06)', 'rgba(14, 165, 233, 0.01)'],
    co2: ['rgba(13, 148, 136, 0.06)', 'rgba(13, 148, 136, 0.01)'],
  },

  successLight: 'rgba(10, 77, 60, 0.10)',
  warningLight: 'rgba(217, 119, 6, 0.10)',
  dangerLight: 'rgba(220, 38, 38, 0.10)',
  infoLight: 'rgba(2, 132, 199, 0.10)',
  
  successDark: '#0A4D3C',
  warningDark: '#B45309',
  dangerDark: '#991B1B',
  dangerBorder: 'rgba(220, 38, 38, 0.25)',
};

export const colors = darkColors;

export const spacing = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
  hero: 64,
};

export const borderRadius = {
  xs: 4,
  sm: 6,
  md: 10,
  lg: 16,
  xl: 20,
  xxl: 24,
  full: 9999,
};

export const buttonLabelAlignment = {
  textAlign: 'center',
  includeFontPadding: false,
} satisfies TextStyle;

export const typography: Record<string, TextStyle> = {
  display: {
    fontSize: 40,
    fontWeight: '800',
    letterSpacing: -1.2,
    lineHeight: 46,
  },
  h1: {
    fontSize: 30,
    fontWeight: '700',
    letterSpacing: -0.7,
    lineHeight: 36,
  },
  h2: {
    fontSize: 22,
    fontWeight: '700',
    letterSpacing: -0.4,
    lineHeight: 28,
  },
  h3: {
    fontSize: 17,
    fontWeight: '600',
    letterSpacing: -0.3,
    lineHeight: 22,
  },
  h4: {
    fontSize: 15,
    fontWeight: '600',
    letterSpacing: -0.2,
  },
  body: {
    fontSize: 15,
    fontWeight: '400',
    lineHeight: 20,
  },
  bodySmall: {
    fontSize: 13,
    fontWeight: '400',
    lineHeight: 16,
  },
  caption: {
    fontSize: 12,
    fontWeight: '500',
    letterSpacing: 0.1,
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  value: {
    fontSize: 30,
    fontWeight: '800',
    letterSpacing: -0.8,
  },
  unit: {
    fontSize: 14,
    fontWeight: '600',
  },
};

export const shadows = {
  card: Platform.select({
    web: {
      boxShadow: '0 1px 3px 0 rgba(10, 25, 18, 0.04), 0 1px 2px -1px rgba(10, 25, 18, 0.04)',
    },
    default: {
      shadowColor: '#0A1912',
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.06,
      shadowRadius: 4,
      elevation: 2,
    },
  }),
  cardHover: Platform.select({
    web: {
      boxShadow: '0 4px 16px -2px rgba(10, 25, 18, 0.08), 0 2px 6px -1px rgba(10, 25, 18, 0.04)',
    },
    default: {
      shadowColor: '#0A1912',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.10,
      shadowRadius: 10,
      elevation: 4,
    },
  }),
  small: Platform.select({
    web: {
      boxShadow: '0 1px 2px 0 rgba(10, 25, 18, 0.03)',
    },
    default: {
      shadowColor: '#0A1912',
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.04,
      shadowRadius: 2,
      elevation: 1,
    },
  }),
  glow: (color: string) =>
    Platform.select({
      web: {
        boxShadow: `0 0 20px ${color}25`,
      },
      default: {
        shadowColor: color,
        shadowOffset: { width: 0, height: 0 },
        shadowOpacity: 0.25,
        shadowRadius: 12,
        elevation: 4,
      },
    }),
};

const lightThemeColors = {
  ...lightColors,
  isDarkMode: false,
  adapt: (_darkValue: string, lightValue: string) => lightValue,
};
const darkThemeColors = {
  ...darkColors,
  isDarkMode: true,
  adapt: (darkValue: string, _lightValue: string) => darkValue,
};

export function useThemeColors() {
  return useAppStore((state) => state.isDarkMode ? darkThemeColors : lightThemeColors);
}

const theme = { colors, darkColors, lightColors, spacing, borderRadius, typography, shadows };
export default theme;
