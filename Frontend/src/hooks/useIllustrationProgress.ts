import { useEffect, useState } from 'react';
import { Animated, AppState, Easing, Platform } from 'react-native';
import { useIsFocused } from 'expo-router';
import { useReducedMotion } from 'react-native-reanimated';

export function useIllustrationProgress({
  duration, loop = false, restartKey,
}: {
  duration: number; loop?: boolean; restartKey?: string;
}) {
  const focused = useIsFocused();
  const reduced = useReducedMotion();
  const [progress] = useState(() => new Animated.Value(0));

  useEffect(() => {
    progress.setValue(0);
    if (!focused || reduced) return;

    let animation: Animated.CompositeAnimation | undefined;
    function syncMotion(active: boolean) {
      if (!active) {
        animation?.stop();
        animation = undefined;
      } else if (!animation) {
        progress.setValue(0);
        const timing = Animated.timing(progress, {
          toValue: 1, duration, easing: Easing.linear,
          useNativeDriver: Platform.OS !== 'web', isInteraction: false,
        });
        animation = loop ? Animated.loop(timing) : timing;
        animation.start();
      }
    }
    syncMotion(!AppState.currentState || AppState.currentState === 'active');
    const subscription = AppState.addEventListener('change', state => syncMotion(state === 'active'));
    return () => {
      subscription.remove();
      animation?.stop();
    };
  }, [duration, focused, loop, progress, reduced, restartKey]);

  return progress;
}
