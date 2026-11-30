import type { FirebaseApp } from 'firebase/app';
import { GoogleAuthProvider, type User as FirebaseUser } from 'firebase/auth';
import {
  deleteInstallations,
  getId,
  getInstallations,
  getToken as getInstallationToken,
} from 'firebase/installations';
import { FIREBASE_PROJECT_ID } from './firebase';

export const REQUIRED_FCM_OAUTH_SCOPES = [
  'https://www.googleapis.com/auth/firebase.messaging',
  'https://www.googleapis.com/auth/cloud-platform',
] as const;

export type FcmLogLevel = 'info' | 'warn' | 'error';

export interface FcmSubscriptionLogEntry {
  id: string;
  timestamp: number;
  isoTime: string;
  step: string;
  level: FcmLogLevel;
  message: string;
  details?: Record<string, unknown>;
}

export interface VapidKeyAudit {
  present: boolean;
  length: number;
  byteLength: number;
  startsWithB: boolean;
  isValidP256PublicKey: boolean;
  maskedPreview: string;
  issue?: string;
}

export interface FirebaseInstallationsAudit {
  ok: boolean;
  fidMasked: string;
  hasAuthToken: boolean;
  tokenLength: number;
  tokenMasked: string;
  isJwtStructureValid: boolean;
  tokenExpiresAtIso?: string;
  isExpired?: boolean;
  usedForceRefresh?: boolean;
  resetAttempted?: boolean;
  errorCode?: string;
  errorMessage?: string;
}

export interface OAuth2ScopeAudit {
  credentialSource:
    | 'oauth2_access_token'
    | 'firebase_id_token'
    | 'fis_installation_token'
    | 'server_service_account'
    | 'none';
  hasCredential: boolean;
  tokenMasked: string;
  grantedScopes: string[];
  requiredScopes: string[];
  matchedMessagingScopes: string[];
  missingMessagingScopes: string[];
  hasSufficientMessagingScope: boolean;
  expiresInSec?: number;
  firebaseSignInProvider?: string;
  tokenInfoError?: string;
  note: string;
}

export type FcmRootCauseCode =
  | 'MISSING_FIS_AUTH'
  | 'INSUFFICIENT_OAUTH_SCOPE'
  | 'INVALID_VAPID_KEY'
  | 'API_KEY_OR_APP_RESTRICTED'
  | 'SW_REGISTRATION_FAILED'
  | 'UNAUTHENTICATED_401'
  | 'UNKNOWN';

export interface FcmDiagnoseResult {
  isTokenSubscribeFailed: boolean;
  errorCode: string;
  rawMessage: string;
  rootCauseCode: FcmRootCauseCode;
  userMessagePtBr: string;
  diagnosticSummary: string;
  vapidAudit: VapidKeyAudit;
  fisAudit: FirebaseInstallationsAudit;
  clientOAuthAudit: OAuth2ScopeAudit;
  serverOAuthAudit: OAuth2ScopeAudit | null;
  logs: FcmSubscriptionLogEntry[];
}

const MAX_LOG_ENTRIES = 80;
const OAUTH_TOKEN_SESSION_KEY = 'lumina_oauth2_access_token_v1';
const logBuffer: FcmSubscriptionLogEntry[] = [];

export function maskCredential(value?: string | null): string {
  const clean = typeof value === 'string' ? value.trim() : '';
  if (!clean) return '(ausente)';
  if (clean.length <= 12) return `${clean.slice(0, 3)}***(${clean.length}ch)`;
  return `${clean.slice(0, 6)}...${clean.slice(-4)} (${clean.length}ch)`;
}

