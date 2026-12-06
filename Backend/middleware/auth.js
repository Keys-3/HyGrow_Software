export function createRequireAuth(verify) {
  return async function requireAuth(req, res, next) {
    if (req.user?.uid) return next();
    const match = /^Bearer ([^\s]+)$/i.exec(req.headers.authorization || '');
    if (!match) return res.status(401).json({ success: false, message: 'Authentication required.' });
    try {
      const user = await verify(match[1]);
      if (!user?.uid) throw new Error('Invalid identity');
      req.user = user;
      next();
    } catch {
      res.status(401).json({ success: false, message: 'Invalid or expired authentication token.' });
    }
  };
}

export function requireAccount(req, res, next) {
  if (req.user?.hygrowDevice === true) return res.status(403).json({ success: false, message: 'A user account is required.' });
  next();
}
