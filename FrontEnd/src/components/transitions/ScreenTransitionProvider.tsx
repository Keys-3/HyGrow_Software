import React, { createContext, useCallback, useContext } from 'react';
import { usePathname, useRouter, type Href } from 'expo-router';

export const SCREEN_TRANSITION = { detailPushMs: 140 } as const;
type Navigate = (href: string, label?: string, mode?: 'section' | 'tab', replace?: boolean) => void;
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
  const navigate = useCallback<Navigate>((href, _label, _mode, replace = false) => {
    if (!href || normalize(href) === normalize(pathname)) return;
    if (replace) router.replace(href as Href);
    else router.push(href as Href);
  }, [pathname, router]);
  return <NavigationContext.Provider value={navigate}>{children}</NavigationContext.Provider>;
}