export function logFcmSubscriptionStep(
  step: string,
  level: FcmLogLevel,
  message: string,
  details?: Record<string, unknown>
): FcmSubscriptionLogEntry {
  const now = Date.now();
  const entry: FcmSubscriptionLogEntry = {
    id: `fcm_${now}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: now,
    isoTime: new Date(now).toISOString(),
    step,
    level,
    message,
    ...(details ? { details } : {}),
  };

  logBuffer.push(entry);
  if (logBuffer.length > MAX_LOG_ENTRIES) {
    logBuffer.splice(0, logBuffer.length - MAX_LOG_ENTRIES);
  }

  const prefix = `[Lumina FCM][${step}] ${message}`;
  if (level === 'error') {
    console.error(prefix, details || '');
  } else if (level === 'warn') {
    console.warn(prefix, details || '');
  } else {
    console.info(prefix, details || '');
  }

  return entry;
}

export function getFcmDiagnosticLogs(): FcmSubscriptionLogEntry[] {
  return [...logBuffer];
}

export function clearFcmDiagnosticLogs(): void {
  logBuffer.length = 0;
}

export function captureGoogleOAuthAccessToken(accessToken?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    const clean = typeof accessToken === 'string' ? accessToken.trim() : '';
    if (clean) {
      sessionStorage.setItem(OAUTH_TOKEN_SESSION_KEY, clean);
    }
  } catch {
    // Ignore restricted storage
  }
}

export function clearCapturedGoogleOAuthAccessToken(): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(OAUTH_TOKEN_SESSION_KEY);
  } catch {
    // Ignore restricted storage
  }
}

export function getCapturedGoogleOAuthAccessToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(OAUTH_TOKEN_SESSION_KEY);
    return raw && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

export function extractGoogleOAuthTokenFromCredentialResult(cred: unknown): string | null {
  try {
    const oauthCred = GoogleAuthProvider.credentialFromResult(
      cred as Parameters<typeof GoogleAuthProvider.credentialFromResult>[0]
    );
    const token = oauthCred?.accessToken || null;
    if (token) {
      captureGoogleOAuthAccessToken(token);
    }
    return token;
  } catch {
    return null;
  }
}

function decodeBase64UrlToBytes(input: string): Uint8Array | null {
  try {
    const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (normalized.length % 4)) % 4;
    const padded = normalized + '='.repeat(padLen);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function decodeJwtClaimsUnsafe(jwt: string): Record<string, unknown> | null {
  const parts = jwt.split('.');
  if (parts.length !== 3) return null;
  const bytes = decodeBase64UrlToBytes(parts[1]);
  if (!bytes) return null;
  try {
    const json = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(json) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function inspectVapidKeyFormat(vapidKey?: string | null): VapidKeyAudit {
  const clean = typeof vapidKey === 'string' ? vapidKey.trim() : '';
  if (!clean) {
    return {
      present: false,
      length: 0,
      byteLength: 0,
      startsWithB: false,
      isValidP256PublicKey: false,
      maskedPreview: '(ausente)',
      issue: 'Chave pública VAPID não configurada.',
    };
  }

  const decoded = decodeBase64UrlToBytes(clean);
  const byteLength = decoded?.length ?? 0;
  const startsWithB = clean.startsWith('B');
  const isUncompressedP256 = Boolean(decoded && byteLength === 65 && decoded[0] === 0x04);

  let issue: string | undefined;
  if (!decoded) {
    issue = 'A chave VAPID contém caracteres inválidos para Base64URL.';
  } else if (byteLength === 32) {
    issue =
      'A chave informada tem 32 bytes (parece ser a chave PRIVADA VAPID, não a chave PÚBLICA de 65 bytes).';
  } else if (clean.startsWith('AIza')) {
    issue = 'Foi informada uma API Key do Firebase em vez do Par de chaves Web Push (VAPID).';
  } else if (!isUncompressedP256) {
    issue = `Formato VAPID inesperado (${byteLength} bytes; esperado 65 bytes iniciando com 0x04 / "B").`;
  }

  return {
    present: true,
    length: clean.length,
    byteLength,
    startsWithB,
    isValidP256PublicKey: isUncompressedP256,
    maskedPreview: maskCredential(clean),
    ...(issue ? { issue } : {}),
  };
}

export async function auditFirebaseInstallationAuth(
  app: FirebaseApp,
  options?: { forceRefresh?: boolean; attemptResetOnFailure?: boolean }
): Promise<FirebaseInstallationsAudit> {
  const forceRefresh = Boolean(options?.forceRefresh);
  let resetAttempted = false;

  const inspectOnce = async (force: boolean): Promise<FirebaseInstallationsAudit> => {
    const installations = getInstallations(app);
    const [fid, fisToken] = await Promise.all([
      getId(installations),
      getInstallationToken(installations, force),
    ]);

    const cleanToken = typeof fisToken === 'string' ? fisToken.trim() : '';
    const claims = cleanToken ? decodeJwtClaimsUnsafe(cleanToken) : null;
    const isJwtStructureValid = Boolean(cleanToken && claims);
    const expSec = typeof claims?.exp === 'number' ? claims.exp : undefined;
    const expMs = expSec ? expSec * 1000 : undefined;
    const isExpired = typeof expMs === 'number' ? expMs <= Date.now() : undefined;

    return {
      ok: Boolean(fid && cleanToken && isJwtStructureValid && !isExpired),
      fidMasked: maskCredential(fid),
      hasAuthToken: Boolean(cleanToken),
      tokenLength: cleanToken.length,
      tokenMasked: maskCredential(cleanToken),
      isJwtStructureValid,
      ...(expMs ? { tokenExpiresAtIso: new Date(expMs).toISOString(), isExpired } : {}),
      usedForceRefresh: force,
      resetAttempted,
    };
  };

  try {
    let audit = await inspectOnce(forceRefresh);

    if ((!audit.ok || !audit.hasAuthToken) && options?.attemptResetOnFailure) {
      resetAttempted = true;
      logFcmSubscriptionStep(
        'fis-reset',
        'warn',
        'Token FIS ausente ou expirado. Recriando instalação Firebase local (deleteInstallations)...',
        { previousAudit: audit }
      );
      try {
        const installations = getInstallations(app);
        await deleteInstallations(installations);
        audit = await inspectOnce(true);
      } catch (resetErr) {
        const errObj = resetErr as { code?: string; message?: string };
        return {
          ok: false,
          fidMasked: audit.fidMasked,
          hasAuthToken: false,
          tokenLength: 0,
          tokenMasked: '(ausente)',
          isJwtStructureValid: false,
          usedForceRefresh: true,
          resetAttempted: true,
          errorCode: errObj?.code || 'installations/reset-failed',
          errorMessage: errObj?.message || String(resetErr),
        };
      }
    }

    return audit;
  } catch (err) {
    const errObj = err as { code?: string; message?: string };
    const code = errObj?.code || 'installations/unknown';
    const message = errObj?.message || String(err);

    if (options?.attemptResetOnFailure) {
      resetAttempted = true;
      logFcmSubscriptionStep(
        'fis-reset-after-error',
        'warn',
        'Falha ao obter credencial FIS; tentando limpar e gerar nova instalação Firebase.',
        { errorCode: code, errorMessage: message }
      );
      try {
        const installations = getInstallations(app);
        await deleteInstallations(installations).catch(() => {});
        return await inspectOnce(true);
      } catch (retryErr) {
        const retryObj = retryErr as { code?: string; message?: string };
        return {
          ok: false,
          fidMasked: '(erro)',
          hasAuthToken: false,
          tokenLength: 0,
          tokenMasked: '(ausente)',
          isJwtStructureValid: false,
          usedForceRefresh: true,
          resetAttempted: true,
          errorCode: retryObj?.code || code,
          errorMessage: retryObj?.message || message,
        };
      }
    }

    return {
      ok: false,
      fidMasked: '(erro)',
      hasAuthToken: false,
      tokenLength: 0,
      tokenMasked: '(ausente)',
      isJwtStructureValid: false,
      usedForceRefresh: forceRefresh,
      resetAttempted,
      errorCode: code,
      errorMessage: message,
    };
  }
}

export function evaluateOAuth2Scopes(grantedScopes: string[]): {
  matchedMessagingScopes: string[];
  missingMessagingScopes: string[];
  hasSufficientMessagingScope: boolean;
} {
  const normalized = new Set(
    grantedScopes.map((s) => s.trim()).filter(Boolean)
  );
  const matched = REQUIRED_FCM_OAUTH_SCOPES.filter((req) => normalized.has(req));
  const missing =
    matched.length > 0
      ? []
      : [...REQUIRED_FCM_OAUTH_SCOPES];
  return {
    matchedMessagingScopes: matched,
    missingMessagingScopes: missing,
    hasSufficientMessagingScope: matched.length > 0,
  };
}

export async function inspectOAuth2AccessTokenScopes(
  accessToken: string
): Promise<OAuth2ScopeAudit> {
  const clean = accessToken.trim();
  if (!clean) {
    return {
      credentialSource: 'none',
      hasCredential: false,
      tokenMasked: '(ausente)',
      grantedScopes: [],
      requiredScopes: [...REQUIRED_FCM_OAUTH_SCOPES],
      matchedMessagingScopes: [],
      missingMessagingScopes: [...REQUIRED_FCM_OAUTH_SCOPES],
      hasSufficientMessagingScope: false,
      note: 'Nenhum access_token OAuth 2 presente.',
    };
  }

  try {
    const res = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(clean)}`
    );
    const data = (await res.json().catch(() => ({}))) as {
      scope?: string;
      expires_in?: string | number;
      error_description?: string;
      error?: string;
    };

    if (!res.ok) {
      return {
        credentialSource: 'oauth2_access_token',
        hasCredential: true,
        tokenMasked: maskCredential(clean),
        grantedScopes: [],
        requiredScopes: [...REQUIRED_FCM_OAUTH_SCOPES],
        matchedMessagingScopes: [],
        missingMessagingScopes: [...REQUIRED_FCM_OAUTH_SCOPES],
        hasSufficientMessagingScope: false,
        tokenInfoError:
          data.error_description || data.error || `HTTP ${res.status} ao validar tokeninfo`,
        note: 'O token OAuth 2 informado está expirado, revogado ou inválido no endpoint tokeninfo.',
      };
    }

    const grantedScopes = typeof data.scope === 'string'
      ? data.scope.split(/\s+/).map((s) => s.trim()).filter(Boolean)
      : [];
    const evalRes = evaluateOAuth2Scopes(grantedScopes);
    const expiresInSec = data.expires_in ? Number(data.expires_in) : undefined;

    return {
      credentialSource: 'oauth2_access_token',
      hasCredential: true,
      tokenMasked: maskCredential(clean),
      grantedScopes,
      requiredScopes: [...REQUIRED_FCM_OAUTH_SCOPES],
      ...evalRes,
      ...(Number.isFinite(expiresInSec) ? { expiresInSec } : {}),
      note: evalRes.hasSufficientMessagingScope
        ? 'O token OAuth 2 contém escopo suficiente para o serviço Firebase Cloud Messaging.'
        : 'O token OAuth 2 do usuário possui apenas escopos básicos de perfil/login (não inclui firebase.messaging nem cloud-platform).',
    };
  } catch (err) {
    return {
      credentialSource: 'oauth2_access_token',
      hasCredential: true,
      tokenMasked: maskCredential(clean),
      grantedScopes: [],
      requiredScopes: [...REQUIRED_FCM_OAUTH_SCOPES],
      matchedMessagingScopes: [],
      missingMessagingScopes: [...REQUIRED_FCM_OAUTH_SCOPES],
      hasSufficientMessagingScope: false,
      tokenInfoError: err instanceof Error ? err.message : 'Erro de rede ao consultar tokeninfo.',
      note: 'Não foi possível validar os escopos do token OAuth 2 no endpoint tokeninfo.',
    };
  }
}

