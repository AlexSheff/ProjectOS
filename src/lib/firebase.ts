import {FirebaseApp, getApps, initializeApp} from 'firebase/app';
import {
  Auth,
  GoogleAuthProvider,
  User,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  Firestore,
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';
import {FirebaseStorage, getStorage} from 'firebase/storage';

const optionalAppletConfigs = import.meta.glob('../../firebase-applet-config.json', {
  eager: true,
  import: 'default',
}) as Record<string, Partial<ResolvedFirebaseConfig>>;
const defaultAppletConfig: Partial<ResolvedFirebaseConfig> =
  Object.values(optionalAppletConfigs)[0] || {};

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/gmail.send',
] as const;

export interface ResolvedFirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  firestoreDatabaseId?: string;
}

const RUNTIME_CONFIG_KEY = 'projectos_runtime_firebase_config';

export function getStoredRuntimeConfig(): ResolvedFirebaseConfig | null {
  try {
    const raw = localStorage.getItem(RUNTIME_CONFIG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ResolvedFirebaseConfig;
    if (parsed?.apiKey && parsed?.projectId && parsed?.appId) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveRuntimeConfig(cfg: ResolvedFirebaseConfig | null): void {
  if (!cfg) {
    localStorage.removeItem(RUNTIME_CONFIG_KEY);
    return;
  }
  localStorage.setItem(RUNTIME_CONFIG_KEY, JSON.stringify(cfg));
}

function normalizeDatabaseId(raw?: string | null): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed || trimmed === '(default)') return undefined;
  return trimmed;
}

export function resolveFirebaseConfig(): ResolvedFirebaseConfig {
  const runtime = getStoredRuntimeConfig();
  if (runtime) {
    return {
      ...runtime,
      firestoreDatabaseId: normalizeDatabaseId(runtime.firestoreDatabaseId),
    };
  }

  const envApiKey = import.meta.env.VITE_FIREBASE_API_KEY;
  const envProjectId = import.meta.env.VITE_FIREBASE_PROJECT_ID;
  const envAppId = import.meta.env.VITE_FIREBASE_APP_ID;

  if (envApiKey && envProjectId && envAppId) {
    return {
      apiKey: envApiKey,
      authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || `${envProjectId}.firebaseapp.com`,
      projectId: envProjectId,
      storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || `${envProjectId}.firebasestorage.app`,
      messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
      appId: envAppId,
      firestoreDatabaseId: normalizeDatabaseId(import.meta.env.VITE_FIREBASE_DATABASE_ID),
    };
  }

  const fallback = defaultAppletConfig;
  return {
    apiKey: fallback.apiKey || '',
    authDomain: fallback.authDomain || '',
    projectId: fallback.projectId || '',
    storageBucket: fallback.storageBucket || '',
    messagingSenderId: fallback.messagingSenderId || '',
    appId: fallback.appId || '',
    firestoreDatabaseId: normalizeDatabaseId(fallback.firestoreDatabaseId),
  };
}

const resolvedConfig = resolveFirebaseConfig();
export const isFirebaseConfigured = Boolean(
  resolvedConfig.apiKey && resolvedConfig.projectId && resolvedConfig.appId
);

const app: FirebaseApp | null = isFirebaseConfigured
  ? getApps().length > 0
    ? getApps()[0]
    : initializeApp(resolvedConfig)
  : null;

let dbInstance: Firestore | null = null;
if (app) {
  try {
    const firestoreSettings = {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    };
    dbInstance = resolvedConfig.firestoreDatabaseId
      ? initializeFirestore(app, firestoreSettings, resolvedConfig.firestoreDatabaseId)
      : initializeFirestore(app, firestoreSettings);
  } catch {
    dbInstance = resolvedConfig.firestoreDatabaseId
      ? getFirestore(app, resolvedConfig.firestoreDatabaseId)
      : getFirestore(app);
  }
}

export const db: Firestore = dbInstance as Firestore;
export const auth: Auth = (app ? getAuth(app) : null) as Auth;
export const storage: FirebaseStorage = (app ? getStorage(app) : null) as FirebaseStorage;

// Strict in-memory token cache (never persisted to localStorage or sessionStorage)
let isSigningIn = false;
let cachedAccessToken: string | null = null;

export function initAuth(
  onAuthChange: (user: User | null, hasWorkspaceToken: boolean) => void
): () => void {
  if (!isFirebaseConfigured || !auth) {
    onAuthChange(null, false);
    return () => {};
  }
  return onAuthStateChanged(auth, (user) => {
    if (!user && !isSigningIn) {
      cachedAccessToken = null;
    }
    onAuthChange(user, Boolean(cachedAccessToken));
  });
}

export async function googleSignIn(requestWorkspaceConsent = true): Promise<{
  user: User;
  accessToken: string | null;
}> {
  if (!isFirebaseConfigured || !auth) {
    throw new Error(
      'Firebase is not configured yet. Open Settings -> Self-Hosting & Quick Setup or set VITE_FIREBASE_* variables first.'
    );
  }
  isSigningIn = true;
  try {
    const activeProvider = new GoogleAuthProvider();
    if (requestWorkspaceConsent) {
      WORKSPACE_SCOPES.forEach((s) => activeProvider.addScope(s));
    }
    activeProvider.setCustomParameters({prompt: 'select_account'});
    const result = await signInWithPopup(auth, activeProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (credential?.accessToken) {
      cachedAccessToken = credential.accessToken;
    }
    return {
      user: result.user,
      accessToken: cachedAccessToken,
    };
  } finally {
    isSigningIn = false;
  }
}

export function getAccessToken(): string | null {
  return cachedAccessToken;
}

export async function logout(): Promise<void> {
  cachedAccessToken = null;
  if (auth) {
    await signOut(auth);
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid,
      emailVerified: auth?.currentUser?.emailVerified,
      isAnonymous: auth?.currentUser?.isAnonymous,
      tenantId: auth?.currentUser?.tenantId,
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(): Promise<'online' | 'offline-or-misconfigured'> {
  if (!isFirebaseConfigured || !db) {
    return 'offline-or-misconfigured';
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return 'online';
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      return 'offline-or-misconfigured';
    }
    return 'online';
  }
}
