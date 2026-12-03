import { CryptoDigestAlgorithm, CryptoEncoding, digestStringAsync, getRandomBytesAsync } from 'expo-crypto';
import { openAuthSessionAsync } from 'expo-web-browser';
import { Platform } from 'react-native';
import { coolifyAccountUrl } from './coolifyAccountPlatform';
import type { CoolifyGoogleMobileCode, CoolifyGoogleMobilePurpose, CoolifyGoogleRole } from './coolifyGoogleMobile';

export const coolifyGoogleMobileAvailable = Platform.OS === 'ios' || Platform.OS === 'android';

const callbackUrl = 'hygrow-auth://google-mobile';
const codePattern = /^[A-Za-z0-9_-]{43}$/;
let sessionOpen = false;

function base64url(base64: string) {
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function returnedCode(url: string, state: string) {
  if (!url.startsWith(`${callbackUrl}?`) || url.includes('#')) return null;
  const query = new URL(url).searchParams;
  const codes = query.getAll('code');
  const states = query.getAll('state');
  return codes.length === 1 && codePattern.test(codes[0]) && states.length === 1 && states[0] === state ? codes[0] : null;
}

export async function openCoolifyGoogleMobile(role?: CoolifyGoogleRole, purpose?: CoolifyGoogleMobilePurpose): Promise<CoolifyGoogleMobileCode | null> {
  if (!coolifyGoogleMobileAvailable) throw new Error('Mobile Google sign-in is unavailable on this platform.');
  if (role !== undefined && role !== 'farmer' && role !== 'customer') throw new Error('Choose Farmer or Customer.');
  if (purpose !== undefined && ((purpose !== 'password' && purpose !== 'account') || role !== undefined)) {
    throw new Error('This Google verification request is invalid.');
  }
  if (sessionOpen) throw new Error('Google sign-in is already open.');
  sessionOpen = true;
  try {
    const [verifierBytes, stateBytes] = await Promise.all([getRandomBytesAsync(32), getRandomBytesAsync(32)]);
    const verifier = Array.from(verifierBytes, byte => byte.toString(16).padStart(2, '0')).join('');
    const stateSeed = Array.from(stateBytes, byte => byte.toString(16).padStart(2, '0')).join('');
    const [proofDigest, stateDigest] = await Promise.all([verifier, stateSeed].map(value =>
      digestStringAsync(CryptoDigestAlgorithm.SHA256, value, { encoding: CryptoEncoding.BASE64 })));
    const target = new URL(coolifyAccountUrl('/google-mobile'));
    const state = base64url(stateDigest);
    target.searchParams.set('challenge', base64url(proofDigest));
    target.searchParams.set('state', state);
    if (role) target.searchParams.set('role', role);
    if (purpose) target.searchParams.set('purpose', purpose);
    const result = await openAuthSessionAsync(target.toString(), callbackUrl);
    if (result.type === 'dismiss' || result.type === 'cancel') return null;
    const code = result.type === 'success' && returnedCode(result.url, state);
    if (!code) throw new Error('Google sign-in did not return a valid response. Try again.');
    return { code, verifier };
  } finally {
    sessionOpen = false;
  }
}
