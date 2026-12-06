import { usePathname } from 'expo-router';
import { useEffect } from 'react';
import { getPublicPath, publicPages, siteOrigin } from '../../utils/publicSeo.mjs';

export function PublicPageSeo() {
  const pathname = usePathname();
  useEffect(() => {
    if (!pathname || typeof document === 'undefined') return;
    const path = getPublicPath(pathname);
    const page = Object.hasOwn(publicPages, path) ? publicPages[path] : undefined;
    if (page) document.title = page.title;

    function update(selector, tag, attributes, value, key = 'content') {
      let element = document.head.querySelector(selector);
      if (!value) {
        element?.remove();
        return;
      }
      if (!element) {
        element = document.createElement(tag);
        for (const [name, attribute] of Object.entries(attributes)) element.setAttribute(name, attribute);
        document.head.append(element);
      }
      element.setAttribute(key, value);
    }

    const canonical = page && siteOrigin + path;
    update('link[rel="canonical"]', 'link', { rel: 'canonical' }, canonical, 'href');
    update('meta[name="robots"]', 'meta', { name: 'robots' }, page ? 'index, follow' : 'noindex, follow');
    for (const [field, value] of [['description', page?.description], ['twitter:title', page?.title], ['twitter:description', page?.description]]) {
      update('meta[name="' + field + '"]', 'meta', { name: field }, value);
    }
    for (const [field, value] of [['og:title', page?.title], ['og:description', page?.description], ['og:url', canonical]]) {
      update('meta[property="' + field + '"]', 'meta', { property: field }, value);
    }
  }, [pathname]);
  return null;
}
