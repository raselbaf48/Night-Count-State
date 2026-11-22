import { initializeApp, FirebaseError } from 'firebase/app';
import {
  getAuth,
  signInAnonymously,
  onAuthStateChanged,
  User,
} from 'firebase/auth';
import { getFirestore, doc, getDocFromServer } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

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
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'night_count_meta', 'connection_test'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

let activeAnonymousPromise: Promise<User | null> | null = null;
let anonymousAuthUnavailable = false;

export async function ensureAnonymousAuth(): Promise<User | null> {
  if (auth.currentUser) {
    return auth.currentUser;
  }
  if (anonymousAuthUnavailable) {
    return null;
  }
  if (activeAnonymousPromise) {
    return activeAnonymousPromise;
  }

  activeAnonymousPromise = (async () => {
    try {
      const credential = await signInAnonymously(auth);
      return credential.user;
    } catch (error) {
      anonymousAuthUnavailable = true;
      if (
        error instanceof FirebaseError &&
        (error.code === 'auth/operation-not-allowed' ||
          error.code === 'auth/admin-restricted-operation')
      ) {
        return null;
      }
      return null;
    } finally {
      activeAnonymousPromise = null;
    }
  })();

  return activeAnonymousPromise;
}

export async function getEffectiveOperatorUid(): Promise<string> {
  const user = auth.currentUser ?? (await ensureAnonymousAuth());
  return user?.uid || 'anonymous-operator';
}

export { onAuthStateChanged, type User };
