import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User
} from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write'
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
    providerInfo?: { providerId?: string | null; email?: string | null }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const u = auth.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: u?.uid ?? null,
      email: u?.email ?? null,
      emailVerified: u?.emailVerified ?? null,
      isAnonymous: u?.isAnonymous ?? null,
      tenantId: u?.tenantId ?? null,
      providerInfo:
        u?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email
        })) ?? []
    }
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  const wrapped = new Error(JSON.stringify(errInfo)) as Error & {
    code?: string;
    rawMessage?: string;
  };
  if (error && typeof error === 'object' && 'code' in error) {
    wrapped.code = String((error as { code?: unknown }).code);
  }
  wrapped.rawMessage = errInfo.error;
  throw wrapped;
}

export function isPermissionDeniedError(err: unknown): boolean {
  if (!err) return false;
  if (typeof err === 'object' && 'code' in err && (err as { code?: unknown }).code === 'permission-denied') {
    return true;
  }
  const msg =
    typeof err === 'object' && err && 'rawMessage' in err
      ? String((err as { rawMessage?: unknown }).rawMessage)
      : err instanceof Error
        ? err.message
        : String(err);
  return msg.includes('Missing or insufficient permissions') || msg.includes('permission-denied');
}

export function formatUiError(err: unknown): string {
  if (!err) return '未知错误';
  const code =
    typeof err === 'object' && err && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';
  if (code === 'auth/popup-blocked') {
    return '登录弹窗被浏览器拦截，请允许弹窗或在新标签页打开。';
  }
  if (code === 'auth/popup-closed-by-user') {
    return '登录窗口已关闭，未完成登录。';
  }
  if (code === 'auth/cancelled-popup-request') {
    return '登录请求已取消，请重试。';
  }
  if (code === 'auth/unauthorized-domain') {
    return '当前域名尚未完成授权，请稍候 1 分钟后刷新重试。';
  }
  if (isPermissionDeniedError(err)) {
    return '当前 Google 账号无权读写此私人知识库，请切换为本人账号。';
  }
  if (typeof err === 'object' && err && 'rawMessage' in err) {
    return String((err as { rawMessage?: unknown }).rawMessage);
  }
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.startsWith('{') && msg.includes('"operationType"')) {
    try {
      const parsed = JSON.parse(msg) as { error?: string };
      if (parsed.error) return parsed.error;
    } catch {
      // Fall through to raw message
    }
  }
  return msg;
}

export function isEmbeddedFrame(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function getStandaloneUrl(): string {
  const u = new URL(window.location.href);
  if (u.hostname === '127.0.0.1') {
    u.hostname = 'localhost';
  }
  return u.toString();
}

export const POPUP_FALLBACK_CODES = new Set([
  'auth/popup-blocked',
  'auth/popup-closed-by-user',
  'auth/cancelled-popup-request',
  'auth/unauthorized-domain'
]);

export async function signInWithGoogle(selectAccount = false): Promise<User> {
  const standaloneUrl = new URL(window.location.href);
  if (standaloneUrl.hostname === '127.0.0.1') {
    standaloneUrl.hostname = 'localhost';
    window.location.replace(standaloneUrl.toString());
    throw new Error('正在切换至 localhost 以支持 Google 登录…');
  }
  const provider = new GoogleAuthProvider();
  if (selectAccount) {
    provider.setCustomParameters({ prompt: 'select_account' });
  }
  const cred = await signInWithPopup(auth, provider);
  return cred.user;
}

export async function syncServerSession(user: User, forceRefresh = false): Promise<boolean> {
  try {
    const idToken = await user.getIdToken(forceRefresh);
    const resp = await fetch('/api/auth/session', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'StudyHub'
      },
      body: JSON.stringify({ idToken }),
      credentials: 'same-origin',
      cache: 'no-store'
    });
    if (resp.status === 403) {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { 'X-Requested-With': 'StudyHub' },
        credentials: 'same-origin',
        cache: 'no-store'
      }).catch(() => {});
      await signOut(auth).catch(() => {});
      window.location.replace('/login?reason=unauthorized');
      return false;
    }
    return resp.ok;
  } catch {
    return false;
  }
}

export async function signOutAndRedirect(): Promise<void> {
  await fetch('/api/auth/logout', {
    method: 'POST',
    headers: { 'X-Requested-With': 'StudyHub' },
    credentials: 'same-origin',
    cache: 'no-store'
  }).catch(() => {});
  await signOut(auth);
  window.location.replace('/login');
}
