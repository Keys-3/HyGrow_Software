import { Router } from 'express';
import { FieldValue } from 'firebase-admin/firestore';
import { getAuth, getDatabase } from '../services/firebase.js';
import { HttpError } from '../utils/errors.js';

const google = 'google.com';
const emailInUse = 'This email already belongs to a HyGrow account. Sign in with your existing method and link Google in Settings.';

export function createAccountsRouter({ getAuth: auth = getAuth, getDatabase: database = getDatabase } = {}) {
  const router = Router();

  router.post('/google-profile', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const { uid, firebase } = req.user;
    const subjects = firebase?.identities?.[google];
    if (firebase?.sign_in_provider !== google || !Array.isArray(subjects)) {
      throw new HttpError(403, 'Sign in with Google before completing your profile.');
    }

    const role = req.body?.role;
    if (role !== 'farmer' && role !== 'customer') throw new HttpError(400, 'Select a farmer or buyer account.');

    const identities = await auth();
    const user = await identities.getUser(uid);
    const provider = user.providerData.find(identity => identity.providerId === google && subjects.includes(identity.uid));
    if (!provider) throw new HttpError(403, 'Google did not verify this account. Sign in again.');

    const db = await database();
    const profiles = db.collection('users');
    const profile = profiles.doc(uid);
    if ((await profile.get()).exists) return res.json({ success: true, created: false });

    // Firebase can omit the primary email when multiple accounts per email are enabled.
    const email = provider.email?.trim().toLowerCase();
    if (!email || email.length > 320) throw new HttpError(422, 'Google did not share an email address. Sign in with Google and allow HyGrow to access your email.');
    const { users } = await identities.getUsers([{ email }]);
    if (users.some(owner => owner.uid !== uid)) throw new HttpError(409, emailInUse);

    const name = (provider.displayName?.trim() || user.displayName?.trim() || email.split('@')[0] || 'HyGrow member').slice(0, 100);
    const created = await db.runTransaction(async transaction => {
      if ((await transaction.get(profile)).exists) return false;
      const matchingProfiles = await transaction.get(profiles.where('email', '==', email).limit(1));
      if (!matchingProfiles.empty) throw new HttpError(409, emailInUse);
      transaction.create(profile, { uid, email, name, role, createdAt: FieldValue.serverTimestamp() });
      return true;
    });
    return res.status(created ? 201 : 200).json({ success: true, created });
  });

  return router;
}
