import { initializeApp, getApps, getApp } from "firebase/app";
import { createFirebaseAuth } from "./src/services/firebaseAuth";
import { getFirestore, initializeFirestore, memoryLocalCache } from "firebase/firestore";
import { getStorage } from "firebase/storage";
import type { FirebaseApp } from "firebase/app";
import type { Auth } from "firebase/auth";
import type { Firestore } from "firebase/firestore";
import type { FirebaseStorage } from "firebase/storage";
import { Platform } from "react-native";

const firebaseConfig = {
  apiKey: "AIzaSyAsW3UdiapN41zCfAd5Wi_kQNzLzojeORk",
  authDomain: "farm-help-383f1.firebaseapp.com",
  projectId: "farm-help-383f1",
  storageBucket: "farm-help-383f1.appspot.com",
  messagingSenderId: "149037929627",
  appId: "1:149037929627:web:eee26088fc7342420f623e",
  measurementId: "G-45ERXPGKTZ"
};

const isolatedWeb = Platform.OS === 'web' && process.env.EXPO_PUBLIC_HYGROW_DATA_BACKEND === 'postgres';
const app = (isolatedWeb ? null : getApps().length === 0 ? initializeApp(firebaseConfig) : getApp()) as FirebaseApp;

const auth = (app ? createFirebaseAuth(app) : null) as Auth;

export { auth };
let firestoreDb = null as unknown as Firestore;
if (app) try {
  firestoreDb = initializeFirestore(app, {
    localCache: memoryLocalCache(),
    experimentalAutoDetectLongPolling: true
  });
} catch (e) {
  firestoreDb = getFirestore(app);
}
export const db = firestoreDb;
export const storage = (app ? getStorage(app) : null) as FirebaseStorage;

export default app;
