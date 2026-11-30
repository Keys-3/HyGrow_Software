import { GoogleAuthProvider, linkWithCredential, reauthenticateWithCredential, signInWithCredential, type User } from 'firebase/auth';
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';
import { auth } from '../../firebase';
import googleOAuth from '../../googleOAuth.json';

const ios = Platform.OS === 'ios';
const clientIdSuffix = '.apps.googleusercontent.com';
const usesRegisteredAndroidCertificate = Platform.OS === 'android'
  && requireOptionalNativeModule<{ signingCertificateSha256?: () => string | null }>('HyGrowDevice')
    ?.signingCertificateSha256?.() === googleOAuth.androidReleaseCertificateSha256;
const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim()
  || (usesRegisteredAndroidCertificate ? googleOAuth.webClientId : undefined);
const iosClientId = ios ? (process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID?.trim() || googleOAuth.iosClientId) : undefined;
const validClientId = (id?: string) => typeof id === 'string' && /^[0-9]+-[a-z0-9-]+\.apps\.googleusercontent\.com$/i.test(id);
export const googleConfigured = validClientId(ios ? iosClientId : webClientId);
export function startGoogleAccount() {
  throw new Error('The Google account page is only used on web.');
}
export function onGoogleAccountUpdated() {
  return () => {};
}

function credentialError(code: string) {
  return Object.assign(new Error('Could not complete Google sign-in.'), { code });
}

async function iosGoogleCredential(clientId: string) {
  const { AuthRequest, exchangeCodeAsync } = await import('expo-auth-session');
  const redirectUri = `com.googleusercontent.apps.${clientId.slice(0, -clientIdSuffix.length)}:/oauth2callback`;
  const discovery = {
    authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenEndpoint: 'https://oauth2.googleapis.com/token',
  };
  // Use the system authentication session without the Google SDK's Keychain
  // storage. Firebase persists the resulting HyGrow session as usual.
  const request = new AuthRequest({
    clientId,
    redirectUri,
    scopes: ['openid', 'email', 'profile'],
    usePKCE: true,
    extraParams: { prompt: 'select_account' },
  });
  const result = await request.promptAsync(discovery);
  if (result.type === 'cancel' || result.type === 'dismiss') {
    throw credentialError('auth/popup-closed-by-user');
  }
  if (result.type !== 'success' || !result.params.code || !request.codeVerifier) {
    throw credentialError('hygrow/google-callback-failed');
  }
  const token = await exchangeCodeAsync({
    clientId,
    redirectUri,
    code: result.params.code,
    extraParams: { code_verifier: request.codeVerifier },
  }, discovery).catch(() => { throw credentialError('hygrow/google-token-exchange'); });
  if (!token.idToken) throw credentialError('hygrow/google-token-exchange');
  return GoogleAuthProvider.credential(token.idToken, token.accessToken);
}

async function googleCredential() {
  if (!googleConfigured) throw new Error('Google sign-in is unavailable in this build.');
  if (iosClientId) return iosGoogleCredential(iosClientId);
  const { GoogleSignin, isSuccessResponse } = await import('@react-native-google-signin/google-signin');
  GoogleSignin.configure({ webClientId });
  if (Platform.OS === 'android') await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  const result = await GoogleSignin.signIn();
  if (!isSuccessResponse(result)) throw Object.assign(new Error('Sign-in canceled.'), { code: 'auth/popup-closed-by-user' });
  if (!result.data.idToken) throw new Error('Google did not return a sign-in token.');
  return GoogleAuthProvider.credential(result.data.idToken);
}

export const signInWithGoogle = async () => {
  const previousUser = auth.currentUser;
  const credential = await googleCredential();
  if (auth.currentUser !== previousUser) throw credentialError('hygrow/google-session-changed');
  return signInWithCredential(auth, credential);
};
export const linkGoogle = async (user: User) => {
  const credential = await googleCredential();
  if (auth.currentUser?.uid !== user.uid) throw new Error('Your session changed. Try again.');
  return linkWithCredential(user, credential);
};
export const reauthenticateGoogle = async (user: User) => {
  const credential = await googleCredential();
  if (auth.currentUser?.uid !== user.uid) throw new Error('Your session changed. Try again.');
  return reauthenticateWithCredential(user, credential);
};
