import { deleteToken, getMessaging, getToken, isSupported, onMessage } from 'firebase/messaging';
import type { User as FirebaseUser } from 'firebase/auth';
import { auth, db, FIREBASE_PROJECT_ID } from './firebase';
import {
  auditClientCredentialAndOAuth2Scopes,
  auditFirebaseInstallationAuth,
  captureFcmTokenSubscribeError,
  fetchServerFcmOAuthDiagnostics,
  inspectVapidKeyFormat,
  logFcmSubscriptionStep,
} from './fcmDiagnostics';
import { deletePushTokenFromCloud, savePushTokenToCloud } from './firestoreSync';
import type { WebPushPreferences } from '../types';

export type WebPushPermission = NotificationPermission | 'unsupported';

export const DEFAULT_WEB_PUSH_PREFERENCES: WebPushPreferences = {
  follows: true,
  likes: true,
  comments: true,
  mentions: true,
  messages: true,
};

const STORAGE_PREFS_KEY = 'lumina_webpush_prefs_v1';
const STORAGE_TOKEN_KEY = 'lumina_webpush_token_v1';
const FCM_SW_URL = '/firebase-messaging-sw.js';
const FCM_SW_SCOPE = '/firebase-cloud-messaging-push-scope';

export interface StoredWebPushMeta {
  enabled: boolean;
  token: string;
  tokenId: string;
  userId: string;
  preferences: WebPushPreferences;
  updatedAt: number;
}

export function loadStoredWebPushMeta(): StoredWebPushMeta | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STORAGE_TOKEN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredWebPushMeta>;
    if (!parsed || typeof parsed.token !== 'string') return null;
    return {
      enabled: Boolean(parsed.enabled),
      token: parsed.token,
      tokenId: typeof parsed.tokenId === 'string' ? parsed.tokenId : '',
      userId: typeof parsed.userId === 'string' ? parsed.userId : '',
      preferences: {
        ...DEFAULT_WEB_PUSH_PREFERENCES,
        ...(parsed.preferences || {}),
      },
      updatedAt: Number(parsed.updatedAt || Date.now()),
    };
  } catch {
    return null;
  }
}

