export const siteOrigin = 'https://hygrow-india.duckdns.org';
export const socialImage = siteOrigin + '/social/hygrow-link-preview-v2.jpg';

export const publicPages = {
  '/': {
    nav: 'Home',
    title: 'HyGrow | Hydroponic Monitoring and Marketplace',
    heading: 'Monitor your hydroponic farm',
    description: 'Monitor hydroponic sensors, track crop growth and harvests, and find fresh produce from local growers on HyGrow.',
  },
  '/products': {
    nav: 'Technology',
    title: 'Hydroponic Sensors and Crop Monitoring | HyGrow',
    heading: 'Tools for hydroponic growers',
    description: 'Explore HyGrow’s hydroponic monitoring board, live sensor dashboard, device calibration, and crop logs.',
  },
  '/blogs': {
    nav: 'Research',
    title: 'Hydroponics Research and Growing Guides | HyGrow',
    heading: 'HyGrow Research and Knowledge',
    description: 'Read HyGrow’s hydroponics research, grow system notes, and guides on pH, nutrients, and sensor readings.',
  },
  '/faq': {
    nav: 'FAQ',
    title: 'Hydroponics and Device Setup FAQ | HyGrow',
    heading: 'Frequently asked questions',
    description: 'Get answers about pairing a HyGrow board, hydroponic sensors, crop logs, and local produce orders.',
  },
  '/contact': {
    nav: 'Contact',
    title: 'Contact HyGrow | Device and Grower Support',
    heading: 'Connect with HyGrow engineers',
    description: 'Ask the HyGrow team about device setup, hydroponic monitoring, partnerships, or Marketplace support.',
  },
  '/market': {
    nav: 'Marketplace',
    title: 'Marketplace for Fresh Local Produce | HyGrow',
    heading: 'HyGrow Marketplace',
    description: 'Browse fresh produce grown by local farmers on the HyGrow Marketplace.',
  },
};

export const getPublicPath = pathname => {
  const path = pathname.replace(/\/+$/, '') || '/';
  return path === '/home' ? '/' : path;
};
