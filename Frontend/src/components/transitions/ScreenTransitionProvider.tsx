import React, { createContext, useCallback, useContext, useEffect, useRef } from 'react';
import { useGlobalSearchParams, useNavigationContainerRef, usePathname, useRouter, type Href } from 'expo-router';
import { CommonActions } from 'expo-router/react-navigation';
import { Platform } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

export function useDetailScreenTransition() {
  const reduceMotion = useReducedMotion();
  return { animation: reduceMotion ? 'none' : 'slide_from_right', animationDuration: 220 } as const;
}
type Navigate = (href: string, label?: string, mode?: 'section' | 'tab' | 'sidebar', replace?: boolean) => void;
const NavigationContext = createContext<Navigate | null>(null);

export function useOpenDeviceScreen() {
  const router = useRouter();
  const pathname = usePathname();
  const { deviceId: currentDeviceId } = useGlobalSearchParams();
  return (destination: '/device-thresholds' | '/plant-log' | '/manage-devices', deviceId?: string, returnTo?: 'dashboard') => {
    const href = deviceId ? { pathname: destination, params: { deviceId, ...(returnTo && { returnTo }) } } : destination;
    if (pathname === destination) {
      if (deviceId && currentDeviceId !== deviceId) router.replace(href as Href);
      return;
    }
    router.navigate(href as Href);
  };
}
export function useNavigationTransition() {
  const navigate = useContext(NavigationContext);
  if (!navigate) throw new Error('useNavigationTransition requires ScreenTransitionProvider.');
  return navigate;
}
const normalize = (path: string) => path.replace(/\/\([^/]+\)(?=\/|$)/g, '').replace(/\/$/, '') || '/';

function scrollActiveWebSceneToTop() {
  const scene = document.querySelector<HTMLElement>('[data-hygrow-focused-scene]');
  if (!scene) return;

  function resetPageScroll(element: Element) {
    if (element.clientHeight && element.scrollHeight > element.clientHeight &&
        ['auto', 'scroll'].includes(window.getComputedStyle(element).overflowY)) {
      element.scrollTop = 0;
      return;
    }
    Array.from(element.children).forEach(resetPageScroll);
  }

  resetPageScroll(scene);
}

export function ScreenTransitionProvider({ children }: React.PropsWithChildren) {
  const router = useRouter();
  const pathname = usePathname();
  const { section } = useGlobalSearchParams();
  const navigation = useNavigationContainerRef();
  const pendingScroll = useRef<string | null>(null);

  useEffect(() => {
    if (Platform.OS !== 'web' || !pendingScroll.current) return;
    const destination = pendingScroll.current;
    pendingScroll.current = null;
    if (destination !== normalize(pathname)) return;
    const frame = window.requestAnimationFrame(scrollActiveWebSceneToTop);
    return () => window.cancelAnimationFrame(frame);
  }, [pathname]);

  const navigate = useCallback<Navigate>((href, _label, mode, replace = false) => {
    if (!href) return;
    const destination = normalize(href);
    const samePath = destination === normalize(pathname);
    if (mode === 'sidebar' && Platform.OS !== 'web') {
      if (samePath && !(destination === '/settings' && section !== undefined)) return;
      const root = navigation.getRootState();
      const focused = root?.routes[root.index];
      const shell = focused?.name === '(tabs)' ? focused.state : undefined;
      const name = destination.slice(1);
      if (shell?.stale === false && shell.type === 'stack' && shell.routeNames.includes(name)) {
        // A sidebar choice starts the section at its root, without carrying any open detail routes.
        navigation.dispatch({ ...CommonActions.reset({ ...shell, index: 0, routes: [{ name }] }), target: shell.key });
      } else {
        router.replace(href as Href);
      }
      return;
    }
    if (mode === 'sidebar') {
      if (samePath) {
        pendingScroll.current = null;
        if (destination === '/settings' && section !== undefined) {
          router.push(href as Href);
          return;
        }
        scrollActiveWebSceneToTop();
      } else {
        pendingScroll.current = destination;
      }
    } else {
      pendingScroll.current = null;
    }
    if (samePath) return;
    if (replace) router.replace(href as Href);
    else router.push(href as Href);
  }, [navigation, pathname, router, section]);
  return <NavigationContext.Provider value={navigate}>{children}</NavigationContext.Provider>;
}