export function loadWebPushPreferences(): WebPushPreferences {
  if (typeof window === 'undefined') return { ...DEFAULT_WEB_PUSH_PREFERENCES };
  try {
    const raw = localStorage.getItem(STORAGE_PREFS_KEY);
    if (!raw) return { ...DEFAULT_WEB_PUSH_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<WebPushPreferences>;
    return {
      follows: parsed.follows !== false,
      likes: parsed.likes !== false,
      comments: parsed.comments !== false,
      mentions: parsed.mentions !== false,
      messages: parsed.messages !== false,
    };
  } catch {
    return { ...DEFAULT_WEB_PUSH_PREFERENCES };
  }
}

export function saveWebPushPreferences(prefs: WebPushPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

function saveStoredWebPushMeta(meta: StoredWebPushMeta | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!meta) {
      localStorage.removeItem(STORAGE_TOKEN_KEY);
    } else {
      localStorage.setItem(STORAGE_TOKEN_KEY, JSON.stringify(meta));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function getWebPushPermission(): WebPushPermission {
  if (
    typeof window === 'undefined' ||
    !('Notification' in window) ||
    !('serviceWorker' in navigator) ||
    !('PushManager' in window)
  ) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function isFcmMessagingSupported(): Promise<boolean> {
  if (getWebPushPermission() === 'unsupported') return false;
  try {
    return await isSupported();
  } catch {
    return false;
  }
}

function buildTokenDocId(uidOrUserId: string, token: string): string {
  let hash = 5381;
  for (let i = 0; i < token.length; i += 1) {
    hash = ((hash << 5) + hash + token.charCodeAt(i)) >>> 0;
  }
  const cleanUid = uidOrUserId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48) || 'user';
  return `fcm_${cleanUid}_${hash.toString(36)}`;
}

async function getPushRegistration(): Promise<ServiceWorkerRegistration> {
  const reg = await navigator.serviceWorker.register(FCM_SW_URL, {
    scope: FCM_SW_SCOPE,
  });
  if (reg.active) return reg;
  const worker = reg.installing || reg.waiting;
  if (worker) {
    await new Promise<void>((resolve) => {
      if (worker.state === 'activated') {
        resolve();
        return;
      }
      const timer = setTimeout(resolve, 4000);
      worker.addEventListener('statechange', () => {
        if (worker.state === 'activated') {
          clearTimeout(timer);
          resolve();
        }
      });
    });
  }
  return reg;
}

export interface ServerPushConfig {
  enabled: boolean;
  vapidKey: string;
  serverSenderReady: boolean;
}

export async function fetchServerPushConfig(): Promise<ServerPushConfig> {
  const envVapid =
    typeof import.meta !== 'undefined' &&
    typeof import.meta.env?.VITE_FIREBASE_VAPID_KEY === 'string'
      ? import.meta.env.VITE_FIREBASE_VAPID_KEY.trim()
      : '';

  try {
    const res = await fetch('/api/push/config');
    const ct = res.headers.get('content-type') || '';
    if (res.ok && ct.includes('application/json')) {
      const data = (await res.json()) as {
        enabled?: boolean;
        vapidKey?: string;
        serverSenderReady?: boolean;
      };
      return {
        enabled: data.enabled !== false,
        vapidKey: (data.vapidKey || '').trim() || envVapid,
        serverSenderReady: Boolean(data.serverSenderReady),
      };
    }
  } catch {
    // Fallback to client env when static hosting
  }
  return {
    enabled: Boolean(envVapid),
    vapidKey: envVapid,
    serverSenderReady: false,
  };
}

async function buildAuthHeaders(userSessionToken?: string | null): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const fbUser = auth.currentUser;
  if (fbUser) {
    try {
      const idToken = await fbUser.getIdToken();
      if (idToken) {
        headers.Authorization = `Bearer ${idToken}`;
        return headers;
      }
    } catch {
      // Fallback below
    }
  }
  if (userSessionToken) {
    headers['X-Lumina-User-Token'] = userSessionToken;
  }
  return headers;
}

export function detectPlatformLabel(): string {
  if (typeof navigator === 'undefined') return 'web';
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes('android')) return 'web-android';
  if (ua.includes('iphone') || ua.includes('ipad')) return 'web-ios';
  if (ua.includes('mac')) return 'web-macos';
  if (ua.includes('win')) return 'web-windows';
  if (ua.includes('linux')) return 'web-linux';
  return 'web';
}

export async function registerFcmWebPush(params: {
  userId: string;
  uid?: string;
  username?: string;
  vapidKey?: string;
  preferences: WebPushPreferences;
  userSessionToken?: string | null;
  fbUser?: FirebaseUser | null;
  oauthAccessToken?: string | null;
  requestPermission?: boolean;
}): Promise<{
  ok: boolean;
  token?: string;
  permission: WebPushPermission;
  error?: string;
  diagnosticCode?: string;
  diagnosticDetails?: string;
}> {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const platform = detectPlatformLabel();

  logFcmSubscriptionStep('start', 'info', 'Iniciando fluxo de inscrição Web Push (FCM)', {
    projectId: FIREBASE_PROJECT_ID,
    origin,
    platform,
    userId: params.userId,
    hasFbUser: Boolean(params.fbUser || auth.currentUser),
  });

  const supported = await isFcmMessagingSupported();
  if (!supported) {
    const errMsg = 'Este navegador ou contexto não suporta Web Push em segundo plano.';
    logFcmSubscriptionStep('support-check', 'warn', errMsg, { origin });
    return {
      ok: false,
      permission: 'unsupported',
      error: errMsg,
      diagnosticCode: 'UNSUPPORTED_BROWSER_CONTEXT',
    };
  }

  let permission = Notification.permission;
  if (permission === 'default' && params.requestPermission !== false) {
    permission = await Notification.requestPermission();
  }
  logFcmSubscriptionStep('permission', permission === 'granted' ? 'info' : 'warn', `Permissão de notificação: ${permission}`);
  if (permission !== 'granted') {
    return {
      ok: false,
      permission,
      error:
        permission === 'denied'
          ? 'Permissão de notificações bloqueada no navegador. Libere no ícone de cadeado da barra de endereços.'
          : 'Permissão de notificações não concedida.',
      diagnosticCode: permission === 'denied' ? 'PERMISSION_DENIED' : 'PERMISSION_DISMISSED',
    };
  }

  const serverCfg = await fetchServerPushConfig();
  const effectiveVapidKey = (params.vapidKey || '').trim() || serverCfg.vapidKey;
  const vapidAudit = inspectVapidKeyFormat(effectiveVapidKey);
  logFcmSubscriptionStep(
    'vapid-audit',
    vapidAudit.isValidP256PublicKey ? 'info' : 'error',
    vapidAudit.isValidP256PublicKey
      ? 'Chave pública VAPID validada (ECDSA P-256 65 bytes).'
      : vapidAudit.issue || 'Chave pública VAPID inválida ou ausente.',
    { ...vapidAudit }
  );

  if (!effectiveVapidKey) {
    return {
      ok: false,
      permission,
      error:
        'Chave pública Web Push (VAPID) do Firebase Cloud Messaging ainda não configurada no Painel ADM ou .env.',
      diagnosticCode: 'MISSING_VAPID_KEY',
    };
  }

  if (!vapidAudit.isValidP256PublicKey) {
    return {
      ok: false,
      permission,
      error: vapidAudit.issue || 'A chave pública VAPID configurada é inválida.',
      diagnosticCode: 'INVALID_VAPID_KEY',
      diagnosticDetails: `VAPID Audit: ${JSON.stringify(vapidAudit, null, 2)}`,
    };
  }

  let swReg: ServiceWorkerRegistration | undefined;
  let fisAudit = await auditFirebaseInstallationAuth(db.app, {
    forceRefresh: false,
    attemptResetOnFailure: false,
  });

  const activeFbUser = params.fbUser || auth.currentUser;
  let clientOAuthAudit = await auditClientCredentialAndOAuth2Scopes({
    fbUser: activeFbUser,
    oauthAccessToken: params.oauthAccessToken,
    fisAudit,
  });

  try {
    swReg = await getPushRegistration();
    const swState = swReg.active?.state || swReg.waiting?.state || swReg.installing?.state || 'unknown';
    logFcmSubscriptionStep('service-worker', 'info', `Service Worker FCM pronto (${swReg.scope})`, {
      scope: swReg.scope,
      state: swState,
    });

    // Pré-auditoria FIS (x-goog-firebase-installations-auth) antes de invocar getToken
    if (!fisAudit.ok || !fisAudit.hasAuthToken || !fisAudit.isJwtStructureValid) {
      logFcmSubscriptionStep(
        'fis-audit-retry',
        'warn',
        'Credencial FIS ausente ou inválida na verificação prévia; tentando atualização forçada e reset local.',
        { ...fisAudit }
      );
      fisAudit = await auditFirebaseInstallationAuth(db.app, {
        forceRefresh: true,
        attemptResetOnFailure: true,
      });
    } else {
      logFcmSubscriptionStep('fis-audit', 'info', 'Credencial FIS (x-goog-firebase-installations-auth) verificada.', {
        ...fisAudit,
      });
    }

    clientOAuthAudit = await auditClientCredentialAndOAuth2Scopes({
      fbUser: activeFbUser,
      oauthAccessToken: params.oauthAccessToken,
      fisAudit,
    });
    logFcmSubscriptionStep(
      'oauth2-scope-audit',
      clientOAuthAudit.credentialSource === 'oauth2_access_token' &&
        !clientOAuthAudit.hasSufficientMessagingScope
        ? 'warn'
        : 'info',
      clientOAuthAudit.note,
      { ...clientOAuthAudit }
    );

    const messaging = getMessaging(db.app);
    let token = '';

    try {
      token = await getToken(messaging, {
        vapidKey: effectiveVapidKey,
        serviceWorkerRegistration: swReg,
      });
    } catch (firstErr) {
      const msgLower = String(
        (firstErr as { code?: string; message?: string })?.code ||
          (firstErr as { message?: string })?.message ||
          ''
      ).toLowerCase();

      // Se falhar com messaging/token-subscribe-failed / 401, força renovação do FIS token uma única vez antes de reportar erro
      if (
        msgLower.includes('messaging/token-subscribe-failed') ||
        msgLower.includes('unauthenticated') ||
        msgLower.includes('401')
      ) {
        logFcmSubscriptionStep(
          'token-subscribe-retry',
          'warn',
          'Erro messaging/token-subscribe-failed detectado na 1ª tentativa; renovando instalação Firebase (FIS) e tentando novamente...',
          {
            code: (firstErr as { code?: string })?.code,
            message: firstErr instanceof Error ? firstErr.message : String(firstErr),
          }
        );
        fisAudit = await auditFirebaseInstallationAuth(db.app, {
          forceRefresh: true,
          attemptResetOnFailure: true,
        });
        token = await getToken(messaging, {
          vapidKey: effectiveVapidKey,
          serviceWorkerRegistration: swReg,
        });
      } else {
        throw firstErr;
      }
    }

    if (!token) {
      logFcmSubscriptionStep('token-empty', 'error', 'getToken retornou string vazia.');
      return {
        ok: false,
        permission,
        error: 'Não foi possível gerar o token FCM neste navegador.',
        diagnosticCode: 'EMPTY_FCM_TOKEN',
      };
    }

    logFcmSubscriptionStep('token-success', 'info', 'Token FCM emitido com sucesso.', {
      tokenLength: token.length,
      tokenPreview: `${token.slice(0, 8)}...${token.slice(-6)}`,
    });

    const tokenId = buildTokenDocId(params.uid || params.userId, token);

    saveStoredWebPushMeta({
      enabled: true,
      token,
      tokenId,
      userId: params.userId,
      preferences: params.preferences,
      updatedAt: Date.now(),
    });
    saveWebPushPreferences(params.preferences);

    const headers = await buildAuthHeaders(params.userSessionToken);
    await fetch('/api/push/register', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        userId: params.userId,
        uid: params.uid,
        username: params.username,
        token,
        platform,
        preferences: params.preferences,
      }),
    }).catch(() => {});

    if (activeFbUser && activeFbUser.emailVerified) {
      await savePushTokenToCloud(
        {
          tokenId,
          userId: params.userId,
          token,
          platform,
          enabled: true,
          preferences: params.preferences,
        },
        activeFbUser
      ).catch(() => {});
    }

    return { ok: true, token, permission };
  } catch (err) {
    const authHeaders = await buildAuthHeaders(params.userSessionToken).catch(() => ({}));
    const [latestFisAudit, serverOAuthAudit] = await Promise.all([
      auditFirebaseInstallationAuth(db.app, {
        forceRefresh: false,
        attemptResetOnFailure: false,
      }),
      fetchServerFcmOAuthDiagnostics(authHeaders),
    ]);

    const latestClientAudit = await auditClientCredentialAndOAuth2Scopes({
      fbUser: activeFbUser,
      oauthAccessToken: params.oauthAccessToken,
      fisAudit: latestFisAudit,
    });

    const diagnosis = captureFcmTokenSubscribeError({
      err,
      projectId: FIREBASE_PROJECT_ID,
      swScope: swReg?.scope || FCM_SW_SCOPE,
      swState: swReg?.active?.state || swReg?.waiting?.state || swReg?.installing?.state,
      vapidAudit,
      fisAudit: latestFisAudit,
      clientOAuthAudit: latestClientAudit,
      serverOAuthAudit,
    });

    return {
      ok: false,
      permission,
      error: diagnosis.userMessagePtBr,
      diagnosticCode: diagnosis.rootCauseCode,
      diagnosticDetails: diagnosis.diagnosticSummary,
    };
  }
}

