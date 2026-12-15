import { Platform, TextStyle } from 'react-native';
import useAppStore from '../store/useAppStore';

export const darkColors = {
  leaf: '#86CCA3',
  highlight: '#1B1B1B',
  warm: '#262626',
  sage: '#2C2C2C',
  sage2: '#1E1E1E',
  activeTint: '#383838',
  studioAccent: '#F5C693',
  studioAction: '#F4F2EA',
  studioActionText: '#1C1C1C',
  purple: '#C9AFF0',
  purpleTint: '#2C2C2C',
  // Accent is for foreground icons, links and data marks. Surface fills use neutral tokens.
  accent: '#F5C693',
  primary: '#F4F2EA',
  primaryDark: '#B8B8B8',
  primaryLight: '#FCFAF2',
  primaryGlow: 'rgba(210, 210, 210, 0.14)',
  action: '#F4F2EA',
  actionText: '#1C1C1C',

  secondary: '#B8B8B8',
  secondaryDark: '#919191',
  secondaryLight: '#D1D1D1',

  success: '#91D5B1',
  warning: '#F0C483',
  danger: '#FF9991',
  info: '#94C8EA',

  // Matte charcoal. Keep color in foreground accents and data marks.
  background: '#101010',

  // Elevated Surfaces
  surface: '#1E1E1E',
  surfaceLight: '#2C2C2C',
  surfaceMuted: '#252525',

  // Text
  text: '#FCFAF2',
  textSecondary: '#E9E6DF',
  textMuted: '#D3D0C8',

  // Borders and dividers
  border: '#484848',
  borderStrong: '#888888',
  borderActive: '#F5C693',
  card: '#1E1E1E',
  cardBackground: '#1E1E1E',
  overlay: 'rgba(0, 0, 0, 0.75)',
  tabBar: '#1E1E1E',
  tabBarBorder: '#484848',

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

  successLight: '#2C2C2C',
  warningLight: '#2C2C2C',
  dangerLight: '#2C2C2C',
  infoLight: '#2C2C2C',

  successDark: '#91D5B1',
  warningDark: '#F0C483',
  dangerDark: '#FF9991',
  dangerBorder: 'rgba(239, 68, 68, 0.35)',
};

export const lightColors = {
  leaf: '#39674D',
  highlight: '#FCF6EB',
  warm: '#F6E2C8',
  sage: '#F5ECDD',
  sage2: '#EDE1CF',
  activeTint: '#F5E6D1',
  studioAccent: '#83441F',
  studioAction: '#302820',
  studioActionText: '#FFFDF7',
  purple: '#80559C',
  purpleTint: '#F0E8F7',
  // Brand accents
  accent: '#83441F',
  primary: '#302820',
  primaryDark: '#5F341F',
  primaryLight: '#8B4D27',
  primaryGlow: 'rgba(146, 87, 28, 0.10)',

  // Neutral secondary controls
  secondary: '#EEE3D3',
  secondaryDark: '#A5AAA5',
  secondaryLight: '#D9DBD6',

  action: '#302820',
  actionText: '#FFFDF7',

  success: '#226044',
  warning: '#8C560B',
  danger: '#A42929',
  info: '#235F8A',

  // Warm ivory, parchment and copper
  background: '#FAF4E9',

  // Elevated Surfaces
  surface: '#FFFDF7',
  surfaceLight: '#F4EDDF',
  surfaceMuted: '#FCF7EF',

  // Text
  text: '#2B251F',
  textSecondary: '#554B41',
  textMuted: '#66594A',

  // Borders & Dividers
  border: '#D9CBB8',
  borderStrong: '#AB9A85',
  borderActive: '#83441F',
  card: '#FFFDF7',
  cardBackground: '#FFFDF7',
  overlay: 'rgba(10, 25, 18, 0.45)',
  tabBar: '#FFFDF7',
  tabBarBorder: '#D9CBB8',

  sensor: {
    temperature: '#98392F',
    humidity: '#3563A1',
    ph: '#267251',
    tds: '#925714',
    waterLevel: '#196E72',
    lightIntensity: '#82620B',
    vpd: '#79428E',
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

// A lower-glare canvas separates the grower's panels without bright white fills.
const dashboardLightColors = {
  ...lightThemeColors,
  background: '#ECEAE3',
  surface: '#FAF9F3',
  surfaceLight: '#EFEAE0',
  surfaceMuted: '#F3F1EB',
  text: '#302E2A',
  textSecondary: '#484843',
  textMuted: '#5C5A54',
  border: '#C6C4BA',
  borderStrong: '#918D82',
  accent: '#77411E',
};

export function useThemeColors(scope?: 'dashboard') {
  const light = scope === 'dashboard' ? dashboardLightColors : lightThemeColors;
  return useAppStore((state) => state.isDarkMode ? darkThemeColors : light);
}

const theme = { colors, darkColors, lightColors, spacing, borderRadius, typography, shadows };
export default theme;
