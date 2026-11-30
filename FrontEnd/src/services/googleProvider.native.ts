import { GoogleAuthProvider, linkWithCredential, reauthenticateWithCredential, signInWithCredential, type User } from 'firebase/auth';
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';
import { auth } from '../../firebase';
import googleOAuth from '../../googleOAuth.json';

const ios = Platform.OS === 'ios';
const usesRegisteredAndroidCertificate = Platform.OS === 'android'
  && requireOptionalNativeModule<{ signingCertificateSha256?: () => string | null }>('HyGrowDevice')
    ?.signingCertificateSha256?.() === googleOAuth.androidReleaseCertificateSha256;
const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim()
  || (ios || usesRegisteredAndroidCertificate ? googleOAuth.webClientId : undefined);
const iosClientId = ios ? (process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID?.trim() || googleOAuth.iosClientId) : undefined;
const validClientId = (id?: string) => typeof id === 'string' && /^[0-9]+-[a-z0-9-]+\.apps\.googleusercontent\.com$/i.test(id);
export const googleConfigured = validClientId(webClientId) && (!ios || validClientId(iosClientId));
export function startGoogleAccount() {
  throw new Error('The Google account page is only used on web.');
}
export function onGoogleAccountUpdated() {
  return () => {};
}

async function googleCredential() {
  if (!googleConfigured) throw new Error('Google sign-in is unavailable in this build.');
  const { GoogleSignin, isSuccessResponse } = await import('@react-native-google-signin/google-signin');
  GoogleSignin.configure({ webClientId, iosClientId });
  if (Platform.OS === 'android') await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  const result = await GoogleSignin.signIn();
  if (!isSuccessResponse(result)) throw Object.assign(new Error('Sign-in canceled.'), { code: 'auth/popup-closed-by-user' });
  if (!result.data.idToken) throw new Error('Google did not return a sign-in token.');
  return GoogleAuthProvider.credential(result.data.idToken);
}

export const signInWithGoogle = async () => {
  const credential = await googleCredential();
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
