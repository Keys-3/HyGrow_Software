// Expo WebBrowser consumes this callback. Keep the current screen when Android also sends it to Expo Router.
export function redirectSystemPath({ path }: { path: string }) {
  const callback = 'hygrow-auth://google-mobile';
  return path === callback || path.startsWith(`${callback}?`) || path.startsWith(`${callback}#`)
    ? null : path;
}
