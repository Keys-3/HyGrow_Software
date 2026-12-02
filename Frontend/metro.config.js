const { getDefaultConfig } = require('expo/metro-config');
const http = require('node:http');
const https = require('node:https');

const config = getDefaultConfig(__dirname);

config.resolver.extraNodeModules = {
  ...config.resolver.extraNodeModules,
  punycode: require.resolve('punycode/'),
};

if (process.env.EXPO_PUBLIC_HYGROW_DATA_BACKEND !== 'firebase') {
  const target = new URL(process.env.EXPO_PUBLIC_BACKEND_URL || 'http://localhost:3000');
  if (!['http:', 'https:'].includes(target.protocol) || target.origin !== target.href.slice(0, -1)) {
    throw new Error('EXPO_PUBLIC_BACKEND_URL must be an API origin without credentials, a path, or a query.');
  }
  if (target.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(target.hostname)) {
    throw new Error('Use HTTPS for hosted APIs and a loopback address for a local HTTP API.');
  }
  if (target.hostname === 'hygrow.onrender.com') {
    throw new Error('Set EXPO_PUBLIC_BACKEND_URL to a Coolify or local Postgres API origin.');
  }
  const transport = target.protocol === 'https:' ? https : http;
  const { enhanceMiddleware } = config.server ?? {};
  config.server ??= {};
  config.server.enhanceMiddleware = (middleware, server) => {
    const next = enhanceMiddleware ? enhanceMiddleware(middleware, server) : middleware;
    return (req, res, callback) => {
      if (!/^\/(?:api(?:\/|\?|$)|(?:chat|growth|readyz)(?:\?|$))/.test(req.url || '')) {
        return next(req, res, callback);
      }
      const headers = {};
      for (const name of ['authorization', 'content-type', 'content-length', 'accept']) {
        if (req.headers[name]) headers[name] = req.headers[name];
      }
      const upstream = transport.request(target, { method: req.method, path: req.url, headers }, response => {
        for (const name of ['content-type', 'cache-control', 'content-length', 'retry-after']) {
          if (response.headers[name]) res.setHeader(name, response.headers[name]);
        }
        res.statusCode = response.statusCode;
        response.on('error', () => res.destroy());
        response.pipe(res);
      });
      upstream.setTimeout(120000, () => upstream.destroy());
      res.on('close', () => upstream.destroy());
      upstream.on('error', () => {
        if (res.headersSent) return res.destroy();
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: 'The configured HyGrow API is unavailable.' }));
      });
      req.pipe(upstream);
    };
  };
}

module.exports = config;

