import type { FirebaseApp } from 'firebase/app';
import type { Auth } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';
import type { FirebaseStorage } from 'firebase/storage';

// Legacy modules still import this adapter. The current app only connects to the HyGrow API.
export const auth = null as unknown as Auth;
export const db = null as unknown as Firestore;
export const storage = null as unknown as FirebaseStorage;
const app = null as unknown as FirebaseApp;
export default app;
