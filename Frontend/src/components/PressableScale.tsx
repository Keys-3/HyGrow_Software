import React, { useState } from 'react';
import { Animated, Easing, Platform, Pressable, PressableProps, StyleProp, View, ViewStyle } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

interface PressableScaleProps extends PressableProps {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  activeScale?: number;
  disabled?: boolean;
  ref?: React.Ref<React.ComponentRef<typeof View>>;
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);
const pressEasing = Easing.out(Easing.quad);

export const PressableScale: React.FC<PressableScaleProps> = ({
  children,
  style,
  activeScale = 0.985,
  disabled = false,
  onPressIn,
  onPressOut,
  ref,
  ...rest
}) => {
  const [scaleAnim] = useState(() => new Animated.Value(1));
  const reduceMotion = useReducedMotion();

  if (Platform.OS === 'web' || reduceMotion) {
    return (
      <Pressable
        {...rest}
        ref={ref}
        disabled={disabled}
        onPressIn={onPressIn}
        onPressOut={onPressOut}
        style={({ pressed }) => [
          style,
          Platform.OS === 'web' && {
            cursor: disabled ? 'auto' : 'pointer',
            transition: reduceMotion ? 'none' : 'transform 100ms ease-out, opacity 100ms ease-out',
          },
          pressed && !disabled && { opacity: 0.85 },
          pressed && !disabled && !reduceMotion && { transform: [{ scale: activeScale }] },
        ]}
      >
        {children}
      </Pressable>
    );
  }

  return (
    <AnimatedPressable
      {...rest}
      ref={ref}
      disabled={disabled}
      style={[style, { transform: [{ scale: scaleAnim }] }]}
      onPressIn={(event) => {
        if (!disabled) {
          Animated.timing(scaleAnim, { toValue: activeScale, duration: 65, easing: pressEasing, useNativeDriver: true, isInteraction: false }).start();
        }
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        Animated.timing(scaleAnim, { toValue: 1, duration: 120, easing: pressEasing, useNativeDriver: true, isInteraction: false }).start();
        onPressOut?.(event);
      }}
    >
      {children}
    </AnimatedPressable>
  );
};

export default PressableScale;
