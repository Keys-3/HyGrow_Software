import type { User } from '../store/slices/authSlice';
import { SENSOR_CHANNELS } from '../utils/sensorPreferences';
import { normalizeNotificationPreferences, type NotificationPreferences } from '../utils/notificationPreferences';
import { coolifyAccountUrl, fetchCoolifyAccount, readCoolifySession, supportsCoolifyOfflineRestore, writeCoolifySession } from './coolifyAccountPlatform';
import { openCoolifyGoogleMobile, type CoolifyGoogleMobileCode, type CoolifyGoogleMobilePurpose } from './coolifyGoogleMobile';

export { supportsCoolifyOfflineRestore };

export const coolifyMinimumPasswordLength = 8;

const sessionPattern = /^[A-Za-z0-9_-]{43}$/;

type Credentials = { token: string; expiresAt: string };
type CachedProfile = Pick<User, 'id' | 'email' | 'name' | 'role' | 'created_at' | 'preferences'
  | 'emailVerified' | 'phoneVerificationRequired' | 'phoneVerified'>;
type NotificationContact = { configured: boolean; verified: boolean; address: string | null };
export type NotificationSettings = {
  preferences: NotificationPreferences;
  contacts: Record<'email' | 'sms', NotificationContact>;
};
type SessionRecord = Credentials & { profile?: CachedProfile };
type ActiveSession = Credentials & { uid: string; profile: CachedProfile; offline: boolean };
const profileDetailKeys = ['address', 'city', 'state', 'pincode', 'farm_name', 'farm_location'] as const;
type ProfileDetails = Pick<User, (typeof profileDetailKeys)[number]>;
type Signup = Pick<User, 'name' | 'email' | 'phone' | 'role'> & {
  password: string; adminPasskey?: string; profileDetails?: ProfileDetails; phoneRegion?: string; phoneNumber?: string;
};
type ProfileUpdate = { name?: string; profileDetails?: ProfileDetails };

export function accountDetailsInput(user: Partial<User>): ProfileDetails | undefined {
  const fields = profileDetailKeys.filter(key => user[key] !== undefined);
  return fields.length ? Object.fromEntries(fields.map(key => [key, user[key]])) : undefined;
}

let activeSession: ActiveSession | null = null;
let revision = 0;
let storageWrites = Promise.resolve();

class AccountRequestError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
class AccountConnectionError extends Error {}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function validCredentials(value: unknown): Credentials | null {
  const { token, expiresAt } = record(value);
  if (typeof token !== 'string' || !sessionPattern.test(token) || typeof expiresAt !== 'string' || !(Date.parse(expiresAt) > Date.now())) return null;
  return { token, expiresAt };
}

function verificationFlags(value: unknown) {
  const { emailVerified, phoneVerificationRequired, phoneVerified } = record(value);
  return {
    ...(typeof emailVerified === 'boolean' && { emailVerified }),
    ...(phoneVerificationRequired === true && { phoneVerificationRequired, phoneVerified: phoneVerified === true }),
  };
}

function accountUser(value: unknown): User {
  const { uid, name, email, phone, role, createdAt, preferences, hasPassword, googleLinked, profileDetails,
    phoneRegion, phoneCountryCode, phoneNationalNumber } = record(value);
  if (typeof uid !== 'string' || !uid || typeof name !== 'string' || typeof email !== 'string' ||
    (phone !== null && typeof phone !== 'string') || (role !== 'farmer' && role !== 'customer' && role !== 'admin') ||
    typeof createdAt !== 'string' || !Number.isFinite(Date.parse(createdAt))) {
    throw new Error('The account service returned an unexpected profile.');
  }
  const settings = record(preferences);
  const sensors = record(record(settings.farmerFeatures).sensors);
  const savedSensors = Object.fromEntries(Object.entries(sensors).filter(([key, enabled]) =>
    Object.hasOwn(SENSOR_CHANNELS, key) && typeof enabled === 'boolean'));
  const savedPreferences = {
    ...(settings.notifications ? { notifications: normalizeNotificationPreferences(settings.notifications) } : {}),
    ...(typeof settings.isDarkMode === 'boolean' && { isDarkMode: settings.isDarkMode }),
    ...(Object.keys(savedSensors).length > 0 && { farmerFeatures: { sensors: savedSensors } }),
  } as User['preferences'];
  const details = record(profileDetails);
  const savedDetails = Object.fromEntries(profileDetailKeys.map(key => [key, typeof details[key] === 'string' ? details[key] : undefined]));
  const book = record(value);
  const deliveryAddresses = Array.isArray(book.deliveryAddresses) ? book.deliveryAddresses.filter(row =>
    ['label','recipient','phone','address','city','state','pincode'].every(key => typeof record(row)[key] === 'string')) : [];
  return { ...(role === 'customer' && typeof book.addressBookRevision === 'number' &&
    { deliveryAddresses, addressBookRevision: book.addressBookRevision }), id: uid, name, email, phone: phone ?? undefined, role, created_at: createdAt, preferences: savedPreferences, ...savedDetails,
    ...(typeof hasPassword === 'boolean' && { hasPassword }), ...(typeof googleLinked === 'boolean' && { googleLinked }),
    ...verificationFlags(value),
    ...(typeof phoneRegion === 'string' && typeof phoneCountryCode === 'string' && typeof phoneNationalNumber === 'string' &&
      { phoneRegion, phoneCountryCode, phoneNationalNumber }) };
}

