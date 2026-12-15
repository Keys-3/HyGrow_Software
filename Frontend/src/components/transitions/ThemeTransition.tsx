import { type MouseEvent, createContext, useCallback, useContext, useEffect, useRef, type PropsWithChildren } from 'react';
import { Animated, Easing, Platform, StyleSheet, type GestureResponderEvent } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import useAppStore from '../../store/useAppStore';
import { revealTheme } from './revealTheme';

type SwitchTheme = (event: GestureResponderEvent | MouseEvent<HTMLButtonElement>) => void;
const ThemeSwitch = createContext<SwitchTheme | null>(null);

export function useThemeSwitch() {
  const toggle = useContext(ThemeSwitch);
  if (!toggle) throw new Error('useThemeSwitch requires ThemeTransition.');
  return toggle;
}

export function ThemeTransition({ children }: PropsWithChildren) {
  const reduceMotion = useReducedMotion();
  const veil = useRef(new Animated.Value(0)).current;
  const toggle = useAppStore(state => state.toggleTheme);
  useEffect(() => () => veil.stopAnimation(), [veil]);

  const change = useCallback<SwitchTheme>((event) => {
    // Keep persistence outside the animation timeline, including slow cloud writes.
    const commit = () => { void toggle(); };
    if (Platform.OS === 'web') {
      const target = event.currentTarget as unknown;
      revealTheme(target instanceof Element ? target : document.activeElement, commit);
    } else if (reduceMotion) {
      commit();
    } else {
      // Native screens share a single fading layer without remounting the navigator.
      Animated.timing(veil, {
        toValue: 1, duration: 115, easing: Easing.inOut(Easing.quad), useNativeDriver: true,
      }).start(({ finished }) => {
        if (!finished) return;
        commit();
        Animated.timing(veil, {
          toValue: 0, duration: 175, easing: Easing.out(Easing.quad), useNativeDriver: true,
        }).start();
      });
    }
  }, [reduceMotion, toggle, veil]);

  return (
    <ThemeSwitch.Provider value={change}>
      {children}
      {Platform.OS !== 'web' && (
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#706D68', opacity: veil }]} />
      )}
    </ThemeSwitch.Provider>
  );
}
