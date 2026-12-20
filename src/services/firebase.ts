import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, Auth } from 'firebase/auth';
import { getFirestore, doc, getDocFromServer, Firestore } from 'firebase/firestore';
import rawConfig from '../../firebase-applet-config.json';

interface FirebaseAppletConfig {
  projectId?: string;
  appId?: string;
  apiKey?: string;
  authDomain?: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
}

const config = rawConfig as FirebaseAppletConfig;

export const hasValidFirebaseConfig = Boolean(
  config &&
    config.projectId &&
    config.projectId !== 'remixed-project-id' &&
    config.apiKey &&
    config.firestoreDatabaseId &&
    config.firestoreDatabaseId !== 'remixed-firestore-database-id'
);

export const firebaseProjectId = config.projectId ?? '';
export const firestoreDatabaseId = config.firestoreDatabaseId ?? '';
export const DEFAULT_STORE_ID = 'main-store';
// Must match firestore.rules isBootstrappedOwner() and server.ts CONFIGURED_OWNER_EMAIL.
// Used only to route UI initialization when static hosting has no /api/auth/me endpoint;
// Cloud Firestore Security Rules remain the authoritative enforcement layer.
export const BOOTSTRAPPED_OWNER_EMAIL = 'rkargyi.rk57@gmail.com';

let appInstance: FirebaseApp | null = null;
let authInstance: Auth | null = null;
let dbInstance: Firestore | null = null;

if (hasValidFirebaseConfig) {
  appInstance = getApps().length > 0 ? getApp() : initializeApp(config);
  authInstance = getAuth(appInstance);
  // CRITICAL: pass explicit firestoreDatabaseId per AI Studio Firebase setup
  dbInstance = getFirestore(appInstance, config.firestoreDatabaseId!);
}

export const firebaseApp = appInstance;
export const auth = authInstance;
export const db = dbInstance;
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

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
  const user = auth?.currentUser ?? null;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: user?.uid ?? null,
      email: user?.email ?? null,
      emailVerified: user?.emailVerified ?? null,
      isAnonymous: user?.isAnonymous ?? null,
      tenantId: user?.tenantId ?? null,
      providerInfo:
        user?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email,
        })) ?? [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

/** Validates Firestore connectivity once after auth is ready. */
export async function testConnection(): Promise<boolean> {
  if (!db) return false;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    // Permission denied or missing doc still confirms server reachability
    return true;
  }
}

export function emailToStaffDocId(email: string): string {
  return email.trim().toLowerCase().replace(/[^a-z0-9]/g, '_');
}