function cacheProfile(user: User): CachedProfile {
  const { id, email, name, role, created_at } = user;
  const notifications = user.preferences?.notifications;
  return { id, email, name, role, created_at, ...verificationFlags(user), ...(notifications && { preferences: { notifications } }) };
}

function readCachedProfile(value: unknown): CachedProfile | undefined {
  const { id, email, name, role, created_at, preferences } = record(value);
  if (typeof id !== 'string' || !id || typeof email !== 'string' || typeof name !== 'string' ||
    (role !== 'farmer' && role !== 'customer' && role !== 'admin') || typeof created_at !== 'string' || !Number.isFinite(Date.parse(created_at))) return;
  const notifications = record(preferences).notifications;
  return { id, email, name, role, created_at, ...verificationFlags(value),
    ...(notifications ? { preferences: { notifications: normalizeNotificationPreferences(notifications) } } : {}) };
}

function persistCredentials(credentials: SessionRecord | null, expected: number, previous?: string) {
  const write = storageWrites.then(() => {
    assertCurrent(expected);
    return writeCoolifySession(credentials ? JSON.stringify(credentials) : null, previous);
  });
  storageWrites = write.catch(() => {});
  return write;
}

async function loadCredentials(expected: number): Promise<SessionRecord | null> {
  await storageWrites;
  assertCurrent(expected);
  const raw = await readCoolifySession();
  assertCurrent(expected);
  if (!raw) return null;
  try {
    const saved = record(JSON.parse(raw));
    const credentials = validCredentials(saved);
    if (credentials) return supportsCoolifyOfflineRestore ? { ...credentials, profile: readCachedProfile(saved.profile) } : credentials;
  } catch { /* Damaged records cannot start a session. */ }
  await persistCredentials(null, expected, raw).catch(() => {});
  assertCurrent(expected);
  return null;
}

