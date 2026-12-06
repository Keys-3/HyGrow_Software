import { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { fetchCoolifyGoogleChallenge } from '../services/coolifyAccount';
import { spacing, useThemeColors } from '../theme/theme';

let loadingIdentity;
function loadGoogleIdentity() {
  if (window.google?.accounts?.id) return Promise.resolve(window.google.accounts.id);
  loadingIdentity ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = () => window.google?.accounts?.id
      ? resolve(window.google.accounts.id)
      : reject(new Error('Google sign-in could not load.'));
    script.onerror = () => { script.remove(); reject(new Error('Google sign-in could not load.')); };
    document.head.appendChild(script);
  }).catch(error => { loadingIdentity = undefined; throw error; });
  return loadingIdentity;
}

/** @param {{ mode?: 'signin' | 'signup', onCredential: (credential: string, nonce: string) => Promise<unknown>, onError: (error: Error) => void, onAvailable?: () => void, onUnavailable?: (error: Error) => void }} props */
export default function CoolifyGoogleButton({ mode = 'signin', onCredential, onError, onAvailable, onUnavailable = onError }) {
  const theme = useThemeColors();
  const host = useRef(null);
  const callbacks = useRef({ onCredential, onError, onAvailable, onUnavailable });
  callbacks.current = { onCredential, onError, onAvailable, onUnavailable };
  const [attempt, setAttempt] = useState(0);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (Platform.OS !== 'web') return undefined;
    let current = true;
    let busy = false;
    const container = host.current;
    async function render() {
      const challenge = await fetchCoolifyGoogleChallenge();
      if (!current || !container) return;
      if (!challenge) throw new Error('Google sign-in is temporarily unavailable. Try again later.');
      const google = await loadGoogleIdentity();
      if (!current) return;
      callbacks.current.onAvailable?.();
      google.initialize({
        client_id: challenge.clientId,
        nonce: challenge.nonce,
        ux_mode: 'popup',
        callback: async ({ credential }) => {
          if (!current || busy || typeof credential !== 'string') return;
          busy = true;
          try { await callbacks.current.onCredential(credential, challenge.nonce); }
          catch (error) { if (current) callbacks.current.onError(error); }
          finally { if (current) setAttempt(value => value + 1); }
        },
      });
      container.replaceChildren();
      // Google's iframe uses a light canvas. Keep its transparent margins over the HyGrow theme.
      container.style.colorScheme = 'light';
      google.renderButton(container, {
        type: 'standard', theme: theme.isDarkMode ? 'filled_black' : 'outline', size: 'large',
        shape: 'rectangular', text: mode === 'signup' ? 'signup_with' : 'continue_with',
        width: Math.min(320, Math.max(200, container.parentElement?.clientWidth || 280)),
      });
      setVisible(true);
    }
    void render().catch(error => { if (current) callbacks.current.onUnavailable(error); });
    return () => { current = false; container?.replaceChildren(); };
  }, [attempt, mode, theme.isDarkMode]);

  if (Platform.OS !== 'web') return null;
  return <View ref={host} style={[styles.button, !visible && styles.waiting]} />;
}

const styles = StyleSheet.create({
  button: { alignItems: 'center', marginTop: spacing.md, minHeight: 44, width: '100%' },
  waiting: { minHeight: 0, height: 0, marginTop: 0 },
});
