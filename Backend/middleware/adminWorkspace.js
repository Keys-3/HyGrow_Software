import { HttpError } from '../utils/errors.js';

const accountId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const id = '[a-z0-9_-]+';
const device = '/devices/' + id;
const cycle = device + '/cycles/' + id;
const rules = {
  chat: [
    [['GET'], /^\/api\/chat\/workspace\/(?:conversations(?:\/[a-z0-9-]+)?|suggestions)$/i, ['farmer']],
    [['POST'], /^\/api\/chat\/workspace$/i, ['farmer']],
    [['PATCH', 'DELETE'], /^\/api\/chat\/workspace\/conversations\/[a-z0-9-]+$/i, ['farmer']],
  ],
  market: [
    [['GET', 'POST'], /^\/inventory$/i, ['farmer']],
    [['GET'], /^\/inventory\/listings$/i, ['farmer']],
    [['GET'], /^\/inventory\/[a-z0-9-]+\/photo$/i, ['farmer']],
    [['GET', 'PATCH', 'DELETE'], /^\/inventory\/[a-z0-9-]+$/i, ['farmer']],
    [['POST', 'DELETE'], /^\/inventory\/[a-z0-9-]+\/listing$/i, ['farmer']],
    [['GET'], /^\/orders(?:\/[a-z0-9-]+)?$/i, ['farmer', 'customer']],
    [['PATCH'], /^\/orders\/[a-z0-9-]+\/status$/i, ['farmer', 'customer']],
    [['POST'], /^\/orders(?:\/cart)?$/i, ['customer']],
    [['GET', 'POST'], /^\/cart$/i, ['customer']],
    [['PATCH', 'DELETE'], /^\/cart\/[a-z0-9-]+$/i, ['customer']],
    [['POST'], /^\/payments(?:\/create-order|\/[a-z0-9-]+\/(?:check|verify))?$/i, ['customer']],
    [['GET'], /^\/payments\/current$/i, ['customer']],
  ],
  devices: [
    [['GET'], new RegExp('^(?:/cycles|/devices(?:/presence)?|' + device + '/(?:latest|cycles))$', 'i'), ['farmer']],
    [['PATCH'], new RegExp('^' + device + '$', 'i'), ['farmer']],
    [['POST'], new RegExp('^(?:' + device + '/cycles|' + cycle + '/(?:harvest|logs/snapshot|observations))$', 'i'), ['farmer']],
    [['PATCH'], new RegExp('^' + cycle + '/(?:targets|observations/' + id + ')$', 'i'), ['farmer']],
    [['GET'], new RegExp('^' + cycle + '/(?:logs|observations(?:/' + id + '/photo)?)$', 'i'), ['farmer']],
    [['DELETE'], new RegExp('^' + cycle + '/(?:logs|observations)/' + id + '$', 'i'), ['farmer']],
  ],
};

// The bearer token always belongs to the administrator. Only an explicitly
// supported route receives a separate, database-verified record owner.
export function createAdminWorkspaceAccess(pool, area) {
  return async (req, res, next) => {
    const uid = req.get('X-HyGrow-Account');
    if (uid === undefined) return next();
    if (req.user?.role !== 'admin' || req.user.hygrowDevice) throw new HttpError(403, 'Administrator access is required.');
    if (!accountId.test(uid)) throw new HttpError(400, 'Choose a valid account.');
    const path = req.path.replace(/\/$/, '');
    const rule = rules[area].find(([methods, pattern]) => methods.includes(req.method) && pattern.test(path));
    if (!rule) throw new HttpError(403, 'This action is unavailable in an admin workspace.');
    const columns = area === 'chat' ? 'uid, role, profile_details AS "profileDetails"' : 'uid, role';
    const { rows: [account] } = await pool.query(
      'SELECT ' + columns + ' FROM hygrow_accounts WHERE uid = $1 AND role = ANY($2::text[])', [uid, rule[2]]);
    if (!account) throw new HttpError(404, 'Account not found for this action.');
    req.workspaceAccount = account;
    if (req.method !== 'GET') {
      const subject = area === 'chat' ? 'conversation' : path.startsWith('/orders') ? 'order'
        : path.startsWith('/cart') ? 'cart' : path.startsWith('/payments') ? 'payment'
        : path.endsWith('/listing') ? 'listing' : area === 'market' ? 'inventory'
          : path.includes('/cycles') ? 'crop' : 'device';
      const action = req.method.toLowerCase() + '_' + subject;
      // The owning service commits separately. Record successful admin operations without storing request bodies.
      res.once('finish', () => {
        if (res.statusCode < 200 || res.statusCode >= 300) return;
        void pool.query('INSERT INTO hygrow_admin_activity (actor_uid, target_uid, action) VALUES ($1, $2, $3)',
          [req.user.uid, account.uid, action]).catch(() => console.warn('Could not record admin workspace activity.'));
      });
    }
    next();
  };
}

export function workspaceAccount(req) {
  return req.workspaceAccount ?? req.user;
}
