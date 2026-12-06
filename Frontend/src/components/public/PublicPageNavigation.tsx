import { useEffect, useRef, type ComponentProps } from 'react';
import { Link, useIsFocused, usePathname, useRouter, type Href } from 'expo-router';
import { useRoute } from 'expo-router/react-navigation';
import { Platform } from 'react-native';
import useAuth, { signedInHomePath } from '../../hooks/useAuth';

const publicPages: Partial<Record<string, () => Promise<unknown>>> = {
  '/': () => import('../../../app/index'),
  '/products': () => import('../../../app/products'),
  '/blogs': () => import('../../../app/blogs'),
  '/faq': () => import('../../../app/faq'),
  '/contact': () => import('../../../app/contact'),
};

export function usePublicAccountDestination() {
  const { user, isAuthenticated } = useAuth();
  if (!isAuthenticated || !user) return { href: '/login' as const, label: 'Sign in', role: undefined };
  const href = signedInHomePath(user.role);
  return { href, label: user.role === 'customer' ? 'Marketplace' : 'Dashboard', role: user.role };
}

type LinkPress = Parameters<NonNullable<ComponentProps<typeof Link>['onPress']>>[0];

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

  const link = (href: Extract<Href, string>) => ({
    href,
    asChild: true as const,
    push: true,
    onPress(event: LinkPress) {
      if (Platform.OS !== 'web' || event.defaultPrevented || !('button' in event) ||
          event.button !== 0 || event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return;

      const id = ++requestId.current;
      if (pathname === href) {
        event.preventDefault();
        return;
      }
      const loadPage = publicPages[href];
      if (!loadPage) return;

      // Keep the active page visible while Metro loads the destination.
      event.preventDefault();
      void loadPage().catch(() => undefined).then(() => {
        if (id === requestId.current) router.push(href, { inTransition: true });
      });
    },
  });

  return { warm, link, routeName: name, focused };
}