export async function auditClientCredentialAndOAuth2Scopes(params: {
  fbUser?: FirebaseUser | null;
  oauthAccessToken?: string | null;
  fisAudit?: FirebaseInstallationsAudit;
}): Promise<OAuth2ScopeAudit> {
  const oauthToken = (params.oauthAccessToken || getCapturedGoogleOAuthAccessToken() || '').trim();
  if (oauthToken) {
    return inspectOAuth2AccessTokenScopes(oauthToken);
  }

  if (params.fbUser) {
    try {
      const idTokenResult = await params.fbUser.getIdTokenResult();
      const signInProvider = idTokenResult.signInProvider || 'firebase';
      const claims = idTokenResult.claims || {};
      const claimScopes =
        typeof claims.scope === 'string'
          ? claims.scope.split(/\s+/).filter(Boolean)
          : [];
      const evalRes = evaluateOAuth2Scopes(claimScopes);

      return {
        credentialSource: 'firebase_id_token',
        hasCredential: Boolean(idTokenResult.token),
        tokenMasked: maskCredential(idTokenResult.token),
        grantedScopes: claimScopes,
        requiredScopes: [...REQUIRED_FCM_OAUTH_SCOPES],
        ...evalRes,
        firebaseSignInProvider: signInProvider,
        note: params.fisAudit?.hasAuthToken
          ? 'Firebase Auth ID Token (OIDC) não carrega escopos OAuth 2 do FCM diretamente; o SDK Web utiliza o cabeçalho "x-goog-firebase-installations-auth: FIS <token>" para autenticar em fcmregistrations.googleapis.com.'
          : 'Usuário autenticado apenas com Firebase ID Token sem escopos OAuth 2 do FCM e sem token FIS válido nas Instalações do Firebase.',
      };
    } catch (err) {
      return {
        credentialSource: 'firebase_id_token',
        hasCredential: false,
        tokenMasked: '(erro)',
        grantedScopes: [],
        requiredScopes: [...REQUIRED_FCM_OAUTH_SCOPES],
        matchedMessagingScopes: [],
        missingMessagingScopes: [...REQUIRED_FCM_OAUTH_SCOPES],
        hasSufficientMessagingScope: false,
        tokenInfoError: err instanceof Error ? err.message : String(err),
        note: 'Falha ao ler Firebase ID Token do usuário atual.',
      };
    }
  }

  return {
    credentialSource: 'none',
    hasCredential: false,
    tokenMasked: '(ausente)',
    grantedScopes: [],
    requiredScopes: [...REQUIRED_FCM_OAUTH_SCOPES],
    matchedMessagingScopes: [],
    missingMessagingScopes: [...REQUIRED_FCM_OAUTH_SCOPES],
    hasSufficientMessagingScope: false,
    note: 'Nenhum access_token OAuth 2 ou Firebase ID Token encontrado na sessão do navegador. A inscrição Web Push depende integralmente de "x-goog-firebase-installations-auth: FIS <token>".',
  };
}

