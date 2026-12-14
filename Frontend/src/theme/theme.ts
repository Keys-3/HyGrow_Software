import { Platform, TextStyle } from 'react-native';
import useAppStore from '../store/useAppStore';

export const darkColors = {
  leaf: '#86CCA3',
  highlight: '#292929',
  warm: '#2C2C2C',
  sage: '#323232',
  sage2: '#282828',
  activeTint: '#393939',
  studioAccent: '#A7DFBC',
  studioAction: '#E8E8E6',
  studioActionText: '#1C1C1C',
  purple: '#C9AFF0',
  purpleTint: '#353535',
  // Accent is for foreground icons, links and data marks. Surface fills use neutral tokens.
  accent: '#A7DFBC',
  primary: '#E8E8E6',
  primaryDark: '#B8B8B8',
  primaryLight: '#F6F3EB',
  primaryGlow: 'rgba(210, 210, 210, 0.14)',
  action: '#E8E8E6',
  actionText: '#1C1C1C',

  secondary: '#B8B8B8',
  secondaryDark: '#919191',
  secondaryLight: '#D1D1D1',

  success: '#91D5B1',
  warning: '#F0C483',
  danger: '#FF9991',
  info: '#94C8EA',

  // Matte charcoal. Keep color in foreground accents and data marks.
  background: '#181818',

  // Elevated Surfaces
  surface: '#242424',
  surfaceLight: '#323232',
  surfaceMuted: '#2A2A2A',

  // Text
  text: '#F6F3EB',
  textSecondary: '#D3D0C8',
  textMuted: '#B6B3AB',

  // Borders and dividers
  border: '#393939',
  borderStrong: '#505050',
  borderActive: '#A7DFBC',
  card: '#242424',
  cardBackground: '#242424',
  overlay: 'rgba(0, 0, 0, 0.75)',
  tabBar: '#242424',
  tabBarBorder: '#393939',

  // Sensor accent colors
  sensor: {
    temperature: '#F4A397',
    humidity: '#98BAF2',
    ph: '#94D6AF',
    tds: '#EAC080',
    waterLevel: '#85D4D1',
    lightIntensity: '#E9D989',
    vpd: '#D3A6E6',
    waterTemp: '#91CFEC',
    co2: '#B9D88D',
  },

  successLight: '#323232',
  warningLight: '#323232',
  dangerLight: '#323232',
  infoLight: '#323232',

  successDark: '#91D5B1',
  warningDark: '#F0C483',
  dangerDark: '#FF9991',
  dangerBorder: 'rgba(239, 68, 68, 0.35)',
};

export const lightColors = {
  leaf: '#317957',
  highlight: '#E4EEDB',
  warm: '#F7E8D1',
  sage: '#E5EBE4',
  sage2: '#CFDAD1',
  activeTint: '#DDEBD8',
  studioAccent: '#205C43',
  studioAction: '#205C43',
  studioActionText: '#FFFDF5',
  purple: '#80559C',
  purpleTint: '#F0E8F7',
  // Brand accents
  accent: '#205C43',
  primary: '#205C43',
  primaryDark: '#194732',
  primaryLight: '#39805C',
  primaryGlow: 'rgba(14, 79, 59, 0.14)',

  // Neutral secondary controls
  secondary: '#E9EAE6',
  secondaryDark: '#A5AAA5',
  secondaryLight: '#D9DBD6',

  action: '#205C43',
  actionText: '#FFFDF5',

  success: '#226044',
  warning: '#8C560B',
  danger: '#B73535',
  info: '#235F8A',

  // Warm paper and ivory cards
  background: '#F3F0E5',

  // Elevated Surfaces
  surface: '#FFFDF5',
  surfaceLight: '#ECEDE0',
  surfaceMuted: '#F8F5EB',

  // Text
  text: '#232D25',
  textSecondary: '#4F5B51',
  textMuted: '#606859',

  // Borders & Dividers
  border: '#DDDCCE',
  borderStrong: '#C0C5B4',
  borderActive: '#205C43',
  card: '#FFFDF5',
  cardBackground: '#FFFDF5',
  overlay: 'rgba(10, 25, 18, 0.45)',
  tabBar: '#FFFDF5',
  tabBarBorder: '#DDDCCE',

  sensor: {
    temperature: '#AA493B',
    humidity: '#3563A1',
    ph: '#267251',
    tds: '#925714',
    waterLevel: '#196E72',
    lightIntensity: '#82620B',
    vpd: '#8D509F',
    waterTemp: '#236992',
    co2: '#517134',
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

export const displayFont = Platform.select({ web: 'Fraunces, Georgia, serif', ios: 'Georgia', android: 'serif' });

export const typography: Record<string, TextStyle> = {
  display: {
    fontFamily: displayFont,
    fontSize: 40,
    fontWeight: '700',
    letterSpacing: -1.2,
    lineHeight: 46,
  },
  h1: {
    fontFamily: displayFont,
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
