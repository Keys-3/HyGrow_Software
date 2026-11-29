import type { FirebaseApp } from 'firebase/app';
import * as firebaseAuth from 'firebase/auth';
import AsyncStorage from '@react-native-async-storage/async-storage';

// Firebase's shared declarations omit this export from its React Native entry point.
const nativeAuth = firebaseAuth as typeof firebaseAuth & {
  getReactNativePersistence(storage: typeof AsyncStorage): firebaseAuth.Persistence;
};
const persistence = nativeAuth.getReactNativePersistence(AsyncStorage);

export function createFirebaseAuth(app: FirebaseApp) {
  try {
    return nativeAuth.initializeAuth(app, { persistence });
  } catch (error) {
    if ((error as { code?: string }).code === 'auth/already-initialized') return nativeAuth.getAuth(app);
    throw error;
  }
}
