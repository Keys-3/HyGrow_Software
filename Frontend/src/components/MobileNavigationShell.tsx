import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { BackHandler, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import {
  cancelAnimation,
  ReduceMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';
import { clampDrawerProgress, drawerShouldOpen } from '../utils/drawerGesture';
import { playSelectionHaptic } from '../utils/touchFeedback';
import { MobileNavDrawer } from './MobileNavDrawer';

const isWeb = Platform.OS === 'web';
// Start just inside Android's system Back edge when gesture navigation owns that edge.
const edgeWidth = Platform.OS === 'android' ? 56 : 32;
const dragSlop = 10;
const DrawerRootContext = createContext<(() => void) | null>(null);

export function useOpenDrawerAtRoot() {
  return useContext(DrawerRootContext);
}

interface MobileNavigationShellProps {
  enabled: boolean;
  canSwipeOpen: boolean;
  keepSectionOnBack?: boolean;
  children: (openDrawer: () => void, expanded: boolean) => ReactNode;
}

export function MobileNavigationShell({ enabled, canSwipeOpen, keepSectionOnBack = false, children }: MobileNavigationShellProps) {
  const { width } = useWindowDimensions();
  const drawerWidth = Math.min(width * 0.84, 320);
  const [presented, setPresented] = useState(false);
  const showingDrawer = enabled && presented;
  const screenRef = useRef<ComponentRef<typeof View>>(null);
  const overlayRef = useRef<ComponentRef<typeof View>>(null);
  const closeButtonRef = useRef<ComponentRef<typeof View>>(null);

  const progress = useSharedValue(0);
  const targetOpen = useSharedValue(false);
  const tracking = useSharedValue(false);
  const touchStartX = useSharedValue(0);
  const touchStartY = useSharedValue(0);
  const dragAnchorX = useSharedValue(0);
  const dragStartProgress = useSharedValue(0);

  const settle = useCallback((open: boolean, velocity = 0) => {
    'worklet';
    targetOpen.value = open;
    if (open) scheduleOnRN(setPresented, true);
    progress.value = withSpring(open ? 1 : 0, {
      damping: 34,
      stiffness: 430,
      mass: 0.8,
      overshootClamping: true,
      energyThreshold: 0.001,
      velocity: Math.max(-4, Math.min(4, velocity / drawerWidth)),
      reduceMotion: ReduceMotion.System,
    }, (finished) => {
      if (finished && !open) scheduleOnRN(setPresented, false);
    });
  }, [drawerWidth, progress, targetOpen]);

  const requestDrawer = useCallback((open: boolean, haptic = true) => {
    scheduleOnUI(() => {
      'worklet';
      if (haptic && open !== targetOpen.value) scheduleOnRN(playSelectionHaptic);
      tracking.value = false;
      settle(open);
    });
  }, [settle, targetOpen, tracking]);

  const openDrawer = useCallback(() => requestDrawer(true), [requestDrawer]);
  const closeDrawer = useCallback((haptic = true) => requestDrawer(false, haptic), [requestDrawer]);

  useEffect(() => {
    if (enabled) return;
    setPresented(false);
    progress.value = 0;
    targetOpen.value = false;
    tracking.value = false;
  }, [enabled, progress, targetOpen, tracking]);

  useEffect(() => {
    if (Platform.OS !== 'android' || (!enabled && !keepSectionOnBack)) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (showingDrawer) closeDrawer();
      else if (enabled && canSwipeOpen) openDrawer();
      else return keepSectionOnBack;
      return true;
    });
    return () => subscription.remove();
  }, [enabled, showingDrawer, canSwipeOpen, keepSectionOnBack, openDrawer, closeDrawer]);

  useLayoutEffect(() => {
    if (!isWeb || !showingDrawer) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    const screen = screenRef.current as unknown as HTMLElement | null;
    const overlay = overlayRef.current as unknown as HTMLElement | null;
    const closeButton = closeButtonRef.current as unknown as HTMLElement | null;
    closeButton?.focus();
    if (screen) screen.inert = true;

    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeDrawer();
      }
      if (event.key === 'Tab' && overlay) {
        const buttons = overlay.querySelectorAll<HTMLElement>('[role="button"]:not([tabindex="-1"])');
        const first = buttons[0];
        const last = buttons[buttons.length - 1];
        if (event.shiftKey ? document.activeElement === first : document.activeElement === last) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('keydown', handleKey);
      if (screen) screen.inert = false;
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, [showingDrawer, closeDrawer]);

  const panEnabled = enabled && !isWeb && (canSwipeOpen || showingDrawer);
  const pan = useMemo(() => Gesture.Pan()
    .enabled(panEnabled)
    .manualActivation(true)
    .maxPointers(1)
    .onTouchesDown((event, gestureState) => {
      'worklet';
      const touch = event.allTouches[0];
      if (event.allTouches.length !== 1 || !touch
        || (!targetOpen.value && progress.value === 0 && (!canSwipeOpen || touch.x > edgeWidth))) {
        gestureState.fail();
        return;
      }
      touchStartX.value = touch.absoluteX;
      touchStartY.value = touch.absoluteY;
    })
    .onTouchesMove((event, gestureState) => {
      'worklet';
      const touch = event.allTouches[0];
      if (tracking.value || !touch) return;
      const dx = touch.absoluteX - touchStartX.value;
      const dy = Math.abs(touch.absoluteY - touchStartY.value);
      const movingAwayFromDrawer = progress.value === 0 && !targetOpen.value && dx < -dragSlop;
      if (movingAwayFromDrawer || (dy > dragSlop && dy >= Math.abs(dx))) {
        gestureState.fail();
      } else if (Math.abs(dx) > dragSlop && Math.abs(dx) > dy * 1.35) {
        gestureState.activate();
      }
    })
    .onStart((event) => {
      'worklet';
      cancelAnimation(progress);
      dragStartProgress.value = progress.value;
      dragAnchorX.value = event.absoluteX;
      tracking.value = true;
      scheduleOnRN(setPresented, true);
    })
    .onUpdate((event) => {
      'worklet';
      if (!tracking.value) return;
      progress.value = clampDrawerProgress(dragStartProgress.value + (event.absoluteX - dragAnchorX.value) / drawerWidth);
    })
    .onEnd((event, success) => {
      'worklet';
      if (!tracking.value) return;
      tracking.value = false;
      const open = success ? drawerShouldOpen(progress.value, event.velocityX, drawerWidth) : targetOpen.value;
      if (open !== targetOpen.value) scheduleOnRN(playSelectionHaptic);
      settle(open, success ? event.velocityX : 0);
    }), [canSwipeOpen, dragAnchorX, dragStartProgress, drawerWidth, panEnabled, progress, settle,
      targetOpen, touchStartX, touchStartY, tracking]);

  return (
    <GestureDetector gesture={pan} touchAction="auto" userSelect="auto">
      <View style={styles.shell} collapsable={false}>
        <View ref={screenRef} style={styles.screen} collapsable={false} accessibilityElementsHidden={showingDrawer}
          importantForAccessibility={showingDrawer ? 'no-hide-descendants' : 'auto'}>
          <DrawerRootContext.Provider value={!isWeb && enabled && canSwipeOpen ? openDrawer : null}>
            {children(openDrawer, showingDrawer)}
          </DrawerRootContext.Provider>
        </View>
        {enabled && (
          <View ref={overlayRef} style={[styles.overlay, isWeb && !showingDrawer && styles.hidden]}
            pointerEvents={showingDrawer ? 'auto' : 'none'}
            aria-hidden={!showingDrawer}
            accessibilityViewIsModal={showingDrawer}
            onAccessibilityEscape={() => closeDrawer()}>
            <MobileNavDrawer width={drawerWidth} progress={progress}
              closeButtonRef={closeButtonRef} onClose={closeDrawer} />
          </View>
        )}
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  shell: { flex: 1, overflow: 'hidden' },
  screen: { flex: 1 },
  overlay: { ...StyleSheet.absoluteFill, zIndex: 60, overflow: 'hidden' },
  hidden: { display: 'none' },
});
