import { initializeApp, type FirebaseApp } from 'firebase/app';
import {
  browserSessionPersistence,
  getAuth,
  onAuthStateChanged,
  setPersistence,
  signInWithEmailAndPassword,
  signOut,
  type Auth,
  type User
} from 'firebase/auth';
import type { StaffAuthUser } from '../types/lab';

/**
 * Locked-Down Firebase Authentication client (Email/Password Sign-In ONLY).
 *
 * Security design:
 * 1. No public Sign-Up (`createUserWithEmailAndPassword` / `accounts:signUp`) is
 *    imported or exposed anywhere in the app. Only hospital admin-provisioned
 *    accounts listed in `/allowed_staff/$labId/$uid` can read or write clinical
 *    records in Firebase Realtime Database.
 * 2. Uses the official modular Firebase Auth SDK with `browserSessionPersistence`
 *    (tab-scoped `sessionStorage`, cleared automatically when the browser closes
 *    and wiped immediately on Sign Out). ID tokens stay in SDK memory and are
 *    authenticated inside Firebase Realtime Database WebSocket frames—never in
 *    URL query parameters.
 * 3. Zero credentials, tokens, emails, or UIDs are ever passed to `console.*`.
 */

export interface FirebaseAppInitParams {
  apiKey: string;
  authDomain?: string;
  databaseUrl?: string;
  projectId?: string;
  appId?: string;
}

export type StaffAuthListener = (user: StaffAuthUser | null) => void;

interface CachedFirebaseInstance {
  app: FirebaseApp;
  auth: Auth;
}

const instancesByApiKey = new Map<string, CachedFirebaseInstance>();
let activeApiKey: string | null = null;
let currentStaffUser: StaffAuthUser | null = null;
const listeners = new Set<StaffAuthListener>();

function simpleKeyHash(value: string): string {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function toStaffUser(user: User | null): StaffAuthUser | null {
  if (!user) return null;
  return {
    uid: user.uid,
    email: user.email ?? ''
  };
}

function emitAuthChange(): void {
  const snapshot = currentStaffUser ? { ...currentStaffUser } : null;
  listeners.forEach((fn) => fn(snapshot));
}

function updateCurrentUser(next: StaffAuthUser | null): void {
  const changed =
    currentStaffUser?.uid !== next?.uid ||
    currentStaffUser?.email !== next?.email;
  currentStaffUser = next;
  if (changed) {
    emitAuthChange();
  }
}

/**
 * Initializes or retrieves the cached modular FirebaseApp + Auth instance for
 * the given Web API key, binding `onAuthStateChanged` so session restoration
 * and sign-out propagate immediately to all listeners.
 */
export function ensureFirebaseApp(
  params: FirebaseAppInitParams
): CachedFirebaseInstance {
  const cleanKey = params.apiKey.trim();
  if (!cleanKey) {
    throw new Error('Firebase Web API Key is required.');
  }

  activeApiKey = cleanKey;
  const existing = instancesByApiKey.get(cleanKey);
  if (existing) {
    updateCurrentUser(toStaffUser(existing.auth.currentUser));
    return existing;
  }

  const appName = `labflow-${simpleKeyHash(cleanKey)}`;
  const app = initializeApp(
    {
      apiKey: cleanKey,
      ...(params.authDomain ? { authDomain: params.authDomain.trim() } : {}),
      ...(params.databaseUrl
        ? { databaseURL: params.databaseUrl.trim().replace(/\/+$/, '') }
        : {}),
      ...(params.projectId ? { projectId: params.projectId.trim() } : {}),
      ...(params.appId ? { appId: params.appId.trim() } : {})
    },
    appName
  );

  const auth = getAuth(app);
  void setPersistence(auth, browserSessionPersistence).catch(() => {
    // Fallback to in-memory persistence if browser blocks sessionStorage
  });

  onAuthStateChanged(auth, (user) => {
    if (activeApiKey === cleanKey) {
      updateCurrentUser(toStaffUser(user));
    }
  });

  const entry: CachedFirebaseInstance = { app, auth };
  instancesByApiKey.set(cleanKey, entry);
  updateCurrentUser(toStaffUser(auth.currentUser));
  return entry;
}

export function getCurrentStaffUser(): StaffAuthUser | null {
  return currentStaffUser ? { ...currentStaffUser } : null;
}

export function subscribeStaffAuth(listener: StaffAuthListener): () => void {
  listeners.add(listener);
  listener(getCurrentStaffUser());
  return () => {
    listeners.delete(listener);
  };
}

function mapFirebaseAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code ?? '')
      : '';

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/invalid-login-credentials':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
    case 'auth/invalid-email':
      return 'Invalid staff email or password.';
    case 'auth/user-disabled':
      return 'This staff account has been disabled by the administrator.';
    case 'auth/too-many-requests':
      return 'Too many failed login attempts. Please wait a few minutes and try again.';
    case 'auth/invalid-api-key':
    case 'auth/api-key-not-valid.-please-pass-a-valid-api-key.':
      return 'Firebase Web API Key is invalid. Check your Firebase Sync configuration.';
    case 'auth/network-request-failed':
      return 'Network error while signing in. Check your internet connection and retry.';
    default:
      return 'Staff sign-in failed. Verify your credentials and network connection.';
  }
}

/**
 * Signs in an existing hospital staff user with Email + Password.
 * Never creates new accounts.
 */
export async function signInStaffWithEmailPassword(
  apiKey: string,
  email: string,
  password: string
): Promise<StaffAuthUser> {
  const cleanKey = apiKey.trim();
  const cleanEmail = email.trim();
  if (!cleanKey) {
    throw new Error('Firebase Web API Key is required before signing in.');
  }
  if (!cleanEmail || !password) {
    throw new Error('Enter both staff email and password.');
  }

  const { auth } = ensureFirebaseApp({ apiKey: cleanKey });

  try {
    await setPersistence(auth, browserSessionPersistence).catch(() => undefined);
    const cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
    const staffUser: StaffAuthUser = {
      uid: cred.user.uid,
      email: cred.user.email || cleanEmail
    };
    updateCurrentUser(staffUser);
    return staffUser;
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  }
}

/**
 * Signs out the current staff user across all initialized Firebase Auth instances,
 * clearing in-memory credentials and browser sessionStorage immediately.
 */
export function signOutStaff(): void {
  updateCurrentUser(null);
  for (const { auth } of instancesByApiKey.values()) {
    void signOut(auth).catch(() => undefined);
  }
}
