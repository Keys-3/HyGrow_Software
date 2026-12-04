import { useEffect, useRef } from 'react';
import { useIsFocused, usePathname, useRouter, type Href } from 'expo-router';
import { useRoute } from 'expo-router/react-navigation';
import { Platform } from 'react-native';

const publicPages: Partial<Record<string, () => Promise<unknown>>> = {
  '/home': () => import('../../../app/home'),
  '/products': () => import('../../../app/products'),
  '/blogs': () => import('../../../app/blogs'),
  '/faq': () => import('../../../app/faq'),
  '/contact': () => import('../../../app/contact'),
};

export function usePublicPageNavigation() {
  const { name } = useRoute();
  const focused = useIsFocused();
  const pathname = usePathname();
  const router = useRouter();
  const requestId = useRef(0);

  useEffect(() => () => { requestId.current += 1; }, [pathname]);

  const warm = (path: string) => {
    if (Platform.OS === 'web' && path !== pathname) void publicPages[path]?.().catch(() => {});
  };

  const open = (path: string, fallback: () => void) => {
    const id = ++requestId.current;
    const loadPage = publicPages[path];
    if (Platform.OS !== 'web' || !loadPage || pathname === path) {
      fallback();
      return;
    }

    // Expo's web stack can hide the current screen before a lazy route resolves.
    // Load the same Metro module before changing the active route.
    void loadPage().catch(() => undefined).then(() => {
      if (id === requestId.current) router.push(path as Href, { inTransition: true });
    });
  };

  return { warm, open, routeName: name, focused };
}