export async function fetchServerFcmOAuthDiagnostics(
  authHeaders?: Record<string, string>
): Promise<OAuth2ScopeAudit | null> {
  try {
    const res = await fetch('/api/push/diagnose', {
      method: 'GET',
      headers: authHeaders || {},
    });
    const ct = res.headers.get('content-type') || '';
    if (!res.ok || !ct.includes('application/json')) return null;
    const data = (await res.json()) as {
      serverOAuthAudit?: OAuth2ScopeAudit;
    };
    return data.serverOAuthAudit || null;
  } catch {
    return null;
  }
}

function extractFirebaseMessagingErrorMeta(err: unknown): {
  code: string;
  message: string;
  customData?: Record<string, unknown>;
  isTokenSubscribeFailed: boolean;
  isUnauthenticated401: boolean;
} {
  const errObj = (err && typeof err === 'object' ? err : {}) as {
    code?: unknown;
    message?: unknown;
    customData?: unknown;
  };
  const code = typeof errObj.code === 'string' ? errObj.code : '';
  const message =
    err instanceof Error
      ? err.message
      : typeof errObj.message === 'string'
      ? errObj.message
      : String(err || 'Erro desconhecido');
  const customData =
    errObj.customData && typeof errObj.customData === 'object'
      ? (errObj.customData as Record<string, unknown>)
      : undefined;

  const normalized = `${code} ${message}`.toLowerCase();
  const isTokenSubscribeFailed =
    code === 'messaging/token-subscribe-failed' ||
    normalized.includes('messaging/token-subscribe-failed');
  const isUnauthenticated401 =
    normalized.includes('unauthenticated') ||
    normalized.includes('401') ||
    normalized.includes('oauth 2') ||
    normalized.includes('authentication credential') ||
    normalized.includes('credencial de autenticação necessária');

  return {
    code: code || (isTokenSubscribeFailed ? 'messaging/token-subscribe-failed' : 'messaging/unknown'),
    message,
    customData,
    isTokenSubscribeFailed,
    isUnauthenticated401,
  };
}

