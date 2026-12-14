import type { StaffAuthUser } from '../types/lab';

/**
 * Zero-dependency Firebase Authentication client (Email/Password Sign-In ONLY).
 *
 * Security design:
 * 1. No public Sign-Up (`accounts:signUp`) endpoint is included anywhere in the app.
 *    Only hospital admin-provisioned accounts listed in `/allowed_staff/$labId/$uid`
 *    can read or write clinical records in Firebase Realtime Database.
 * 2. Short-lived ID tokens (`idToken`) live in JS module memory ONLY — never written
 *    to `localStorage` or IndexedDB.
 * 3. Session continuity across page reloads uses `sessionStorage` (tab-scoped, cleared
 *    automatically when the browser closes and wiped immediately on Sign Out).
 * 4. Zero credentials, tokens, emails, or UIDs are ever passed to `console.*`.
 */

const SESSION_STORAGE_KEY = 'labflow_staff_session_v1';
const TOKEN_EXPIRY_SAFETY_MS = 5 * 60 * 1000; // Refresh 5 minutes before expiry

interface PersistedStaffSession {
  uid: string;
  email: string;
  refreshToken: string;
}

interface InMemoryAuthState {
  uid: string;
  email: string;
  idToken: string | null;
  expiresAt: number;
  refreshToken: string;
}

export type StaffAuthListener = (user: StaffAuthUser | null) => void;

let memoryState: InMemoryAuthState | null = loadInitialSession();
let inflightRefresh: Promise<string | null> | null = null;
const listeners = new Set<StaffAuthListener>();

function loadInitialSession(): InMemoryAuthState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedStaffSession>;
    if (
      typeof parsed.uid === 'string' &&
      parsed.uid &&
      typeof parsed.email === 'string' &&
      parsed.email &&
      typeof parsed.refreshToken === 'string' &&
      parsed.refreshToken
    ) {
      return {
        uid: parsed.uid,
        email: parsed.email,
        idToken: null,
        expiresAt: 0,
        refreshToken: parsed.refreshToken
      };
    }
  } catch {
    // Ignore malformed sessionStorage
  }
  return null;
}

function savePersistedSession(state: InMemoryAuthState | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!state) {
      window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
      return;
    }
    const payload: PersistedStaffSession = {
      uid: state.uid,
      email: state.email,
      refreshToken: state.refreshToken
    };
    window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota / private mode restrictions (memoryState still works)
  }
}

function emitAuthChange(): void {
  const user = getCurrentStaffUser();
  listeners.forEach((fn) => fn(user));
}

export function getCurrentStaffUser(): StaffAuthUser | null {
  if (!memoryState) return null;
  return {
    uid: memoryState.uid,
    email: memoryState.email
  };
}

export function subscribeStaffAuth(listener: StaffAuthListener): () => void {
  listeners.add(listener);
  listener(getCurrentStaffUser());
  return () => {
    listeners.delete(listener);
  };
}

function mapFirebaseAuthError(rawMessage: string): string {
  const code = rawMessage.split(':')[0].trim();
  switch (code) {
    case 'INVALID_LOGIN_CREDENTIALS':
    case 'INVALID_PASSWORD':
    case 'EMAIL_NOT_FOUND':
    case 'INVALID_EMAIL':
      return 'Invalid staff email or password.';
    case 'USER_DISABLED':
      return 'This staff account has been disabled by the administrator.';
    case 'TOO_MANY_ATTEMPTS_TRY_LATER':
      return 'Too many failed login attempts. Please wait a few minutes and try again.';
    case 'API_KEY_INVALID':
      return 'Firebase Web API Key is invalid. Check your Firebase Sync configuration.';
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

  const endpoint = `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(
    cleanKey
  )}`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: cleanEmail,
      password,
      returnSecureToken: true
    })
  });

  const data = (await res.json().catch(() => null)) as {
    idToken?: string;
    refreshToken?: string;
    expiresIn?: string;
    localId?: string;
    email?: string;
    error?: { message?: string };
  } | null;

  if (!res.ok || !data?.idToken || !data?.refreshToken || !data?.localId) {
    const rawMsg = data?.error?.message ?? `HTTP_${res.status}`;
    throw new Error(mapFirebaseAuthError(rawMsg));
  }

  const expiresInSec = Math.max(60, Number(data.expiresIn) || 3600);
  memoryState = {
    uid: data.localId,
    email: data.email || cleanEmail,
    idToken: data.idToken,
    expiresAt: Date.now() + expiresInSec * 1000,
    refreshToken: data.refreshToken
  };

  savePersistedSession(memoryState);
  emitAuthChange();

  return {
    uid: memoryState.uid,
    email: memoryState.email
  };
}

/**
 * Signs out the current staff user, wiping in-memory ID tokens and sessionStorage.
 */
export function signOutStaff(): void {
  memoryState = null;
  inflightRefresh = null;
  savePersistedSession(null);
  emitAuthChange();
}

async function performTokenRefresh(apiKey: string): Promise<string | null> {
  if (!memoryState?.refreshToken) return null;
  const cleanKey = apiKey.trim();
  if (!cleanKey) return null;

  const endpoint = `https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(
    cleanKey
  )}`;
  const body = `grant_type=refresh_token&refresh_token=${encodeURIComponent(
    memoryState.refreshToken
  )}`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body
  });

  if (res.status === 400 || res.status === 401 || res.status === 403) {
    // Refresh token revoked, disabled, or invalid — sign out cleanly
    signOutStaff();
    return null;
  }

  if (!res.ok) {
    return null;
  }

  const data = (await res.json().catch(() => null)) as {
    id_token?: string;
    refresh_token?: string;
    expires_in?: string;
    user_id?: string;
  } | null;

  if (!data?.id_token || !memoryState) {
    return null;
  }

  const expiresInSec = Math.max(60, Number(data.expires_in) || 3600);
  memoryState = {
    ...memoryState,
    uid: data.user_id || memoryState.uid,
    idToken: data.id_token,
    expiresAt: Date.now() + expiresInSec * 1000,
    refreshToken: data.refresh_token || memoryState.refreshToken
  };
  savePersistedSession(memoryState);
  return memoryState.idToken;
}

/**
 * Returns a valid Firebase ID token (refreshing automatically when within 5 minutes of expiry).
 */
export async function getValidStaffIdToken(apiKey: string): Promise<string | null> {
  if (!memoryState) return null;
  if (
    memoryState.idToken &&
    Date.now() + TOKEN_EXPIRY_SAFETY_MS < memoryState.expiresAt
  ) {
    return memoryState.idToken;
  }

  if (!inflightRefresh) {
    inflightRefresh = performTokenRefresh(apiKey).finally(() => {
      inflightRefresh = null;
    });
  }
  return inflightRefresh;
}

/**
 * Forces an immediate ID token refresh (used when SSE signals `auth_revoked`).
 */
export async function forceRefreshStaffIdToken(apiKey: string): Promise<string | null> {
  if (!memoryState) return null;
  memoryState.idToken = null;
  memoryState.expiresAt = 0;
  return getValidStaffIdToken(apiKey);
}