async function requestAccount(path = '', method = 'GET', body?: unknown, token?: string) {
  const url = coolifyAccountUrl(`/api/account${path}`);
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetchCoolifyAccount(url, {
      method, signal: controller.signal,
      headers: {
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (response.headers?.get('content-type')?.includes('text/html')) {
      throw new AccountRequestError(502, 'We couldn’t reach HyGrow. Please try again in a moment.');
    }
    const payload = record(await response.json().catch(() => null));
    if (!response.ok) {
      const message = typeof payload.message === 'string' && payload.message.length <= 300 ? payload.message : 'The account service could not complete the request.';
      throw new AccountRequestError(response.status, message);
    }
    return payload;
  } catch (error) {
    if (error instanceof AccountRequestError) throw error;
    throw new AccountConnectionError('Could not reach the account service. Check your connection and try again.');
  } finally {
    clearTimeout(deadline);
  }
}

function activate(credentials: Credentials, user: User, offline = false) {
  const { token, expiresAt } = credentials;
  activeSession = { token, expiresAt, uid: user.id, profile: cacheProfile(user), offline };
  return user;
}

async function clearSession(requireStorage = false, credentials?: Credentials) {
  const expected = ++revision;
  activeSession = null;
  // An older tab can lose its session after another tab has signed in.
  const previous = !supportsCoolifyOfflineRestore && credentials
    ? JSON.stringify({ token: credentials.token, expiresAt: credentials.expiresAt })
    : undefined;
  await persistCredentials(null, expected, previous).catch(error => { if (requireStorage) throw error; });
  assertCurrent(expected);
}

function assertCurrent(expected: number) {
  if (revision !== expected) throw new Error('Your sign-in session changed.');
}

async function authenticate(path: '/register' | '/login' | '/google' | '/google/mobile/redeem', data: Signup | { email: string; password: string } | { credential: string; nonce: string; role?: string } | { code: string; verifier: string }) {
  const expected = ++revision;
  const payload = await requestAccount(path, 'POST', data);
  assertCurrent(expected);
  const credentials = validCredentials(payload);
  if (!credentials) throw new Error('The account service returned an invalid session.');
  const user = accountUser(payload.user);
  await persistCredentials(supportsCoolifyOfflineRestore ? { ...credentials, profile: cacheProfile(user) } : credentials, expected);
  assertCurrent(expected);
  return activate(credentials, user);
}

export function getCoolifySessionUid() { return activeSession && validCredentials(activeSession) ? activeSession.uid : null; }
export function getCoolifyToken() { return activeSession && validCredentials(activeSession) ? activeSession.token : null; }
export function isCoolifySessionOffline() { return activeSession?.offline === true; }

export async function saveCoolifyPreferences(uid: string, preferences: { isDarkMode?: boolean; sensors?: Record<string, boolean> }) {
  const current = activeSession;
  if (!current || current.uid !== uid) throw new Error('Sign in to save preferences.');
  await requestAccount('/preferences', 'PATCH', preferences, current.token);
  if (activeSession !== current) throw new Error('Your sign-in session changed.');
}

export async function coolifyNotificationSettings(uid: string, preferences?: NotificationPreferences,
  verification?: { channel: 'email' | 'sms'; code?: string }): Promise<NotificationSettings> {
  const current = activeSession;
  if (!current || current.uid !== uid) throw new Error('Sign in to manage notifications.');
  const result = verification
    ? await requestAccount('/notifications/' + verification.channel + '/verify', 'POST', { code: verification.code }, current.token)
    : await requestAccount('/notifications', preferences ? 'PATCH' : 'GET', preferences, current.token);
  if (activeSession !== current) throw new Error('Your sign-in session changed.');
  if (!result.preferences || !result.contacts) throw new Error('The account service returned invalid notification settings.');
  const saved = normalizeNotificationPreferences(result.preferences);
  if (preferences && supportsCoolifyOfflineRestore) {
    const profile = { ...current.profile, preferences: { notifications: saved } };
    await persistCredentials({ token: current.token, expiresAt: current.expiresAt, profile }, revision).catch(() => {});
    if (activeSession === current) current.profile = profile;
  }
  if (activeSession !== current) throw new Error('Your sign-in session changed.');
  return { preferences: saved, contacts: result.contacts as NotificationSettings['contacts'] };
}

export class SignupEmailInUseError extends Error {
  constructor() { super('This email is already in use. Sign in or use a different email.'); }
}

export async function registerCoolifyAccount(data: Signup) {
  try {
    return await authenticate('/register', data);
  } catch (error) {
    if (error instanceof AccountRequestError && error.status === 409) throw new SignupEmailInUseError();
    throw error;
  }
}
export function loginCoolifyAccount(email: string, password: string) { return authenticate('/login', { email, password }); }

export async function requestCoolifyPasswordReset(email: string) {
  await requestAccount('/recovery/request', 'POST', { email });
}

export async function confirmCoolifyAccountLink(token: string, password?: string) {
  const { status } = await requestAccount('/recovery/confirm', 'POST', { token, ...(password !== undefined && { password }) });
  if (status === 'password-reset' || status === 'email-verified' || status === 'email-changed' || status === 'email-pending') return status;
  throw new Error('HyGrow could not confirm this link. Try again.');
}

async function requestSignedInAccount(path: string, method: string, body?: unknown, expectedToken?: string) {
  const current = activeSession;
  if (!current || (expectedToken && current.token !== expectedToken)) throw new Error('Your sign-in session changed.');
  const result = await requestAccount(path, method, body, current.token);
  if (getCoolifyToken() !== current.token) throw new Error('Your sign-in session changed.');
  return result;
}

export async function sendCoolifyEmailVerification() {
  const result = await requestSignedInAccount('/email/verify', 'POST');
  return result.verified === true;
}

export async function changeCoolifyEmail(email: string, currentPassword?: string) {
  await requestSignedInAccount('/email/change', 'POST', { email, ...(currentPassword !== undefined && { currentPassword }) });
}

export async function changeCoolifyPhone(phoneRegion: string, phoneNumber: string, currentPassword?: string) {
  return accountUser((await requestSignedInAccount('/phone', 'PATCH',
    { phoneRegion, phoneNumber, ...(currentPassword !== undefined && { currentPassword }) })).user);
}

type PhoneVerification = NotificationContact & {
  challenge?: { businessPhone: string; message: string; expiresAt: string };
};

export async function coolifyPhoneVerification(start = false): Promise<PhoneVerification> {
  const response = await requestSignedInAccount('/phone/verify', start ? 'POST' : 'GET', start ? { channel: 'whatsapp' } : undefined);
  const { configured, verified, address, challenge } = record(response.contact);
  if (typeof configured !== 'boolean' || typeof verified !== 'boolean' || (address !== null && typeof address !== 'string')) {
    throw new Error('The account service returned an invalid phone verification status.');
  }
  if (start && !verified) {
    const { businessPhone, message, expiresAt } = record(challenge);
    if (!configured || !address || typeof businessPhone !== 'string' || !/^\+[1-9]\d{7,14}$/.test(businessPhone) ||
        typeof message !== 'string' || !/^Verify my HyGrow number: [\w-]{22}$/.test(message) ||
        typeof expiresAt !== 'string' || !Number.isFinite(Date.parse(expiresAt))) {
      throw new Error('Could not prepare WhatsApp verification. Please try again.');
    }
    return { configured, verified, address, challenge: { businessPhone, message, expiresAt } };
  }
  return { configured, verified, address };
}

export type PasswordResetChannel = 'email' | 'phone';

export async function coolifyPasswordResetMethods(): Promise<Record<PasswordResetChannel, boolean>> {
  const response = await requestSignedInAccount('/password/reset-code', 'GET');
  const { email, phone } = record(response.methods);
  if (typeof email !== 'boolean' || typeof phone !== 'boolean') {
    throw new Error('The account service returned invalid recovery options.');
  }
  return { email, phone };
}

export async function requestCoolifyPasswordResetCode(channel: PasswordResetChannel) {
  await requestSignedInAccount('/password/reset-code', 'POST', { channel });
}

export async function finishCoolifyPasswordResetCode(code: string, password: string) {
  const current = activeSession;
  if (!current) throw new Error('Sign in to reset your password.');
  const { status } = await requestSignedInAccount('/password/reset-code/confirm', 'POST', { code, password }, current.token);
  if (status !== 'password-reset') throw new Error('HyGrow could not confirm the password reset.');
  await clearSession(false, current);
}

export async function verifyCoolifyGoogleAccount(proof: { credential: string; nonce: string } | CoolifyGoogleMobileCode) {
  await requestSignedInAccount('/google/reauthenticate', 'POST', proof);
}

export async function verifyCoolifyGoogleAccountOnMobile() {
  const token = getCoolifyToken();
  if (!token) throw new Error('Sign in to continue.');
  const proof = await openCoolifyGoogleMobile(undefined, 'account');
  if (!proof) return false;
  await requestSignedInAccount('/google/reauthenticate', 'POST', proof, token);
  return true;
}

export async function fetchCoolifyGoogleChallenge() {
  try {
    const { clientId, nonce } = await requestAccount('/google');
    if (typeof clientId !== 'string' || typeof nonce !== 'string') return null;
    return { clientId, nonce };
  } catch (error) {
    if (error instanceof AccountRequestError && (error.status === 404 || error.status === 503)) return null;
    throw error;
  }
}

export function loginCoolifyGoogle(credential: string, nonce: string, role?: User['role']) {
  return authenticate('/google', { credential, nonce, ...(role && { role }) });
}

export async function authorizeCoolifyGoogleMobile(credential: string, nonce: string, challenge: string,
  role?: 'farmer' | 'customer', purpose?: CoolifyGoogleMobilePurpose) {
  const { code } = await requestAccount('/google/mobile/authorize', 'POST', {
    credential, nonce, challenge, ...(role && { role }), ...(purpose && { purpose }),
  });
  if (typeof code !== 'string' || !sessionPattern.test(code)) throw new Error('Google could not return to HyGrow. Try again.');
  return { code };
}

export function redeemCoolifyGoogleMobile(data: { code: string; verifier: string }) {
  return authenticate('/google/mobile/redeem', data);
}

export async function updateCoolifyGoogle(credential?: string, nonce?: string) {
  const current = activeSession;
  if (!current) throw new Error('Sign in to manage your Google account.');
  const response = await requestAccount('/google/link', credential ? 'POST' : 'DELETE',
    credential ? { credential, nonce } : undefined, current.token);
  if (activeSession !== current) throw new Error('Your sign-in session changed.');
  return accountUser(response.user);
}

export async function saveCoolifyPassword(password: string, proof: { currentPassword: string } | { credential: string; nonce: string } | CoolifyGoogleMobileCode) {
  const current = activeSession;
  if (!current) throw new Error('Sign in to manage your password.');
  const withGoogle = !('currentPassword' in proof);
  const response = await requestAccount(withGoogle ? '/google/password' : '/password', withGoogle ? 'POST' : 'PATCH',
    { password, ...proof }, current.token);
  const account = accountUser(response.user);
  if (getCoolifyToken() !== current.token || account.id !== current.uid) throw new Error('Your sign-in session changed.');
  return account;
}

export async function saveCoolifyPasswordWithMobileGoogle(password: string) {
  const token = getCoolifyToken();
  if (!token) throw new Error('Sign in to manage your password.');
  const proof = await openCoolifyGoogleMobile(undefined, 'password');
  if (!proof) return null;
  if (getCoolifyToken() !== token) throw new Error('Your sign-in session changed.');
  return saveCoolifyPassword(password, proof);
}

export async function restoreCoolifyAccount(): Promise<User | null> {
  const expected = revision;
  const session = activeSession;
  const previousProfile = session?.profile;
  const credentials = session ?? await loadCredentials(expected);
  if (!credentials) return null;
  const valid = validCredentials(credentials);
  if (!valid) {
    assertCurrent(expected);
    await clearSession(false, credentials);
    return null;
  }
  try {
    const response = await requestAccount('', 'GET', undefined, credentials.token);
    assertCurrent(expected);
    const user = accountUser(response.user);
    if (credentials.profile && credentials.profile.id !== user.id) {
      await clearSession(false, credentials);
      return null;
    }
    if (supportsCoolifyOfflineRestore) {
      if (session && session.profile !== previousProfile) throw new Error('Your account profile changed.');
      await persistCredentials({ ...valid, profile: cacheProfile(user) }, expected).catch(() => {});
      assertCurrent(expected);
      if (activeSession) {
        if (session && session.profile !== previousProfile) throw new Error('Your account profile changed.');
        activeSession.profile = cacheProfile(user);
        activeSession.offline = false;
        return user;
      }
    }
    if (activeSession) return user;
    return activate(valid, user);
  } catch (error) {
    assertCurrent(expected);
    if (error instanceof AccountRequestError && error.status === 401) {
      await clearSession(false, credentials);
      return null;
    }
    if (supportsCoolifyOfflineRestore && credentials.profile && validCredentials(credentials) &&
      (error instanceof AccountConnectionError || (error instanceof AccountRequestError && error.status >= 500))) {
      if (!activeSession) return activate(valid, credentials.profile, true);
      activeSession.offline = true;
      return activeSession.profile;
    }
    throw error;
  }
}

export async function logoutCoolifyAccount() {
  const expected = ++revision;
  const credentials = activeSession ?? await loadCredentials(expected);
  if (supportsCoolifyOfflineRestore) {
    await clearSession(true);
    // Local sign-out also works without a connection. Server revocation is best-effort in that case.
    if (credentials) void requestAccount('/logout', 'POST', undefined, credentials.token).catch(() => {});
    return;
  }
  if (credentials) await requestAccount('/logout', 'POST', undefined, credentials.token);
  assertCurrent(expected);
  if (credentials) await clearSession(false, credentials);
}

export async function saveDeliveryAddresses(user: User, addresses: NonNullable<User['deliveryAddresses']>) {
  const current = activeSession;
  if (!current || current.uid !== user.id || user.role !== 'customer') throw new Error('Sign in as a customer to save addresses.');
  const result = await requestAccount('/addresses', 'PATCH', { addresses, revision:user.addressBookRevision ?? 0 }, current.token);
  const updated = accountUser(result.user);
  if (activeSession !== current || updated.id !== user.id) throw new Error('Your sign-in session changed.');
  if (!updated.addressBookRevision) throw new Error('Your address could not be saved. Try again.');
  return updated;
}

export async function updateCoolifyProfile(uid: string, updates: ProfileUpdate) {
  const current = activeSession;
  if (!current || current.uid !== uid) throw new Error('Sign in to edit your profile.');
  try {
    const response = await requestAccount('', 'PATCH', updates, current.token);
    const user = accountUser(response.user);
    if (activeSession !== current || user.id !== uid) throw new Error('Your sign-in session changed.');
    if (supportsCoolifyOfflineRestore) {
      current.profile = cacheProfile(user);
      await persistCredentials({ token: current.token, expiresAt: current.expiresAt, profile: current.profile }, revision).catch(() => {});
      if (activeSession !== current) throw new Error('Your sign-in session changed.');
    }
    return user;
  } catch (error) {
    if (activeSession === current && error instanceof AccountRequestError && error.status === 401) await clearSession(false, current);
    throw error;
  }
}
