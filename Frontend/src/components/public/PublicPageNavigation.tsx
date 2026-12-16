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
  return { href, label: user.role === 'customer' ? 'Marketplace' : user.role === 'admin' ? 'Management' : 'Dashboard', role: user.role };
}

type LinkPress = Parameters<NonNullable<ComponentProps<typeof Link>['onPress']>>[0];

// Keep the outgoing page visible until Expo commits the focused tour.
function showHome(navigate: () => void) {
  if (document.hidden || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    navigate();
    return;
  }
  const root = document.documentElement;
  const cleanup = () => { delete root.dataset.hgHome; };
  if (!document.startViewTransition) {
    root.dataset.hgHome = 'enter';
    navigate();
    window.setTimeout(cleanup, 600);
    return;
  }
  root.dataset.hgHome = 'crossfade';
  const transition = document.startViewTransition(() => new Promise<void>(resolve => {
    const finish = () => {
      observer.disconnect();
      window.clearTimeout(timeout);
      resolve();
    };
    const observe = () => {
      if (document.querySelector('.hg-tour[data-home-active="true"]')) finish();
    };
    const observer = new MutationObserver(observe);
    const timeout = window.setTimeout(finish, 850);
    observer.observe(root, { childList:true, subtree:true, attributes:true, attributeFilter:['data-home-active'] });
    navigate();
    observe();
  }));
  void transition.ready.catch(() => {});
  void transition.finished.then(cleanup, cleanup);
}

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
        if (id !== requestId.current) return;
        const navigate = () => router.push(href, { inTransition: true });
        if (href === '/') showHome(navigate);
        else navigate();
      });
    },
  });

  return { warm, link, routeName: name, focused };
}
