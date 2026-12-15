import { readFile, writeFile } from 'node:fs/promises';
import { publicPages, siteOrigin, socialImage } from './src/utils/publicSeo.mjs';

const dist = new URL('./dist/', import.meta.url);
const template = await readFile(new URL('index.html', dist), 'utf8');
const escape = text => text.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const meta = (type, field, value) => '<meta ' + type + '="' + field + '" content="' + escape(value) + '" />';
const publicLinks = Object.entries(publicPages).map(([path, page]) =>
  '<a href="' + path + '">' + escape(page.nav) + '</a>').join(' ');

function render(path, page) {
  const heading = page?.title ?? 'HyGrow';
  const canonical = page && siteOrigin + path;
  const head = [
    '<title>' + escape(heading) + '</title>',
    meta('name', 'robots', page ? 'index, follow' : 'noindex, follow'),
  ];
  if (page) {
    head.push(
      '<link rel="canonical" href="' + canonical + '" />',
      meta('name', 'description', page.description),
      meta('property', 'og:title', page.title),
      meta('property', 'og:description', page.description),
      meta('property', 'og:url', canonical),
      meta('name', 'twitter:card', 'summary_large_image'),
      meta('name', 'twitter:title', page.title),
      meta('name', 'twitter:description', page.description),
      meta('name', 'twitter:image', socialImage),
    );
    if (path === '/') {
      head.push('<script type="application/ld+json">' +
        JSON.stringify({ '@context': 'https://schema.org', '@type': 'WebSite', name: 'HyGrow', url: canonical }) +
        '</script>');
    }
    // Start only the public catalog while the browser downloads the application.
    if (path === '/market') {
      head.push('<script>if (window.fetch && window.AbortSignal && AbortSignal.timeout) {' +
        'window.__hgCatalog={started:Date.now(),request:fetch("/api/marketplace/listings",{' +
        'credentials:"omit",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(5500)' +
        '}).catch(function(){return null})}}</script>');
    }
    head.push('<style>.public-summary{box-sizing:border-box;width:100%;overflow:auto;padding:3rem max(1.5rem,8vw);' +
      'background:#faf5eb;color:#2c251e;font:1rem/1.55 system-ui,sans-serif}.public-summary h1{font-size:clamp(2rem,6vw,4rem);line-height:1.1}' +
      '.public-summary nav{display:flex;flex-wrap:wrap;gap:.5rem 1.25rem}.public-summary a{color:#89400c}' +
      '@media(prefers-color-scheme:dark){.public-summary{background:#101010;color:#faf7ef}.public-summary a{color:#ffc181}}</style>');
  }
  let html = template.replace(/<meta\s+(?:name="description"|property="og:(?:title|url|description)")\s+[^>]+>\s*/g, '');
  html = html.replace(/<title>[^<]*<\/title>/, () => head.join('\n    '));
  if (page) {
    const summary = '<div class="public-summary"><nav aria-label="HyGrow pages">' + publicLinks +
      '</nav><main><h1>' + escape(page.heading) + '</h1><p>' + escape(page.description) + '</p></main></div>';
    if (!html.includes('<div id="root"></div>')) throw new Error('Expo shell is missing the root element.');
    html = html.replace('<div id="root"></div>', '<div id="root">' + summary + '</div>');
    html = html.replace(/<noscript>[\s\S]*?<\/noscript>/, '');
  }
  return html;
}

await writeFile(new URL('app-shell.html', dist), render(null, null));
for (const [path, page] of Object.entries(publicPages)) {
  const filename = path === '/' ? 'index.html' : path.slice(1) + '.html';
  await writeFile(new URL(filename, dist), render(path, page));
}
await writeFile(new URL('home.html', dist), render('/', publicPages['/']));
await writeFile(new URL('robots.txt', dist), 'User-agent: *\nDisallow: /api/\nSitemap: ' + siteOrigin + '/sitemap.xml\n');
await writeFile(new URL('sitemap.xml', dist), '<?xml version="1.0" encoding="UTF-8"?>\n' +
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  Object.keys(publicPages).map(path => '  <url><loc>' + siteOrigin + path + '</loc></url>').join('\n') +
  '\n</urlset>\n');
