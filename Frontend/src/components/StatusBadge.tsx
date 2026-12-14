import React, { useEffect, useRef } from 'react';
import { View, Text, StyleSheet, Animated, Platform, StyleProp, ViewStyle } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useThemeColors, borderRadius, typography } from '../theme/theme';

export type BadgeStatus = 'normal' | 'warning' | 'critical' | 'online' | 'offline' | 'local' | 'info';

interface StatusBadgeProps {
  label: string;
  status?: BadgeStatus;
  pulse?: boolean;
  style?: StyleProp<ViewStyle>;
  customColor?: string;
  labelColor?: string;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({
  label,
  status = 'normal',
  pulse = false,
  style,
  customColor,
  labelColor,
}) => {
  const theme = useThemeColors();
  const reduceMotion = useReducedMotion();
  const pulseAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    pulseAnim.setValue(1);
    if (!pulse || reduceMotion || Platform.OS === 'web') return;
    const animation = Animated.sequence([
      Animated.timing(pulseAnim, { toValue: 0.65, duration: 180, useNativeDriver: true, isInteraction: false }),
      Animated.timing(pulseAnim, { toValue: 1, duration: 180, useNativeDriver: true, isInteraction: false }),
    ]);
    animation.start();
    return () => animation.stop();
  }, [pulse, reduceMotion, pulseAnim]);

  const getColorConfig = () => {
    if (customColor) {
      return {
        bg: `${customColor}18`,
        border: `${customColor}35`,
        text: customColor,
        dot: customColor,
      };
    }

    switch (status) {
      case 'normal':
      case 'online':
        return {
          bg: theme.successLight,
          border: `${theme.success}35`,
          text: theme.success,
          dot: theme.success,
        };
      case 'local':
        return {
          bg: theme.infoLight,
          border: `${theme.info}35`,
          text: theme.info,
          dot: theme.info,
        };
      case 'warning':
        return {
          bg: theme.warningLight,
          border: `${theme.warning}40`,
          text: theme.warning,
          dot: theme.warning,
        };
      case 'critical':
        return {
          bg: theme.dangerLight,
          border: `${theme.danger}40`,
          text: theme.danger,
          dot: theme.danger,
        };
      case 'offline':
      default:
        return {
          bg: theme.surfaceMuted,
          border: theme.border,
          text: theme.textMuted,
          dot: theme.textMuted,
        };
    }
  };

  const colors = getColorConfig();

  return (
    <View
      style={[
        styles.badge,
        {
          backgroundColor: theme.isDarkMode ? theme.surfaceLight : colors.bg,
          borderColor: theme.isDarkMode ? theme.borderStrong : colors.border,
        },
        style,
      ]}
    >
      <Animated.View
        style={[
          styles.dot,
          {
            backgroundColor: colors.dot,
            opacity: pulse ? pulseAnim : 1,
          },
        ]}
      />
      <Text style={[styles.text, { color: labelColor ?? colors.text }]}>{label}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: borderRadius.full,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginRight: 4,
  },
  text: {
    ...typography.caption,
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.3,
  },
});

export default StatusBadge;

