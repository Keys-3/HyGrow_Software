import { createRequireAuth } from './auth.js';

// Account recovery, verification and sign-out must work before workspace access.
// Read proof from the server for every protected request, never from client claims.
export function createAccountAccess({ accounts, phoneVerification, requirePhone = false }) {
  async function profile(user) {
    if (!requirePhone) return user;
    const status = await phoneVerification.status(user);
    return { ...user, phoneVerificationRequired: true, phoneVerified: status.verified };
  }

  const authenticate = createRequireAuth(token => accounts.verifyToken(token));
  function verified(req, res, next) {
    if (req.user.hygrowDevice === true) return next();
    if (req.user.emailVerified !== true) {
      return res.status(403).json({ success: false, message: 'Verify your email to continue.' });
    }
    if (!requirePhone) return next();
    return profile(req.user).then(user => {
      if (!user.phoneVerified) return res.status(403).json({ success: false, message: 'Verify your phone number to continue.' });
      next();
    }).catch(next);
  }
  return {
    profile,
    async session(result) {
      return result?.user ? { ...result, user: await profile(result.user) } : result;
    },
    authenticate: (req, res, next) => authenticate(req, res, () => verified(req, res, next)),
    withDevices(credentials) {
      const deviceOrUser = createRequireAuth(token => token.startsWith('hgd1.')
        ? credentials.verify(token) : accounts.verifyToken(token));
      return (req, res, next) => deviceOrUser(req, res, () => verified(req, res, next));
    },
  };
}