export function captureFcmTokenSubscribeError(params: {
  err: unknown;
  projectId?: string;
  swScope?: string;
  swState?: string;
  vapidAudit: VapidKeyAudit;
  fisAudit: FirebaseInstallationsAudit;
  clientOAuthAudit: OAuth2ScopeAudit;
  serverOAuthAudit?: OAuth2ScopeAudit | null;
}): FcmDiagnoseResult {
  const meta = extractFirebaseMessagingErrorMeta(params.err);
  const projectId = params.projectId || FIREBASE_PROJECT_ID;

  let rootCauseCode: FcmRootCauseCode = 'UNKNOWN';
  let userMessagePtBr = meta.message;

  if (!params.vapidAudit.isValidP256PublicKey) {
    rootCauseCode = 'INVALID_VAPID_KEY';
    userMessagePtBr =
      params.vapidAudit.issue ||
      'A chave pública VAPID configurada no FCM é inválida.';
  } else if (!params.fisAudit.ok || !params.fisAudit.hasAuthToken || !params.fisAudit.isJwtStructureValid) {
    rootCauseCode = 'MISSING_FIS_AUTH';
    const fisDetail = params.fisAudit.errorCode ? ` (${params.fisAudit.errorCode})` : '';
    userMessagePtBr =
      `Falha ao autenticar a instalação do navegador no FCM (messaging/token-subscribe-failed): ` +
      `o token FIS do Firebase Installations não foi emitido ou está inválido${fisDetail}. ` +
      `Verifique se a API "Firebase Installations API" e "Firebase Cloud Messaging API" estão ativas e sem bloqueio de domínio na API Key do projeto ${projectId}.`;
  } else if (
    params.clientOAuthAudit.credentialSource === 'oauth2_access_token' &&
    !params.clientOAuthAudit.hasSufficientMessagingScope
  ) {
    rootCauseCode = 'INSUFFICIENT_OAUTH_SCOPE';
    userMessagePtBr =
      `Credencial OAuth 2 sem escopo suficiente para mensageria (${meta.code}): ` +
      `escopos encontrados [${params.clientOAuthAudit.grantedScopes.join(', ') || 'nenhum'}], ` +
      `mas é obrigatório incluir "https://www.googleapis.com/auth/firebase.messaging" (ou "cloud-platform") ou enviar o cabeçalho FIS válido.`;
  } else if (meta.isTokenSubscribeFailed && meta.isUnauthenticated401) {
    rootCauseCode = 'UNAUTHENTICATED_401';
    userMessagePtBr =
      `Erro 401 UNAUTHENTICATED ao inscrever no FCM (${meta.code}): ` +
      `a requisição para fcmregistrations.googleapis.com foi rejeitada por falta de credencial válida ` +
      `(cabeçalho "x-goog-firebase-installations-auth: FIS <token>" inválido/rejeitado ou API Key sem permissão para FCM/Installations no projeto ${projectId}).`;
  } else if (meta.isTokenSubscribeFailed) {
    rootCauseCode = 'API_KEY_OR_APP_RESTRICTED';
    userMessagePtBr =
      `Falha ao inscrever token no FCM (${meta.code}): ${meta.message}. ` +
      `Verifique a chave VAPID, a API Firebase Installations e as restrições de HTTP referrer da API Key no Google Cloud.`;
  }

  const lines: string[] = [
    `Erro capturado: ${meta.code} | Causa provável: ${rootCauseCode}`,
    `Projeto Firebase: ${projectId} | SW: ${params.swScope || '(desconhecido)'} (${params.swState || 'desconhecido'})`,
    `VAPID Key: presente=${params.vapidAudit.present} | válidaP256=${params.vapidAudit.isValidP256PublicKey} (${params.vapidAudit.byteLength}B) | preview=${params.vapidAudit.maskedPreview}${params.vapidAudit.issue ? ` | problema=${params.vapidAudit.issue}` : ''}`,
    `Firebase Installations (FIS): ok=${params.fisAudit.ok} | hasAuthToken=${params.fisAudit.hasAuthToken} | jwtVálido=${params.fisAudit.isJwtStructureValid} | fid=${params.fisAudit.fidMasked} | token=${params.fisAudit.tokenMasked}${params.fisAudit.errorCode ? ` | erroFIS=${params.fisAudit.errorCode}: ${params.fisAudit.errorMessage}` : ''}`,
    `OAuth 2 Cliente: fonte=${params.clientOAuthAudit.credentialSource} | escopoSuficiente=${params.clientOAuthAudit.hasSufficientMessagingScope} | concedidos=[${params.clientOAuthAudit.grantedScopes.join(', ') || 'nenhum'}] | exigidos=[${REQUIRED_FCM_OAUTH_SCOPES.join(' | ')}]`,
  ];

  if (params.serverOAuthAudit) {
    lines.push(
      `OAuth 2 Servidor (FCM v1): credencial=${params.serverOAuthAudit.hasCredential} | escopoSuficiente=${params.serverOAuthAudit.hasSufficientMessagingScope} | concedidos=[${params.serverOAuthAudit.grantedScopes.join(', ') || 'nenhum'}]`
    );
  }

  lines.push(`Mensagem original FCM: ${meta.message}`);
  const diagnosticSummary = lines.join('\n');

  logFcmSubscriptionStep('token-subscribe-error', 'error', `Erro capturado: ${meta.code}`, {
    rootCauseCode,
    isTokenSubscribeFailed: meta.isTokenSubscribeFailed,
    isUnauthenticated401: meta.isUnauthenticated401,
    customData: meta.customData,
    vapidAudit: params.vapidAudit,
    fisAudit: params.fisAudit,
    clientOAuthAudit: params.clientOAuthAudit,
    serverOAuthAudit: params.serverOAuthAudit || null,
  });

  if (typeof console.groupCollapsed === 'function') {
    console.groupCollapsed(
      `%c[Lumina FCM Diagnóstico] ${meta.code} -> ${rootCauseCode}`,
      'color:#e11d48;font-weight:bold'
    );
    console.error('Resumo Técnico:\n' + diagnosticSummary);
    console.info('Histórico do Fluxo de Inscrição FCM:', getFcmDiagnosticLogs());
    console.groupEnd();
  }

  return {
    isTokenSubscribeFailed: meta.isTokenSubscribeFailed,
    errorCode: meta.code,
    rawMessage: meta.message,
    rootCauseCode,
    userMessagePtBr,
    diagnosticSummary,
    vapidAudit: params.vapidAudit,
    fisAudit: params.fisAudit,
    clientOAuthAudit: params.clientOAuthAudit,
    serverOAuthAudit: params.serverOAuthAudit || null,
    logs: getFcmDiagnosticLogs(),
  };
}