export async function unregisterFcmWebPush(params: {
  userId: string;
  userSessionToken?: string | null;
  fbUser?: FirebaseUser | null;
}): Promise<void> {
  const stored = loadStoredWebPushMeta();
  const tokenToRemove = stored?.token;
  const tokenIdToRemove = stored?.tokenId;

  saveStoredWebPushMeta(null);

  try {
    if (await isFcmMessagingSupported()) {
      const messaging = getMessaging(db.app);
      await deleteToken(messaging).catch(() => {});
    }
  } catch {
    // Ignore FCM token deletion errors
  }

  if (tokenToRemove) {
    const headers = await buildAuthHeaders(params.userSessionToken);
    await fetch('/api/push/unregister', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        userId: params.userId,
        token: tokenToRemove,
      }),
    }).catch(() => {});
  }

  const activeFbUser = params.fbUser || auth.currentUser;
  if (activeFbUser && activeFbUser.emailVerified && tokenIdToRemove) {
    await deletePushTokenFromCloud(tokenIdToRemove, activeFbUser).catch(() => {});
  }
}

export interface ForegroundPushPayload {
  title?: string;
  body?: string;
  url?: string;
  type?: string;
  actorUsername?: string;
  postId?: string;
}

export async function subscribeForegroundFcmMessages(
  onPayload: (payload: ForegroundPushPayload) => void
): Promise<() => void> {
  if (!(await isFcmMessagingSupported())) return () => {};
  try {
    const messaging = getMessaging(db.app);
    return onMessage(messaging, (msg) => {
      const data = (msg.data || {}) as Record<string, string>;
      onPayload({
        title: data.title || msg.notification?.title,
        body: data.body || msg.notification?.body,
        url: data.url,
        type: data.type,
        actorUsername: data.actorUsername,
        postId: data.postId,
      });
    });
  } catch {
    return () => {};
  }
}

export async function triggerServerWebPush(params: {
  recipientId: string;
  recipientUid?: string;
  recipientUsername?: string;
  actorId: string;
  actorUid?: string;
  actorUsername: string;
  actorDisplayName: string;
  type: 'follow' | 'like' | 'comment' | 'mention' | 'message';
  postId?: string;
  text?: string;
  eventId?: string;
  userSessionToken?: string | null;
}): Promise<void> {
  if (!params.recipientId || params.recipientId === params.actorId) return;
  try {
    const headers = await buildAuthHeaders(params.userSessionToken);
    await fetch('/api/push/notify', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        recipientId: params.recipientId,
        recipientUid: params.recipientUid,
        recipientUsername: params.recipientUsername,
        actorId: params.actorId,
        actorUid: params.actorUid,
        actorUsername: params.actorUsername,
        actorDisplayName: params.actorDisplayName,
        type: params.type,
        postId: params.postId,
        text: params.text,
        eventId: params.eventId,
      }),
    });
  } catch {
    // Non-blocking background push dispatch
  }
}
