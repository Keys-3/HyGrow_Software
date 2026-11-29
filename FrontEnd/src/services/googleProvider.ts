import { GoogleAuthProvider, linkWithPopup, reauthenticateWithPopup, signInWithPopup, type User } from 'firebase/auth';
import { auth } from '../../firebase';

export const googleConfigured = true;
const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: 'select_account' });

export const signInWithGoogle = () => signInWithPopup(auth, provider);
export const linkGoogle = (user: User) => linkWithPopup(user, provider);
export const reauthenticateGoogle = (user: User) => reauthenticateWithPopup(user, provider);
