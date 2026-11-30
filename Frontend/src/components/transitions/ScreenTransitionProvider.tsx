import React, { createContext, useCallback, useContext } from 'react';
import { useNavigationContainerRef, usePathname, useRouter, type Href } from 'expo-router';
import { CommonActions } from 'expo-router/react-navigation';
import { Platform } from 'react-native';

export const SCREEN_TRANSITION = { detailPushMs: 140 } as const;
type Navigate = (href: string, label?: string, mode?: 'section' | 'tab' | 'sidebar', replace?: boolean) => void;
const NavigationContext = createContext<Navigate | null>(null);
export function useNavigationTransition() {
  const navigate = useContext(NavigationContext);
  if (!navigate) throw new Error('useNavigationTransition requires ScreenTransitionProvider.');
  return navigate;
}
const normalize = (path: string) => path.replace(/\/\([^/]+\)(?=\/|$)/g, '').replace(/\/$/, '') || '/';

export function ScreenTransitionProvider({ children }: React.PropsWithChildren) {
  const router = useRouter();
  const pathname = usePathname();
  const navigation = useNavigationContainerRef();
  const navigate = useCallback<Navigate>((href, _label, mode, replace = false) => {
    if (!href) return;
    const destination = normalize(href);
    if (mode === 'sidebar' && Platform.OS !== 'web') {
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
    if (destination === normalize(pathname)) return;
    if (replace) router.replace(href as Href);
    else router.push(href as Href);
  }, [navigation, pathname, router]);
  return <NavigationContext.Provider value={navigate}>{children}</NavigationContext.Provider>;
}
