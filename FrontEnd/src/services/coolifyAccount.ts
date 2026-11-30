import type { User } from '../store/slices/authSlice';
import { SENSOR_CHANNELS } from '../utils/sensorPreferences';

export const usesCoolifyAccounts = process.env.EXPO_PUBLIC_HYGROW_DATA_BACKEND === 'postgres';
export const coolifyMinimumPasswordLength = 12;

const sessionKey = 'hygrow:coolify-account-session';
const sessionPattern = /^[A-Za-z0-9_-]{43}$/;

type Credentials = { token: string; expiresAt: string };
type ActiveSession = Credentials & { uid: string };
type Signup = Pick<User, 'name' | 'email' | 'phone' | 'role'> & { password: string };
type ProfileUpdate = { name?: string; phone?: string | null };

let activeSession: ActiveSession | null = null;
let revision = 0;

class AccountRequestError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function validCredentials(value: unknown): Credentials | null {
  const { token, expiresAt } = record(value);
  if (typeof token !== 'string' || !sessionPattern.test(token) || typeof expiresAt !== 'string' || !(Date.parse(expiresAt) > Date.now())) return null;
  return { token, expiresAt };
}

function accountUser(value: unknown): User {
  const { uid, name, email, phone, role, createdAt, preferences } = record(value);
  if (typeof uid !== 'string' || !uid || typeof name !== 'string' || typeof email !== 'string' ||
    (phone !== null && typeof phone !== 'string') || (role !== 'farmer' && role !== 'customer') ||
    typeof createdAt !== 'string' || !Number.isFinite(Date.parse(createdAt))) {
    throw new Error('The account service returned an unexpected profile.');
  }
  const settings = record(preferences);
  const sensors = record(record(settings.farmerFeatures).sensors);
  const savedSensors = Object.fromEntries(Object.entries(sensors).filter(([key, enabled]) =>
    Object.hasOwn(SENSOR_CHANNELS, key) && typeof enabled === 'boolean'));
  const savedPreferences = {
    ...(typeof settings.isDarkMode === 'boolean' && { isDarkMode: settings.isDarkMode }),
    ...(Object.keys(savedSensors).length > 0 && { farmerFeatures: { sensors: savedSensors } }),
  } as User['preferences'];
  return { id: uid, name, email, phone: phone ?? undefined, role, created_at: createdAt, preferences: savedPreferences };
}

function persistCredentials(credentials: Credentials | null) {
  try {
    if (typeof window === 'undefined') return;
    if (credentials) window.sessionStorage.setItem(sessionKey, JSON.stringify(credentials));
    else window.sessionStorage.removeItem(sessionKey);
  } catch { /* The active session remains usable if the browser blocks storage. */ }
}

function loadCredentials(): Credentials | null {
  try {
    if (typeof window === 'undefined') return null;
    const raw = window.sessionStorage.getItem(sessionKey);
    if (!raw) return null;
    const credentials = validCredentials(JSON.parse(raw));
    if (credentials) return credentials;
  } catch { /* Treat damaged or unavailable storage as signed out. */ }
  persistCredentials(null);
  return null;
}

async function requestAccount(path = '', method = 'GET', body?: unknown, token?: string) {
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch(`/api/account${path}`, {
      method, cache: 'no-store', credentials: 'omit', redirect: 'error', signal: controller.signal,
      headers: {
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const payload = record(await response.json().catch(() => null));
    if (!response.ok) {
      const message = typeof payload.message === 'string' && payload.message.length <= 300 ? payload.message : 'The account service could not complete the request.';
      throw new AccountRequestError(response.status, message);
    }
    return payload;
  } catch (error) {
    if (error instanceof AccountRequestError) throw error;
    throw new Error('Could not reach the account service. Check your connection and try again.');
  } finally {
    clearTimeout(deadline);
  }
}

function activate(credentials: Credentials, user: User) {
  activeSession = { ...credentials, uid: user.id };
  persistCredentials(credentials);
  return user;
}

function clearSession() {
  revision++;
  activeSession = null;
  persistCredentials(null);
}

function assertCurrent(expected: number) {
  if (revision !== expected) throw new Error('Your sign-in session changed.');
}

async function authenticate(path: '/register' | '/login', data: Signup | { email: string; password: string }) {
  const expected = ++revision;
  const payload = await requestAccount(path, 'POST', data);
  assertCurrent(expected);
  const credentials = validCredentials(payload);
  if (!credentials) throw new Error('The account service returned an invalid session.');
  return activate(credentials, accountUser(payload.user));
}

export function getCoolifySessionUid() { return activeSession?.uid ?? null; }
export function getCoolifyToken() { return activeSession?.token ?? null; }

export async function saveCoolifyPreferences(uid: string, preferences: { isDarkMode?: boolean; sensors?: Record<string, boolean> }) {
  const current = activeSession;
  if (!current || current.uid !== uid) throw new Error('Sign in to save preferences.');
  await requestAccount('/preferences', 'PATCH', preferences, current.token);
  if (activeSession !== current) throw new Error('Your sign-in session changed.');
}

export function registerCoolifyAccount(data: Signup) { return authenticate('/register', data); }
export function loginCoolifyAccount(email: string, password: string) { return authenticate('/login', { email, password }); }

export async function restoreCoolifyAccount(): Promise<User | null> {
  const credentials = activeSession ?? loadCredentials();
  if (!credentials) return null;
  const expected = revision;
  try {
    const response = await requestAccount('', 'GET', undefined, credentials.token);
    assertCurrent(expected);
    const user = accountUser(response.user);
    if (activeSession && activeSession.uid !== user.id) throw new Error('Your sign-in session changed.');
    return activate({ token: credentials.token, expiresAt: credentials.expiresAt }, user);
  } catch (error) {
    if (error instanceof AccountRequestError && error.status === 401) {
      assertCurrent(expected);
      clearSession();
      return null;
    }
    throw error;
  }
}

export async function logoutCoolifyAccount() {
  const credentials = activeSession ?? loadCredentials();
  const expected = revision;
  if (credentials) await requestAccount('/logout', 'POST', undefined, credentials.token);
  assertCurrent(expected);
  clearSession();
}

export async function updateCoolifyProfile(uid: string, updates: ProfileUpdate) {
  const current = activeSession;
  if (!current || current.uid !== uid) throw new Error('Sign in to edit your profile.');
  try {
    const response = await requestAccount('', 'PATCH', updates, current.token);
    const user = accountUser(response.user);
    if (activeSession !== current || user.id !== uid) throw new Error('Your sign-in session changed.');
    return user;
  } catch (error) {
    if (activeSession === current && error instanceof AccountRequestError && error.status === 401) clearSession();
    throw error;
  }
}
