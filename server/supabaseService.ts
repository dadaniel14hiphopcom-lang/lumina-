import dns from 'node:dns/promises';
import net from 'node:net';

export const DEFAULT_SUPABASE_URL = 'https://jpllpvfunpsqexnvjgdt.supabase.co';

export interface SupabaseRuntimeConfig {
  projectUrl: string;
  schemaName: string;
  anonKey?: string;
  autoSyncUsers: boolean;
  autoSyncPosts: boolean;
  rlsEnforced: boolean;
}

const SELECT_USERS_FULL =
  'id,auth_uid,username,display_name,bio,website,birth_date,avatar_url,cover_url,verified,boosted,restricted,followers,following,updated_at,created_at';
const SELECT_USERS_EXTENDED =
  'id,auth_uid,username,display_name,bio,website,avatar_url,cover_url,verified,boosted,restricted,followers,following,updated_at,created_at';
const SELECT_USERS_CORE =
  'id,auth_uid,username,display_name,bio,avatar_url,cover_url,verified,boosted,restricted,created_at';
const SELECT_POSTS_EXTENDED =
  'id,author_id,author_uid,caption,location,category,aspect_ratio,is_reel,media_urls,media_assets,audio_track,likes,saved_by,comments,views,created_at';
const SELECT_POSTS_CORE =
  'id,author_id,caption,location,category,aspect_ratio,is_reel,media_urls,created_at';
const SELECT_STORIES_EXTENDED =
  'id,author_id,author_uid,media_url,media_type,duration_sec,story_type,template_id,template_bg,template_text_color,music_url,music_title,caption,location,viewed_by,reactions,created_at,expires_at';
const SELECT_STORIES =
  'id,author_id,author_uid,media_url,caption,location,viewed_by,reactions,created_at,expires_at';
const SELECT_MESSAGES_EXTENDED =
  'id,thread_id,sender_id,recipient_id,text,shared_post_id,story_reply_url,audio_url,audio_duration_sec,video_url,video_name,file_url,file_name,file_mime,file_size,reply_to_id,reply_to_sender_id,reply_to_text,reaction,reactions,read_by,seen_at,deleted_for,deleted_for_all,deleted_at,deleted_by,created_at';
const SELECT_MESSAGES_CORE =
  'id,thread_id,sender_id,recipient_id,text,shared_post_id,story_reply_url,audio_url,audio_duration_sec,video_url,video_name,reaction,read_by,created_at';

export function isSecretSupabaseKey(rawKey?: string): boolean {
  const key = (rawKey || '').trim();
  if (!key) return false;
  if (/^sb_secret_/i.test(key)) return true;
  const parts = key.split('.');
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
        role?: string;
      };
      if (payload?.role && payload.role.toLowerCase() === 'service_role') {
        return true;
      }
    } catch {
      // Ignore malformed JWT inspection
    }
  }
  return false;
}

export interface SupabaseUserSyncPayload {
  id: string;
  authUid?: string;
  username: string;
  displayName: string;
  email?: string;
  password?: string;
  bio?: string;
  website?: string;
  birthDate?: string;
  avatarUrl?: string;
  coverUrl?: string;
  verified?: boolean;
  boosted?: boolean;
  restricted?: boolean;
  followers?: string[];
  following?: string[];
  source: 'register' | 'invite' | 'google' | 'admin-sync';
}

export interface SupabasePostSyncPayload {
  id: string;
  authorId: string;
  authorUid?: string;
  postType?: 'media' | 'text';
  textStyle?: string;
  caption?: string;
  location?: string;
  category: string;
  aspectRatio?: string;
  isReel?: boolean;
  audioTrack?: string;
  mediaUrls: string[];
  mediaAssets?: Array<{
    id?: string;
    url: string;
    alt?: string;
    filterCss?: string;
    mediaType?: 'image' | 'video';
    durationSec?: number;
  }>;
  likes?: string[];
  savedBy?: string[];
  comments?: unknown[];
  views?: string[];
  createdAt: number;
}

export interface SupabaseStorySyncPayload {
  id: string;
  authorId: string;
  authorUid?: string;
  mediaUrl: string;
  mediaType?: 'image' | 'video';
  durationSec?: number;
  storyType?: 'media' | 'text';
  templateId?: string;
  templateBg?: string;
  templateTextColor?: string;
  musicUrl?: string;
  musicTitle?: string;
  caption?: string;
  location?: string;
  viewedBy?: string[];
  reactions?: Array<{ userId: string; emoji: string }>;
  createdAt: number;
}

export interface SupabaseMessageSyncPayload {
  id: string;
  threadId: string;
  senderId: string;
  recipientId: string;
  text: string;
  sharedPostId?: string;
  storyReplyUrl?: string;
  audioUrl?: string;
  audioDurationSec?: number;
  videoUrl?: string;
  videoName?: string;
  fileUrl?: string;
  fileName?: string;
  fileMime?: string;
  fileSize?: number;
  replyToId?: string;
  replyToSenderId?: string;
  replyToText?: string;
  reaction?: string;
  reactions?: Record<string, string>;
  readBy?: string[];
  seenAt?: number;
  deletedFor?: string[];
  deletedForAll?: boolean;
  deletedAt?: number;
  deletedBy?: string;
  createdAt: number;
}

export interface SupabaseSyncResult {
  synced: boolean;
  authCreated?: boolean;
  missingKeys?: boolean;
  tableMissing?: boolean;
  httpStatus?: number;
  message: string;
}

function isPrivateOrBlockedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const octets = ip.split('.').map(Number);
    if (octets.length !== 4 || octets.some((n) => Number.isNaN(n))) return true;
    const [a, b] = octets;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (
      lower === '::1' ||
      lower === '::' ||
      lower.startsWith('fe80:') ||
      lower.startsWith('fc') ||
      lower.startsWith('fd')
    ) {
      return true;
    }
    if (lower.startsWith('::ffff:')) {
      return isPrivateOrBlockedIp(lower.slice(7));
    }
    return false;
  }
  return true;
}

export async function resolveValidatedSupabaseOrigin(rawUrl?: string): Promise<string> {
  const candidate = (rawUrl || process.env.SUPABASE_URL || DEFAULT_SUPABASE_URL).trim();
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error('URL do projeto Supabase inválida.');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('A URL do Supabase deve usar HTTPS.');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    throw new Error('Hosts internos não são permitidos para conexão Supabase.');
  }

  if (net.isIP(host)) {
    if (isPrivateOrBlockedIp(host)) {
      throw new Error('Endereços IP privados não são permitidos.');
    }
  } else {
    const records = await dns.lookup(host, { all: true });
    if (records.length === 0 || records.some((r) => isPrivateOrBlockedIp(r.address))) {
      throw new Error('Domínio Supabase inválido ou resolvido para rede privada.');
    }
  }

  return parsed.origin;
}

function getSupabaseKeys(fallbackPublicAnonKey?: string) {
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
  const envAnonKey = process.env.SUPABASE_ANON_KEY?.trim() || '';
  const safeFallbackAnon =
    fallbackPublicAnonKey && !isSecretSupabaseKey(fallbackPublicAnonKey)
      ? fallbackPublicAnonKey.trim()
      : '';
  const anonKey = envAnonKey || safeFallbackAnon;
  const activeKey = serviceRoleKey || anonKey;
  return {
    serviceRoleKey,
    anonKey,
    activeKey,
    hasKeys: Boolean(activeKey),
    hasServiceRole: Boolean(serviceRoleKey),
  };
}

export function hasServerSupabaseWriteKey(config: SupabaseRuntimeConfig): boolean {
  return Boolean(config.projectUrl && getSupabaseKeys(config.anonKey).hasKeys);
}

function isJwtLike(token?: string): boolean {
  const parts = (token || '').trim().split('.');
  return parts.length === 3 && parts.every((p) => p.length > 0);
}

function buildSupabaseHeaders(
  apiKey?: string,
  bearerOverride?: string
): Record<string, string> {
  const headers: Record<string, string> = {};
  const cleanKey = (apiKey || '').trim();
  if (cleanKey) {
    headers.apikey = cleanKey;
    const effectiveBearer =
      (bearerOverride || '').trim() || (isJwtLike(cleanKey) ? cleanKey : '');
    if (effectiveBearer) {
      headers.Authorization = `Bearer ${effectiveBearer}`;
    }
  }
  return headers;
}

function sanitizeSchemaName(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (
    !trimmed ||
    /^sb_(publishable|secret)_/i.test(trimmed) ||
    /^eyJ[a-zA-Z0-9_-]*\.[a-zA-Z0-9_-]*/.test(trimmed) ||
    trimmed.length > 32
  ) {
    return 'public';
  }
  const cleaned = trimmed.replace(/[^a-zA-Z0-9_]/g, '').toLowerCase();
  if (!cleaned || !/^[a-z_][a-z0-9_]*$/.test(cleaned)) {
    return 'public';
  }
  return cleaned;
}

function compactAssetForDb(url?: string, maxDataLen = 280_000): string | null {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed.slice(0, 1000);
  if (/^\/[a-zA-Z0-9._~:/?#[\]@!$&'()*+,;=-]+$/.test(trimmed)) return trimmed.slice(0, 300);
  if (/^data:image\/(png|jpeg|jpg|webp|gif);/i.test(trimmed) && trimmed.length <= maxDataLen) return trimmed;
  if (/^data:audio\/(webm|ogg|mp4|mpeg|wav);/i.test(trimmed) && trimmed.length <= maxDataLen) return trimmed;
  if (/^data:video\/(mp4|webm|quicktime);/i.test(trimmed) && trimmed.length <= maxDataLen) return trimmed;
  return null;
}

function compactAttachmentForDb(url?: string, maxDataLen = 450_000): string | null {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (/^data:(?:text\/html|image\/svg\+xml|application\/xhtml\+xml)/i.test(trimmed)) return null;
  if (/^javascript:/i.test(trimmed)) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed.slice(0, 1000);
  if (/^\/[a-zA-Z0-9._~:/?#[\]@!$&'()*+,;=-]+$/.test(trimmed)) return trimmed.slice(0, 300);
  if (
    /^data:(?:image\/(?:png|jpeg|jpg|webp|gif)|audio\/(?:webm|ogg|mp4|mpeg|wav|aac)|video\/(?:mp4|webm|quicktime)|application\/(?:pdf|json|zip|x-zip-compressed|msword|octet-stream)|text\/(?:plain|csv)|application\/vnd\.);/i.test(
      trimmed
    ) &&
    trimmed.length <= maxDataLen
  ) {
    return trimmed;
  }
  return null;
}

function parseStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val.filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
}

export async function testSupabaseConnection(
  rawProjectUrl?: string,
  rawSchemaName?: string,
  fallbackPublicAnonKey?: string
): Promise<{
  reachable: boolean;
  httpStatus: number;
  tablesReady: boolean;
  hasKeys: boolean;
  hasServiceRole: boolean;
  origin: string;
  statusLabel: string;
}> {
  const origin = await resolveValidatedSupabaseOrigin(rawProjectUrl);
  const schema = sanitizeSchemaName(rawSchemaName);
  const keys = getSupabaseKeys(fallbackPublicAnonKey);

  const headers = buildSupabaseHeaders(keys.activeKey);

  const rootRes = await fetch(new URL('/rest/v1/', origin).toString(), {
    method: 'GET',
    headers,
    signal: AbortSignal.timeout(6000),
  });

  if (!keys.hasKeys) {
    return {
      reachable: rootRes.status < 500,
      httpStatus: rootRes.status,
      tablesReady: false,
      hasKeys: false,
      hasServiceRole: false,
      origin,
      statusLabel: `Supabase alcançado em ${new URL(origin).hostname} (HTTP ${rootRes.status}). Cole sua Chave Pública (anon / publishable) ou configure SUPABASE_SERVICE_ROLE_KEY para gravar usuários reais.`,
    };
  }

  const tableRes = await fetch(
    new URL('/rest/v1/lumina_users?select=id&limit=1', origin).toString(),
    {
      method: 'GET',
      headers: {
        ...headers,
        'Accept-Profile': schema,
      },
      signal: AbortSignal.timeout(6000),
    }
  );

  const tablesReady = tableRes.ok;
  let schemaOutdated = false;
  if (tablesReady) {
    try {
      const schemaProbe = await fetch(
        new URL('/rest/v1/lumina_users?select=id,is_real_user,followers,following,website&limit=1', origin).toString(),
        {
          method: 'GET',
          headers: {
            ...headers,
            'Accept-Profile': schema,
          },
          signal: AbortSignal.timeout(5000),
        }
      );
      if (schemaProbe.status === 400) {
        schemaOutdated = true;
      }
    } catch {
      // Non-fatal schema probe
    }
  }

  let statusLabel = '';
  if (tablesReady && schemaOutdated) {
    statusLabel = `Conectado ao Supabase (${new URL(origin).hostname}), mas a tabela ${schema}.lumina_users está com colunas antigas — clique em "Copiar SQL" e execute novamente no SQL Editor.`;
  } else if (tablesReady) {
    statusLabel = `Conectado ao banco ${new URL(origin).hostname} (tabela ${schema}.lumina_users pronta para usuários reais)`;
  } else if (tableRes.status === 404 || tableRes.status === 400) {
    statusLabel = `Conectado ao Supabase (${new URL(origin).hostname}), mas a tabela ${schema}.lumina_users ainda não existe — baixe e execute o SQL no SQL Editor do Supabase.`;
  } else if (tableRes.status === 401 || tableRes.status === 403) {
    statusLabel = `Supabase respondeu HTTP ${tableRes.status} — verifique SUPABASE_SERVICE_ROLE_KEY ou as políticas RLS de ${schema}.lumina_users.`;
  } else {
    statusLabel = `Supabase respondeu HTTP ${tableRes.status} em ${new URL(origin).hostname}`;
  }

  return {
    reachable: rootRes.status < 500,
    httpStatus: tableRes.status,
    tablesReady,
    hasKeys: keys.hasKeys,
    hasServiceRole: keys.hasServiceRole,
    origin,
    statusLabel,
  };
}

export async function registerOrSyncUserToSupabase(
  config: SupabaseRuntimeConfig,
  user: SupabaseUserSyncPayload
): Promise<SupabaseSyncResult> {
  const keys = getSupabaseKeys(config.anonKey);
  if (!keys.hasKeys) {
    return {
      synced: false,
      missingKeys: true,
      message:
        'Projeto Supabase configurado, mas SUPABASE_SERVICE_ROLE_KEY ou SUPABASE_ANON_KEY ainda não está definida nos Segredos do servidor.',
    };
  }

  let origin: string;
  try {
    origin = await resolveValidatedSupabaseOrigin(config.projectUrl);
  } catch (err) {
    return {
      synced: false,
      message: err instanceof Error ? err.message : 'URL do Supabase inválida.',
    };
  }

  const schema = sanitizeSchemaName(config.schemaName);
  const isUuid = (val?: string | null): val is string =>
    Boolean(val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim()));
  let resolvedAuthUid: string | null = isUuid(user.authUid) ? user.authUid.trim() : null;
  let authCreated = false;
  let authJwtForPostgrest = isJwtLike(keys.activeKey) ? keys.activeKey : '';

  const safeMetaAvatar = compactAssetForDb(user.avatarUrl, 220_000);
  const safeMetaCover = compactAssetForDb(user.coverUrl, 220_000);

  if (user.email && user.password) {
    try {
      if (keys.serviceRoleKey) {
        const authRes = await fetch(new URL('/auth/v1/admin/users', origin).toString(), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...buildSupabaseHeaders(keys.serviceRoleKey),
          },
          body: JSON.stringify({
            email: user.email,
            password: user.password,
            email_confirm: true,
            user_metadata: {
              lumina_id: user.id,
              username: user.username.toLowerCase(),
              display_name: user.displayName,
              bio: (user.bio || '').slice(0, 160),
              ...(safeMetaAvatar && safeMetaAvatar.length <= 2048 ? { avatar_url: safeMetaAvatar } : {}),
              ...(safeMetaCover && safeMetaCover.length <= 2048 ? { cover_url: safeMetaCover } : {}),
            },
          }),
          signal: AbortSignal.timeout(7000),
        });
        if (authRes.ok) {
          const authData = (await authRes.json()) as { id?: string; user?: { id?: string } };
          resolvedAuthUid = authData.id || authData.user?.id || resolvedAuthUid;
          authCreated = true;
        }
      } else if (keys.anonKey) {
        const signupRes = await fetch(new URL('/auth/v1/signup', origin).toString(), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: keys.anonKey,
          },
          body: JSON.stringify({
            email: user.email,
            password: user.password,
            data: {
              lumina_id: user.id,
              username: user.username.toLowerCase(),
              display_name: user.displayName,
              bio: (user.bio || '').slice(0, 160),
              ...(safeMetaAvatar && safeMetaAvatar.length <= 2048 ? { avatar_url: safeMetaAvatar } : {}),
              ...(safeMetaCover && safeMetaCover.length <= 2048 ? { cover_url: safeMetaCover } : {}),
            },
          }),
          signal: AbortSignal.timeout(7000),
        });
        if (signupRes.ok) {
          const signupData = (await signupRes.json()) as {
            access_token?: string;
            id?: string;
            user?: { id?: string };
          };
          resolvedAuthUid = signupData.user?.id || signupData.id || resolvedAuthUid;
          if (signupData.access_token) {
            authJwtForPostgrest = signupData.access_token;
          }
          authCreated = true;
        }
      }
    } catch {
      // Non-fatal: continue to lumina_users table upsert
    }
  }

  const rawCleanHandle = user.username
    .trim()
    .toLowerCase()
    .replace(/^@/, '')
    .replace(/[^a-z0-9._]/g, '')
    .slice(0, 32);
  const cleanHandle =
    rawCleanHandle.length >= 3
      ? rawCleanHandle
      : `user.${user.id.toLowerCase().replace(/[^a-z0-9._]/g, '').slice(0, 8) || 'lumina'}`.slice(0, 32);
  const nowIso = new Date().toISOString();
  const baseAnonRow: Record<string, unknown> = {
    id: user.id,
    auth_uid: isUuid(resolvedAuthUid) ? resolvedAuthUid.trim() : null,
    username: cleanHandle,
    display_name: (user.displayName || cleanHandle).slice(0, 80),
    email: user.email ? user.email.toLowerCase().slice(0, 140) : null,
    bio: (user.bio || '').slice(0, 220),
    avatar_url: safeMetaAvatar,
    cover_url: safeMetaCover,
    is_real_user: true,
    auth_source: user.source,
    updated_at: nowIso,
  };

  const cleanBirthDate =
    typeof user.birthDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(user.birthDate.trim())
      ? user.birthDate.trim()
      : undefined;

  const extendedAnonRow: Record<string, unknown> = {
    ...baseAnonRow,
    ...(typeof user.website === 'string' ? { website: user.website.slice(0, 200) } : {}),
    ...(cleanBirthDate ? { birth_date: cleanBirthDate } : {}),
    ...(Array.isArray(user.followers) ? { followers: user.followers.slice(0, 2000) } : {}),
    ...(Array.isArray(user.following) ? { following: user.following.slice(0, 2000) } : {}),
  };

  const canServiceMerge = Boolean(keys.serviceRoleKey);
  const effectiveKey = keys.serviceRoleKey || keys.activeKey;

  const tryPostRow = async (rowBody: Record<string, unknown>) => {
    const bodyToSend = canServiceMerge
      ? {
          ...rowBody,
          verified: Boolean(user.verified),
          boosted: Boolean(user.boosted),
          restricted: Boolean(user.restricted),
        }
      : rowBody;
    const restUrl = canServiceMerge
      ? new URL('/rest/v1/lumina_users?on_conflict=id', origin).toString()
      : new URL('/rest/v1/lumina_users', origin).toString();
    return fetch(restUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...buildSupabaseHeaders(effectiveKey, authJwtForPostgrest),
        'Content-Profile': schema,
        Prefer: canServiceMerge
          ? 'resolution=merge-duplicates,return=minimal'
          : 'resolution=ignore-duplicates,return=minimal',
      },
      body: JSON.stringify(bodyToSend),
      signal: AbortSignal.timeout(7000),
    });
  };

  const patchExistingAnonRow = async (filterQuery: string): Promise<boolean> => {
    const patchFull: Record<string, unknown> = {
      display_name: (user.displayName || cleanHandle).slice(0, 80),
      bio: (user.bio || '').slice(0, 220),
      avatar_url: safeMetaAvatar,
      cover_url: safeMetaCover,
      updated_at: nowIso,
    };
    if (typeof user.website === 'string') patchFull.website = user.website.slice(0, 200);
    if (cleanBirthDate) patchFull.birth_date = cleanBirthDate;
    if (Array.isArray(user.followers)) patchFull.followers = user.followers.slice(0, 2000);
    if (Array.isArray(user.following)) patchFull.following = user.following.slice(0, 2000);

    let pRes = await fetch(new URL(`/rest/v1/lumina_users?${filterQuery}`, origin).toString(), {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        ...buildSupabaseHeaders(effectiveKey, authJwtForPostgrest),
        'Content-Profile': schema,
        Prefer: 'return=minimal',
      },
      body: JSON.stringify(patchFull),
      signal: AbortSignal.timeout(6000),
    });
    if (pRes.status === 400) {
      const pCore = { ...patchFull };
      delete pCore.website;
      delete pCore.birth_date;
      delete pCore.followers;
      delete pCore.following;
      pRes = await fetch(new URL(`/rest/v1/lumina_users?${filterQuery}`, origin).toString(), {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...buildSupabaseHeaders(effectiveKey, authJwtForPostgrest),
          'Content-Profile': schema,
          Prefer: 'return=minimal',
        },
        body: JSON.stringify(pCore),
        signal: AbortSignal.timeout(6000),
      });
    }
    return pRes.ok;
  };

  try {
    if (!canServiceMerge) {
      const existingCheck = await fetch(
        new URL(
          `/rest/v1/lumina_users?select=id,username&or=(id.eq.${encodeURIComponent(user.id)},username.ilike.${encodeURIComponent(cleanHandle)})&limit=1`,
          origin
        ).toString(),
        {
          method: 'GET',
          headers: {
            ...buildSupabaseHeaders(effectiveKey),
            'Accept-Profile': schema,
          },
          signal: AbortSignal.timeout(5000),
        }
      ).catch(() => null);
      if (existingCheck?.ok) {
        const existingRows = (await existingCheck.json().catch(() => [])) as Array<{ id?: string }>;
        if (Array.isArray(existingRows) && existingRows.length > 0 && existingRows[0]?.id) {
          const patched = await patchExistingAnonRow(`id=eq.${encodeURIComponent(existingRows[0].id)}`);
          if (patched) {
            return {
              synced: true,
              authCreated,
              httpStatus: 200,
              message: `Usuário @${cleanHandle} sincronizado no Supabase (${schema}.lumina_users).`,
            };
          }
        }
      }
    }

    let restRes = await tryPostRow(extendedAnonRow);
    if (restRes.status === 400) {
      restRes = await tryPostRow(baseAnonRow);
    }

    if (restRes.ok) {
      return {
        synced: true,
        authCreated,
        httpStatus: restRes.status,
        message: `Usuário @${cleanHandle} gravado no Supabase (${schema}.lumina_users).`,
      };
    }

    const errText = await restRes.text().catch(() => '');

    try {
      const checkRes = await fetch(
        new URL(
          `/rest/v1/lumina_users?select=id,username&username=ilike.${encodeURIComponent(cleanHandle)}&limit=1`,
          origin
        ).toString(),
        {
          method: 'GET',
          headers: {
            ...buildSupabaseHeaders(effectiveKey),
            'Accept-Profile': schema,
          },
          signal: AbortSignal.timeout(5000),
        }
      );
      if (checkRes.ok) {
        const rows = (await checkRes.json()) as Array<{ id?: string; username?: string }>;
        if (Array.isArray(rows) && rows.length > 0 && rows[0].id) {
          await patchExistingAnonRow(`id=eq.${encodeURIComponent(rows[0].id)}`).catch(() => false);
          return {
            synced: true,
            authCreated,
            httpStatus: checkRes.status,
            message: `Usuário @${cleanHandle} sincronizado no Supabase (${schema}.lumina_users).`,
          };
        }
      }
    } catch {
      // Fall through to error return
    }

    const tableMissing =
      restRes.status === 404 ||
      /relation .*lumina_users.* does not exist|PGRST205|Could not find the table/i.test(errText);

    return {
      synced: false,
      authCreated,
      tableMissing,
      httpStatus: restRes.status,
      message: tableMissing
        ? `Execute o script SQL no SQL Editor do Supabase para criar a tabela ${schema}.lumina_users.`
        : `Supabase retornou HTTP ${restRes.status} ao gravar usuário${errText ? `: ${errText.slice(0, 140)}` : '.'}`,
    };
  } catch (err) {
    return {
      synced: false,
      authCreated,
      message: err instanceof Error ? err.message : 'Falha de rede ao sincronizar com Supabase.',
    };
  }
}

export async function updateUserInSupabase(
  config: SupabaseRuntimeConfig,
  userId: string,
  patch: Partial<{
    displayName: string;
    username: string;
    matchUsername: string;
    matchUid: string;
    bio: string;
    website: string;
    birthDate: string;
    avatarUrl: string;
    coverUrl: string;
    verified: boolean;
    boosted: boolean;
    restricted: boolean;
    followers: string[];
    following: string[];
  }>
): Promise<boolean> {
  const keys = getSupabaseKeys(config.anonKey);
  if (!keys.hasKeys || !userId) return false;
  try {
    const origin = await resolveValidatedSupabaseOrigin(config.projectUrl);
    const schema = sanitizeSchemaName(config.schemaName);
    const fullBody: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (typeof patch.displayName === 'string') fullBody.display_name = patch.displayName.slice(0, 80);
    if (typeof patch.username === 'string' && patch.username.trim().length >= 3) {
      fullBody.username = patch.username.trim().toLowerCase().slice(0, 32);
    }
    if (typeof patch.bio === 'string') fullBody.bio = patch.bio.slice(0, 220);
    if (typeof patch.website === 'string') fullBody.website = patch.website.slice(0, 200);
    if (typeof patch.birthDate === 'string') {
      const cleanBd = patch.birthDate.trim();
      fullBody.birth_date = /^\d{4}-\d{2}-\d{2}$/.test(cleanBd) ? cleanBd : null;
    }
    if (typeof patch.avatarUrl === 'string') {
      const safe = compactAssetForDb(patch.avatarUrl, 220_000);
      if (safe) fullBody.avatar_url = safe;
    }
    if (typeof patch.coverUrl === 'string') {
      const safe = compactAssetForDb(patch.coverUrl, 220_000);
      if (safe) fullBody.cover_url = safe;
    }
    // Only send admin/moderation flags if server holds service_role key
    if (keys.hasServiceRole) {
      if (typeof patch.verified === 'boolean') fullBody.verified = patch.verified;
      if (typeof patch.boosted === 'boolean') fullBody.boosted = patch.boosted;
      if (typeof patch.restricted === 'boolean') fullBody.restricted = patch.restricted;
    }
    if (Array.isArray(patch.followers)) fullBody.followers = patch.followers.slice(0, 2000);
    if (Array.isArray(patch.following)) fullBody.following = patch.following.slice(0, 2000);

    let targetFilter = `id=eq.${encodeURIComponent(userId)}`;
    const cleanMatchHandle =
      typeof patch.matchUsername === 'string'
        ? patch.matchUsername.trim().toLowerCase().replace(/^@/, '')
        : '';
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const candidateAuthUid =
      typeof patch.matchUid === 'string' && uuidRegex.test(patch.matchUid.trim())
        ? patch.matchUid.trim()
        : uuidRegex.test(userId.trim())
        ? userId.trim()
        : '';
    const orParts = [
      `id.eq.${encodeURIComponent(userId)}`,
      ...(candidateAuthUid ? [`auth_uid.eq.${encodeURIComponent(candidateAuthUid)}`] : []),
      ...(cleanMatchHandle ? [`username.ilike.${encodeURIComponent(cleanMatchHandle)}`] : []),
    ];
    if (orParts.length > 1) {
      const lookupRes = await fetch(
        new URL(
          `/rest/v1/lumina_users?select=id&or=(${orParts.join(',')})&limit=1`,
          origin
        ).toString(),
        {
          method: 'GET',
          headers: {
            ...buildSupabaseHeaders(keys.activeKey),
            'Accept-Profile': schema,
          },
          signal: AbortSignal.timeout(4500),
        }
      ).catch(() => null);
      if (lookupRes?.ok) {
        const rows = (await lookupRes.json().catch(() => [])) as Array<{ id?: string }>;
        if (Array.isArray(rows) && rows.length > 0 && rows[0]?.id) {
          targetFilter = `id=eq.${encodeURIComponent(String(rows[0].id))}`;
        }
      }
    }

    const res = await fetch(
      new URL(`/rest/v1/lumina_users?${targetFilter}`, origin).toString(),
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...buildSupabaseHeaders(keys.activeKey),
          'Content-Profile': schema,
          Prefer: 'return=minimal',
        },
        body: JSON.stringify(fullBody),
        signal: AbortSignal.timeout(6000),
      }
    );
    if (res.ok) return true;
    if (res.status === 400) {
      const coreBody = { ...fullBody };
      delete coreBody.website;
      delete coreBody.birth_date;
      delete coreBody.followers;
      delete coreBody.following;
      const retry = await fetch(
        new URL(`/rest/v1/lumina_users?${targetFilter}`, origin).toString(),
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            ...buildSupabaseHeaders(keys.activeKey),
            'Content-Profile': schema,
            Prefer: 'return=minimal',
          },
          body: JSON.stringify(coreBody),
          signal: AbortSignal.timeout(6000),
        }
      );
      return retry.ok;
    }
    return false;
  } catch {
    return false;
  }
}

export async function resolveSupabaseEmailByUsername(
  config: SupabaseRuntimeConfig,
  rawUsername: string
): Promise<string | null> {
  const cleanHandle = rawUsername.trim().toLowerCase().replace(/^@/, '');
  if (!cleanHandle) return null;
  const keys = getSupabaseKeys(config.anonKey);
  if (!keys.serviceRoleKey) return null;
  try {
    const origin = await resolveValidatedSupabaseOrigin(config.projectUrl);
    const schema = sanitizeSchemaName(config.schemaName);
    const res = await fetch(
      new URL(
        `/rest/v1/lumina_users?select=email&username=ilike.${encodeURIComponent(cleanHandle)}&limit=1`,
        origin
      ).toString(),
      {
        method: 'GET',
        headers: {
          ...buildSupabaseHeaders(keys.serviceRoleKey),
          'Accept-Profile': schema,
        },
        signal: AbortSignal.timeout(5000),
      }
    );
    if (!res.ok) return null;
    const rows = (await res.json()) as Array<{ email?: string }>;
    const email = rows?.[0]?.email;
    return typeof email === 'string' && email.includes('@') ? email.trim().toLowerCase() : null;
  } catch {
    return null;
  }
}

export async function verifySupabasePasswordLogin(
  rawProjectUrl: string,
  email: string,
  password: string,
  fallbackPublicAnonKey?: string,
  rawSchemaName = 'public'
): Promise<{
  ok: boolean;
  authUid?: string;
  userId?: string;
  username?: string;
  displayName?: string;
  user?: Record<string, unknown>;
  emailNotConfirmed?: boolean;
  error?: string;
}> {
  const keys = getSupabaseKeys(fallbackPublicAnonKey);
  const apiKey = keys.anonKey || keys.serviceRoleKey;
  if (!apiKey || !email.includes('@')) return { ok: false };

  let origin: string;
  try {
    origin = await resolveValidatedSupabaseOrigin(rawProjectUrl);
  } catch {
    return { ok: false };
  }

  const schema = sanitizeSchemaName(rawSchemaName);

  try {
    const res = await fetch(new URL('/auth/v1/token?grant_type=password', origin).toString(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: apiKey,
      },
      body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) {
      const errBody = (await res.json().catch(() => ({}))) as {
        error_description?: string;
        msg?: string;
        message?: string;
        error?: string;
      };
      const rawMsg =
        errBody.error_description || errBody.msg || errBody.message || errBody.error || '';
      if (/email not confirmed/i.test(rawMsg)) {
        return {
          ok: false,
          emailNotConfirmed: true,
          error:
            'Seu e-mail ainda não foi confirmado no Supabase. Confirme pelo link recebido ou desative "Confirm email" em Authentication → Providers → Email no Supabase.',
        };
      }
      return { ok: false, error: rawMsg || undefined };
    }
    const data = (await res.json()) as {
      access_token?: string;
      user?: {
        id?: string;
        user_metadata?: { lumina_id?: string; username?: string; display_name?: string };
      };
    };
    const authUid = data.user?.id;
    const meta = data.user?.user_metadata;
    let mappedUser: Record<string, unknown> | undefined;

    const filters: string[] = [];
    if (authUid) filters.push(`auth_uid=eq.${encodeURIComponent(authUid)}`);
    if (meta?.lumina_id) filters.push(`id=eq.${encodeURIComponent(meta.lumina_id)}`);
    if (meta?.username) filters.push(`username=ilike.${encodeURIComponent(meta.username.trim().toLowerCase())}`);

    for (const filter of filters) {
      if (mappedUser) break;
      for (const cols of [SELECT_USERS_EXTENDED, SELECT_USERS_CORE]) {
        const rowRes = await fetch(
          new URL(`/rest/v1/lumina_users?select=${cols}&${filter}&limit=1`, origin).toString(),
          {
            method: 'GET',
            headers: {
              ...buildSupabaseHeaders(keys.serviceRoleKey || apiKey, data.access_token),
              'Accept-Profile': schema,
            },
            signal: AbortSignal.timeout(5000),
          }
        ).catch(() => null);
        if (rowRes?.ok) {
          const rows = (await rowRes.json()) as Array<Record<string, unknown>>;
          if (Array.isArray(rows) && rows.length > 0) {
            mappedUser = mapSupabaseUserRow(rows[0]);
            break;
          }
        } else if (rowRes && rowRes.status !== 400) {
          break;
        }
      }
    }

    return {
      ok: true,
      authUid,
      userId: mappedUser ? String(mappedUser.id) : meta?.lumina_id || authUid,
      username: mappedUser ? String(mappedUser.username) : meta?.username,
      displayName: mappedUser ? String(mappedUser.displayName) : meta?.display_name,
      user: mappedUser,
    };
  } catch {
    return { ok: false };
  }
}

export async function upsertPostToSupabase(
  config: SupabaseRuntimeConfig,
  post: SupabasePostSyncPayload
): Promise<SupabaseSyncResult> {
  const keys = getSupabaseKeys(config.anonKey);
  if (!keys.hasKeys) {
    return {
      synced: false,
      missingKeys: true,
      message: 'Chaves Supabase não configuradas no servidor.',
    };
  }

  let origin: string;
  try {
    origin = await resolveValidatedSupabaseOrigin(config.projectUrl);
  } catch (err) {
    return {
      synced: false,
      message: err instanceof Error ? err.message : 'URL do Supabase inválida.',
    };
  }

  const schema = sanitizeSchemaName(config.schemaName);
  const cleanUrls = post.mediaUrls
    .map((u) => compactAssetForDb(u, 260_000))
    .filter((u): u is string => Boolean(u))
    .slice(0, 10);

  const cleanAssets = (post.mediaAssets || [])
    .map((m) => {
      const url = compactAssetForDb(m.url, 260_000);
      if (!url) return null;
      return {
        id: m.id,
        url,
        alt: (m.alt || '').slice(0, 120),
        filterCss: m.filterCss,
        mediaType: m.mediaType || 'image',
        durationSec: m.durationSec,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .slice(0, 10);

  const isTextPost = post.postType === 'text';
  const resolvedUrls =
    isTextPost && cleanUrls.length === 0
      ? [`lumina:text:${post.textStyle || 'clean'}`]
      : cleanUrls.length > 0
      ? cleanUrls
      : cleanAssets.map((a) => a.url);

  const coreRow = {
    id: post.id,
    author_id: post.authorId,
    caption: (post.caption || '').slice(0, 1200),
    location: post.location ? post.location.slice(0, 120) : null,
    category: post.category || 'Fotografia',
    aspect_ratio: post.aspectRatio || (isTextPost ? '1:1' : '4:5'),
    is_reel: isTextPost ? false : Boolean(post.isReel),
    media_urls: resolvedUrls,
    created_at: new Date(post.createdAt || Date.now()).toISOString(),
  };

  const fullRow = {
    ...coreRow,
    author_uid: post.authorUid || null,
    media_assets: isTextPost ? [] : cleanAssets,
    audio_track: post.audioTrack ? post.audioTrack.slice(0, 120) : null,
    likes: Array.isArray(post.likes) ? post.likes.slice(0, 2000) : [],
    saved_by: Array.isArray(post.savedBy) ? post.savedBy.slice(0, 2000) : [],
    comments: Array.isArray(post.comments) ? post.comments.slice(0, 200) : [],
    views: Array.isArray(post.views) ? post.views.slice(0, 5000) : [],
  };

  try {
    let restRes = await fetch(
      new URL('/rest/v1/lumina_posts?on_conflict=id', origin).toString(),
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...buildSupabaseHeaders(keys.activeKey),
          'Content-Profile': schema,
          Prefer: 'resolution=merge-duplicates,return=minimal',
        },
        body: JSON.stringify(fullRow),
        signal: AbortSignal.timeout(7000),
      }
    );

    if (restRes.status === 400) {
      restRes = await fetch(
        new URL('/rest/v1/lumina_posts?on_conflict=id', origin).toString(),
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...buildSupabaseHeaders(keys.activeKey),
            'Content-Profile': schema,
            Prefer: 'resolution=merge-duplicates,return=minimal',
          },
          body: JSON.stringify(coreRow),
          signal: AbortSignal.timeout(6000),
        }
      );
    }

    if (restRes.ok) {
      return {
        synced: true,
        httpStatus: restRes.status,
        message: 'Publicação sincronizada no Supabase.',
      };
    }
    return {
      synced: false,
      httpStatus: restRes.status,
      message: `HTTP ${restRes.status} ao sincronizar post no Supabase.`,
    };
  } catch (err) {
    return {
      synced: false,
      message: err instanceof Error ? err.message : 'Erro ao sincronizar post no Supabase.',
    };
  }
}

export async function deletePostFromSupabase(
  config: SupabaseRuntimeConfig,
  postId: string
): Promise<boolean> {
  const keys = getSupabaseKeys(config.anonKey);
  if (!keys.hasKeys || !postId) return false;
  try {
    const origin = await resolveValidatedSupabaseOrigin(config.projectUrl);
    const schema = sanitizeSchemaName(config.schemaName);
    const res = await fetch(
      new URL(`/rest/v1/lumina_posts?id=eq.${encodeURIComponent(postId)}`, origin).toString(),
      {
        method: 'DELETE',
        headers: {
          ...buildSupabaseHeaders(keys.activeKey),
          'Content-Profile': schema,
        },
        signal: AbortSignal.timeout(5000),
      }
    );
    return res.ok;
  } catch {
    return false;
  }
}

export async function deleteUserFromSupabase(
  config: SupabaseRuntimeConfig,
  target: { userId: string; uid?: string; username?: string }
): Promise<boolean> {
  const keys = getSupabaseKeys(config.anonKey);
  if (!keys.hasKeys || !target.userId) return false;
  try {
    const origin = await resolveValidatedSupabaseOrigin(config.projectUrl);
    const schema = sanitizeSchemaName(config.schemaName);
    const ids = Array.from(new Set([target.userId, target.uid || ''].filter(Boolean)));
    const headers = {
      ...buildSupabaseHeaders(keys.activeKey),
      'Content-Profile': schema,
    };

    for (const idVal of ids) {
      await fetch(
        new URL(`/rest/v1/lumina_posts?author_id=eq.${encodeURIComponent(idVal)}`, origin).toString(),
        { method: 'DELETE', headers, signal: AbortSignal.timeout(5000) }
      ).catch(() => {});
      await fetch(
        new URL(`/rest/v1/lumina_stories?author_id=eq.${encodeURIComponent(idVal)}`, origin).toString(),
        { method: 'DELETE', headers, signal: AbortSignal.timeout(5000) }
      ).catch(() => {});
    }

    const clauses = [
      `id=eq.${encodeURIComponent(target.userId)}`,
      ...(target.uid ? [`auth_uid=eq.${encodeURIComponent(target.uid)}`] : []),
      ...(target.username ? [`username=ilike.${encodeURIComponent(target.username.replace(/^@/, ''))}`] : []),
    ];
    let anyDeleted = false;
    for (const clause of clauses) {
      const res = await fetch(
        new URL(`/rest/v1/lumina_users?${clause}`, origin).toString(),
        { method: 'DELETE', headers, signal: AbortSignal.timeout(5000) }
      ).catch(() => null);
      if (res?.ok) anyDeleted = true;
    }
    return anyDeleted;
  } catch {
    return false;
  }
}

function mapSupabaseUserRow(r: Record<string, unknown>): Record<string, unknown> {
  const username = String(r.username || '');
  const updatedMs =
    typeof r.last_active_at === 'string'
      ? Date.parse(r.last_active_at)
      : typeof r.updated_at === 'string'
      ? Date.parse(r.updated_at)
      : undefined;
  return {
    id: String(r.id || ''),
    uid: typeof r.auth_uid === 'string' && r.auth_uid ? r.auth_uid : undefined,
    username,
    displayName: String(r.display_name || username || ''),
    bio: String(r.bio || 'Novo usuário real na Lumina.'),
    website: typeof r.website === 'string' && r.website.trim() ? r.website.trim() : undefined,
    birthDate:
      typeof r.birth_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.birth_date.trim())
        ? r.birth_date.trim()
        : undefined,
    avatarUrl:
      typeof r.avatar_url === 'string' && r.avatar_url.trim()
        ? r.avatar_url.trim()
        : '/og-preview.jpg',
    coverUrl:
      typeof r.cover_url === 'string' && r.cover_url.trim()
        ? r.cover_url.trim()
        : undefined,
    verified: Boolean(r.verified),
    boosted: Boolean(r.boosted),
    restricted: Boolean(r.restricted),
    ...(typeof r.is_online === 'boolean' ? { isOnline: r.is_online } : {}),
    ...(typeof updatedMs === 'number' && Number.isFinite(updatedMs) ? { lastActiveAtMs: updatedMs } : {}),
    isDemoSeed: false,
    followers: parseStringArray(r.followers),
    following: parseStringArray(r.following),
  };
}

function mapSupabasePostRow(r: Record<string, unknown>): Record<string, unknown> | null {
  const id = String(r.id || '').trim();
  const authorId = String(r.author_id || '').trim();
  if (!id || !authorId) return null;

  const rawAssets = Array.isArray(r.media_assets) ? (r.media_assets as Array<Record<string, unknown>>) : [];
  const rawUrls = Array.isArray(r.media_urls) ? (r.media_urls as unknown[]) : [];
  const caption = String(r.caption || '');

  const textMarker = rawUrls.find(
    (u): u is string => typeof u === 'string' && u.startsWith('lumina:text:')
  );
  const isTextPost = Boolean(textMarker) || r.post_type === 'text';
  const textStyle = textMarker
    ? textMarker.slice('lumina:text:'.length).trim() || 'clean'
    : typeof r.text_style === 'string'
    ? r.text_style
    : undefined;

  const media = isTextPost
    ? []
    : rawAssets.length > 0
      ? rawAssets
          .filter((m) => m && typeof m.url === 'string' && m.url.trim().length > 0 && !String(m.url).startsWith('lumina:text:'))
          .map((m, idx) => ({
            id: typeof m.id === 'string' && m.id ? m.id : `m_${id}_${idx}`,
            url: String(m.url).trim(),
            alt: typeof m.alt === 'string' && m.alt ? m.alt : caption.slice(0, 80) || 'Publicação na Lumina',
            filterCss: typeof m.filterCss === 'string' ? m.filterCss : undefined,
            mediaType: m.mediaType === 'video' ? 'video' : 'image',
            durationSec: typeof m.durationSec === 'number' ? m.durationSec : undefined,
          }))
      : rawUrls
          .filter((u): u is string => typeof u === 'string' && u.trim().length > 0 && !u.startsWith('lumina:text:'))
          .map((u, idx) => ({
            id: `m_${id}_${idx}`,
            url: u.trim(),
            alt: caption.slice(0, 80) || 'Publicação na Lumina',
            mediaType:
              /\.(mp4|webm|mov|m4v|ogv)(\?|$)/i.test(u) || /^data:video\//i.test(u)
                ? 'video'
                : 'image',
          }));

  if (media.length === 0 && !isTextPost) return null;

  const createdAt =
    typeof r.created_at === 'string'
      ? Date.parse(r.created_at) || Date.now()
      : typeof r.created_at === 'number'
      ? r.created_at
      : Date.now();

  return {
    id,
    authorId,
    authorUid: typeof r.author_uid === 'string' && r.author_uid ? r.author_uid : undefined,
    media,
    postType: isTextPost ? 'text' : 'media',
    ...(isTextPost && textStyle ? { textStyle } : {}),
    caption,
    location: typeof r.location === 'string' && r.location.trim() ? r.location.trim() : undefined,
    category: typeof r.category === 'string' && r.category ? r.category : 'Fotografia',
    aspectRatio: typeof r.aspect_ratio === 'string' && r.aspect_ratio ? r.aspect_ratio : '4:5',
    isReel: isTextPost ? false : Boolean(r.is_reel),
    audioTrack: typeof r.audio_track === 'string' && r.audio_track ? r.audio_track : undefined,
    likes: parseStringArray(r.likes),
    savedBy: parseStringArray(r.saved_by),
    comments: Array.isArray(r.comments) ? r.comments : [],
    views: parseStringArray(r.views),
    createdAt,
  };
}

export async function fetchPublicRealUsersFromSupabase(
  config: SupabaseRuntimeConfig
): Promise<Array<Record<string, unknown>>> {
  const keys = getSupabaseKeys(config.anonKey);
  if (!keys.hasKeys) return [];

  try {
    const origin = await resolveValidatedSupabaseOrigin(config.projectUrl);
    const schema = sanitizeSchemaName(config.schemaName);
    const queries = [
      `/rest/v1/lumina_users?select=${SELECT_USERS_FULL}&or=(is_real_user.eq.true,is_real_user.is.null)&or=(restricted.eq.false,restricted.is.null)&order=created_at.desc&limit=250`,
      `/rest/v1/lumina_users?select=${SELECT_USERS_EXTENDED}&or=(is_real_user.eq.true,is_real_user.is.null)&or=(restricted.eq.false,restricted.is.null)&order=created_at.desc&limit=250`,
      `/rest/v1/lumina_users?select=${SELECT_USERS_CORE}&or=(is_real_user.eq.true,is_real_user.is.null)&or=(restricted.eq.false,restricted.is.null)&order=created_at.desc&limit=250`,
      `/rest/v1/lumina_users?select=${SELECT_USERS_CORE}&order=created_at.desc&limit=250`,
    ];
    for (const qPath of queries) {
      const res = await fetch(new URL(qPath, origin).toString(), {
        method: 'GET',
        headers: {
          ...buildSupabaseHeaders(keys.activeKey),
          'Accept-Profile': schema,
        },
        signal: AbortSignal.timeout(5000),
      });
      if (res.ok) {
        const rows = (await res.json()) as Array<Record<string, unknown>>;
        if (!Array.isArray(rows)) return [];
        return rows
          .map(mapSupabaseUserRow)
          .filter((u) => Boolean(u.id && u.username && u.restricted !== true));
      }
      if (res.status !== 400) break;
    }
    return [];
  } catch {
    return [];
  }
}

export async function fetchPublicUserByUsernameFromSupabase(
  config: SupabaseRuntimeConfig,
  rawUsername: string
): Promise<Record<string, unknown> | null> {
  const cleanHandle = rawUsername.trim().toLowerCase().replace(/^@/, '');
  const rawTrimmed = rawUsername.trim().replace(/^@/, '');
  if (!cleanHandle) return null;
  const keys = getSupabaseKeys(config.anonKey);
  if (!keys.hasKeys) return null;

  try {
    const origin = await resolveValidatedSupabaseOrigin(config.projectUrl);
    const schema = sanitizeSchemaName(config.schemaName);
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawTrimmed);
    const filterClauses = [
      `username=ilike.${encodeURIComponent(cleanHandle)}`,
      `id=eq.${encodeURIComponent(rawTrimmed)}`,
      ...(isUuid ? [`auth_uid=eq.${encodeURIComponent(rawTrimmed)}`] : []),
    ];

    for (const filter of filterClauses) {
      for (const cols of [SELECT_USERS_FULL, SELECT_USERS_EXTENDED, SELECT_USERS_CORE]) {
        const res = await fetch(
          new URL(`/rest/v1/lumina_users?select=${cols}&${filter}&limit=1`, origin).toString(),
          {
            method: 'GET',
            headers: {
              ...buildSupabaseHeaders(keys.activeKey),
              'Accept-Profile': schema,
            },
            signal: AbortSignal.timeout(5000),
          }
        );
        if (res.ok) {
          const rows = (await res.json()) as Array<Record<string, unknown>>;
          if (Array.isArray(rows) && rows.length > 0) {
            const mapped = mapSupabaseUserRow(rows[0]);
            if (mapped.id && mapped.username) return mapped;
          }
          break;
        }
        if (res.status !== 400) break;
      }
    }
    return null;
  } catch {
    return null;
  }
}

export async function fetchPublicPostsFromSupabase(
  config: SupabaseRuntimeConfig,
  authorIdFilter?: string | string[]
): Promise<Array<Record<string, unknown>>> {
  const keys = getSupabaseKeys(config.anonKey);
  if (!keys.hasKeys) return [];
  try {
    const origin = await resolveValidatedSupabaseOrigin(config.projectUrl);
    const schema = sanitizeSchemaName(config.schemaName);
    const ids = (
      Array.isArray(authorIdFilter)
        ? authorIdFilter
        : authorIdFilter
        ? [authorIdFilter]
        : []
    )
      .map((s) => s.trim())
      .filter(Boolean);
    const cleanIds = Array.from(new Set(ids));
    const quotedList = cleanIds.map((id) => `"${id.replace(/"/g, '')}"`).join(',');
    const extendedAuthorClause =
      cleanIds.length === 1
        ? `&or=(author_id.eq.${encodeURIComponent(cleanIds[0])},author_uid.eq.${encodeURIComponent(cleanIds[0])})`
        : cleanIds.length > 1
        ? `&or=(author_id.in.(${encodeURIComponent(quotedList)}),author_uid.in.(${encodeURIComponent(quotedList)}))`
        : '';
    const coreAuthorClause =
      cleanIds.length === 1
        ? `&author_id=eq.${encodeURIComponent(cleanIds[0])}`
        : cleanIds.length > 1
        ? `&author_id=in.(${encodeURIComponent(quotedList)})`
        : '';
    const queryPlans = [
      `${SELECT_POSTS_EXTENDED}${extendedAuthorClause}`,
      `${SELECT_POSTS_EXTENDED.replace(',views', '')}${extendedAuthorClause}`,
      `${SELECT_POSTS_EXTENDED.replace(',views', '')}${coreAuthorClause}`,
      `${SELECT_POSTS_CORE}${coreAuthorClause}`,
    ];
    for (const plan of queryPlans) {
      const res = await fetch(
        new URL(
          `/rest/v1/lumina_posts?select=${plan}&order=created_at.desc&limit=150`,
          origin
        ).toString(),
        {
          method: 'GET',
          headers: {
            ...buildSupabaseHeaders(keys.activeKey),
            'Accept-Profile': schema,
          },
          signal: AbortSignal.timeout(5000),
        }
      );
      if (res.ok) {
        const rows = (await res.json()) as Array<Record<string, unknown>>;
        if (!Array.isArray(rows)) return [];
        return rows
          .map(mapSupabasePostRow)
          .filter((p): p is Record<string, unknown> => p !== null);
      }
      if (res.status !== 400) break;
    }
    return [];
  } catch {
    return [];
  }
}

export async function upsertStoryToSupabase(
  config: SupabaseRuntimeConfig,
  story: SupabaseStorySyncPayload
): Promise<boolean> {
  const keys = getSupabaseKeys(config.anonKey);
  if (!keys.hasKeys || !story.id || !story.authorId) return false;
  const isTextStory = story.storyType === 'text';
  const rawMediaUrl = isTextStory
    ? `lumina:story-template:${story.templateId || 'ocean'}`
    : story.mediaUrl;
  const safeMedia = rawMediaUrl.startsWith('lumina:story-template:')
    ? rawMediaUrl
    : compactAssetForDb(rawMediaUrl, 260_000);
  if (!safeMedia) return false;
  try {
    const origin = await resolveValidatedSupabaseOrigin(config.projectUrl);
    const schema = sanitizeSchemaName(config.schemaName);
    const createdAt = story.createdAt || Date.now();
    const fullBody = {
      id: story.id,
      author_id: story.authorId,
      author_uid: story.authorUid || null,
      media_url: safeMedia,
      caption: story.caption ? story.caption.slice(0, 300) : null,
      location: story.location ? story.location.slice(0, 120) : null,
      viewed_by: Array.isArray(story.viewedBy) ? story.viewedBy.slice(0, 2000) : [],
      reactions: Array.isArray(story.reactions) ? story.reactions.slice(0, 500) : [],
      created_at: new Date(createdAt).toISOString(),
      expires_at: new Date(createdAt + 24 * 60 * 60 * 1000).toISOString(),
    };
    const extendedBody = {
      ...fullBody,
      media_type: isTextStory ? null : story.mediaType === 'video' ? 'video' : 'image',
      duration_sec:
        !isTextStory && typeof story.durationSec === 'number'
          ? Math.round(story.durationSec)
          : null,
      story_type: isTextStory ? 'text' : 'media',
      template_id: story.templateId ? story.templateId.slice(0, 40) : null,
      template_bg: story.templateBg ? story.templateBg.slice(0, 220) : null,
      template_text_color: story.templateTextColor ? story.templateTextColor.slice(0, 40) : null,
      music_url: story.musicUrl ? compactAssetForDb(story.musicUrl, 260_000) : null,
      music_title: story.musicTitle ? story.musicTitle.slice(0, 140) : null,
    };
    const coreBody = {
      id: fullBody.id,
      author_id: fullBody.author_id,
      media_url: fullBody.media_url,
      caption: fullBody.caption,
      viewed_by: fullBody.viewed_by,
      reactions: fullBody.reactions,
      created_at: fullBody.created_at,
    };

    for (const candidateBody of [extendedBody, fullBody, coreBody]) {
      const res = await fetch(
        new URL('/rest/v1/lumina_stories?on_conflict=id', origin).toString(),
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...buildSupabaseHeaders(keys.activeKey),
            'Content-Profile': schema,
            Prefer: 'resolution=merge-duplicates,return=minimal',
          },
          body: JSON.stringify(candidateBody),
          signal: AbortSignal.timeout(6000),
        }
      );
      if (res.ok) return true;
      if (res.status !== 400) return false;
    }
    return false;
  } catch {
    return false;
  }
}

export async function fetchPublicStoriesFromSupabase(
  config: SupabaseRuntimeConfig,
  authorIdFilter?: string | string[]
): Promise<Array<Record<string, unknown>>> {
  const keys = getSupabaseKeys(config.anonKey);
  if (!keys.hasKeys) return [];
  try {
    const origin = await resolveValidatedSupabaseOrigin(config.projectUrl);
    const schema = sanitizeSchemaName(config.schemaName);
    const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const ids = (
      Array.isArray(authorIdFilter)
        ? authorIdFilter
        : authorIdFilter
        ? [authorIdFilter]
        : []
    )
      .map((s) => s.trim())
      .filter(Boolean);
    const cleanIds = Array.from(new Set(ids));
    const quotedList = cleanIds.map((id) => `"${id.replace(/"/g, '')}"`).join(',');
    const extendedAuthorClause =
      cleanIds.length === 1
        ? `&or=(author_id.eq.${encodeURIComponent(cleanIds[0])},author_uid.eq.${encodeURIComponent(cleanIds[0])})`
        : cleanIds.length > 1
        ? `&or=(author_id.in.(${encodeURIComponent(quotedList)}),author_uid.in.(${encodeURIComponent(quotedList)}))`
        : '';
    const coreAuthorClause =
      cleanIds.length === 1
        ? `&author_id=eq.${encodeURIComponent(cleanIds[0])}`
        : cleanIds.length > 1
        ? `&author_id=in.(${encodeURIComponent(quotedList)})`
        : '';

    let rows: Array<Record<string, unknown>> = [];
    const plans = [
      `${SELECT_STORIES_EXTENDED}${extendedAuthorClause}`,
      `${SELECT_STORIES_EXTENDED.replace(',media_type,duration_sec', '')}${extendedAuthorClause}`,
      `${SELECT_STORIES}${extendedAuthorClause}`,
      `${SELECT_STORIES}${coreAuthorClause}`,
    ];
    for (const plan of plans) {
      const res = await fetch(
        new URL(
          `/rest/v1/lumina_stories?select=${plan}&created_at=gte.${encodeURIComponent(sinceIso)}&order=created_at.desc&limit=100`,
          origin
        ).toString(),
        {
          method: 'GET',
          headers: {
            ...buildSupabaseHeaders(keys.activeKey),
            'Accept-Profile': schema,
          },
          signal: AbortSignal.timeout(5000),
        }
      );
      if (res.ok) {
        const parsed = (await res.json()) as Array<Record<string, unknown>>;
        if (Array.isArray(parsed)) rows = parsed;
        break;
      }
      if (res.status !== 400) return [];
    }
    if (!Array.isArray(rows)) return [];
    return rows
      .map((r) => {
        const id = String(r.id || '').trim();
        const authorId = String(r.author_id || '').trim();
        const mediaUrl = typeof r.media_url === 'string' ? r.media_url.trim() : '';
        if (!id || !authorId || !mediaUrl) return null;
        const createdAt =
          typeof r.created_at === 'string'
            ? Date.parse(r.created_at) || Date.now()
            : typeof r.created_at === 'number'
            ? r.created_at
            : Date.now();
        if (Date.now() - createdAt > 24 * 60 * 60 * 1000) return null;
        const isTemplate =
          r.story_type === 'text' || mediaUrl.startsWith('lumina:story-template:');
        const templateId =
          typeof r.template_id === 'string' && r.template_id
            ? r.template_id
            : mediaUrl.startsWith('lumina:story-template:')
            ? mediaUrl.slice('lumina:story-template:'.length).trim()
            : undefined;
        const isVideo =
          r.media_type === 'video' ||
          /\.(mp4|webm|mov|m4v|ogv)(\?|$)/i.test(mediaUrl) ||
          /^data:video\//i.test(mediaUrl);
        return {
          id,
          authorId,
          authorUid: typeof r.author_uid === 'string' && r.author_uid ? r.author_uid : undefined,
          mediaUrl: isTemplate ? '' : mediaUrl,
          ...(!isTemplate ? { mediaType: isVideo ? 'video' : 'image' } : {}),
          ...(typeof r.duration_sec === 'number' ? { durationSec: r.duration_sec } : {}),
          storyType: isTemplate ? 'text' : 'media',
          ...(templateId ? { templateId } : {}),
          ...(typeof r.template_bg === 'string' && r.template_bg ? { templateBg: r.template_bg } : {}),
          ...(typeof r.template_text_color === 'string' && r.template_text_color
            ? { templateTextColor: r.template_text_color }
            : {}),
          ...(typeof r.music_url === 'string' && r.music_url ? { musicUrl: r.music_url } : {}),
          ...(typeof r.music_title === 'string' && r.music_title ? { musicTitle: r.music_title } : {}),
          caption: typeof r.caption === 'string' && r.caption.trim() ? r.caption.trim() : undefined,
          location: typeof r.location === 'string' && r.location.trim() ? r.location.trim() : undefined,
          createdAt,
          viewedBy: parseStringArray(r.viewed_by),
          reactions: Array.isArray(r.reactions) ? r.reactions : [],
        };
      })
      .filter((s): s is NonNullable<typeof s> => s !== null);
  } catch {
    return [];
  }
}

export async function upsertMessageToSupabase(
  config: SupabaseRuntimeConfig,
  msg: SupabaseMessageSyncPayload
): Promise<boolean> {
  const keys = getSupabaseKeys(config.anonKey);
  if (!keys.hasKeys || !msg.id || !msg.senderId || !msg.recipientId) return false;
  try {
    const origin = await resolveValidatedSupabaseOrigin(config.projectUrl);
    const schema = sanitizeSchemaName(config.schemaName);
    const fullBody = {
      id: msg.id,
      thread_id: msg.threadId,
      sender_id: msg.senderId,
      recipient_id: msg.recipientId,
      text: msg.deletedForAll ? '' : (msg.text || '').slice(0, 2000),
      shared_post_id: msg.deletedForAll ? null : msg.sharedPostId || null,
      story_reply_url: msg.deletedForAll ? null : compactAssetForDb(msg.storyReplyUrl, 160_000),
      audio_url: msg.deletedForAll ? null : compactAssetForDb(msg.audioUrl, 260_000),
      audio_duration_sec: msg.deletedForAll ? null : msg.audioDurationSec ?? null,
      video_url: msg.deletedForAll ? null : compactAssetForDb(msg.videoUrl, 260_000),
      video_name: msg.deletedForAll ? null : msg.videoName ? msg.videoName.slice(0, 120) : null,
      file_url: msg.deletedForAll ? null : compactAttachmentForDb(msg.fileUrl, 450_000),
      file_name: msg.deletedForAll ? null : msg.fileName ? msg.fileName.slice(0, 140) : null,
      file_mime: msg.deletedForAll ? null : msg.fileMime ? msg.fileMime.slice(0, 100) : null,
      file_size: msg.deletedForAll ? null : typeof msg.fileSize === 'number' ? msg.fileSize : null,
      reply_to_id: msg.deletedForAll ? null : msg.replyToId || null,
      reply_to_sender_id: msg.deletedForAll ? null : msg.replyToSenderId || null,
      reply_to_text: msg.deletedForAll ? null : msg.replyToText ? msg.replyToText.slice(0, 240) : null,
      reaction: msg.deletedForAll ? null : msg.reaction || null,
      reactions: msg.deletedForAll ? {} : msg.reactions || {},
      read_by: Array.isArray(msg.readBy) && msg.readBy.length > 0 ? msg.readBy.slice(0, 20) : [msg.senderId],
      seen_at: msg.seenAt ? new Date(msg.seenAt).toISOString() : null,
      deleted_for: Array.isArray(msg.deletedFor) ? msg.deletedFor.slice(0, 20) : [],
      deleted_for_all: Boolean(msg.deletedForAll),
      deleted_at: msg.deletedAt ? new Date(msg.deletedAt).toISOString() : null,
      deleted_by: msg.deletedBy || null,
      created_at: new Date(msg.createdAt || Date.now()).toISOString(),
    };
    const res = await fetch(
      new URL('/rest/v1/lumina_messages?on_conflict=id', origin).toString(),
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...buildSupabaseHeaders(keys.activeKey),
          'Content-Profile': schema,
          Prefer: 'resolution=merge-duplicates,return=minimal',
        },
        body: JSON.stringify(fullBody),
        signal: AbortSignal.timeout(6000),
      }
    );
    if (res.ok) return true;
    if (res.status === 400) {
      const coreBody = {
        id: fullBody.id,
        thread_id: fullBody.thread_id,
        sender_id: fullBody.sender_id,
        recipient_id: fullBody.recipient_id,
        text: fullBody.text,
        shared_post_id: fullBody.shared_post_id,
        story_reply_url: fullBody.story_reply_url,
        audio_url: fullBody.audio_url,
        audio_duration_sec: fullBody.audio_duration_sec,
        video_url: fullBody.video_url,
        video_name: fullBody.video_name,
        reaction: fullBody.reaction,
        read_by: fullBody.read_by,
        created_at: fullBody.created_at,
      };
      const retry = await fetch(
        new URL('/rest/v1/lumina_messages?on_conflict=id', origin).toString(),
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...buildSupabaseHeaders(keys.activeKey),
            'Content-Profile': schema,
            Prefer: 'resolution=merge-duplicates,return=minimal',
          },
          body: JSON.stringify(coreBody),
          signal: AbortSignal.timeout(6000),
        }
      );
      return retry.ok;
    }
    return false;
  } catch {
    return false;
  }
}

export async function markThreadMessagesReadInSupabase(
  config: SupabaseRuntimeConfig,
  threadId: string,
  readerIds: string[]
): Promise<boolean> {
  const cleanReaders = Array.from(new Set(readerIds.map((r) => r.trim()).filter(Boolean)));
  const keys = getSupabaseKeys(config.anonKey);
  if (!keys.hasKeys || !threadId || cleanReaders.length === 0) return false;
  try {
    const origin = await resolveValidatedSupabaseOrigin(config.projectUrl);
    const schema = sanitizeSchemaName(config.schemaName);
    const listRes = await fetch(
      new URL(
        `/rest/v1/lumina_messages?select=id,sender_id,read_by&thread_id=eq.${encodeURIComponent(threadId)}&limit=150`,
        origin
      ).toString(),
      {
        method: 'GET',
        headers: {
          ...buildSupabaseHeaders(keys.activeKey),
          'Accept-Profile': schema,
        },
        signal: AbortSignal.timeout(5000),
      }
    );
    if (!listRes.ok) return false;
    const rows = (await listRes.json()) as Array<{
      id?: string;
      sender_id?: string;
      read_by?: unknown;
    }>;
    if (!Array.isArray(rows) || rows.length === 0) return true;

    const myIdSet = new Set(cleanReaders);
    const nowIso = new Date().toISOString();
    const toUpdate = rows.filter((r) => {
      if (!r.id || myIdSet.has(String(r.sender_id || ''))) return false;
      const cur = parseStringArray(r.read_by);
      return !cleanReaders.some((idVal) => cur.includes(idVal));
    });

    await Promise.all(
      toUpdate.slice(0, 50).map(async (r) => {
        const nextReadBy = Array.from(new Set([...parseStringArray(r.read_by), ...cleanReaders]));
        const patchUrl = new URL(
          `/rest/v1/lumina_messages?id=eq.${encodeURIComponent(String(r.id))}`,
          origin
        ).toString();
        const patchRes = await fetch(patchUrl, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            ...buildSupabaseHeaders(keys.activeKey),
            'Content-Profile': schema,
            Prefer: 'return=minimal',
          },
          body: JSON.stringify({ read_by: nextReadBy, seen_at: nowIso }),
          signal: AbortSignal.timeout(4000),
        });
        if (patchRes.status === 400) {
          await fetch(patchUrl, {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              ...buildSupabaseHeaders(keys.activeKey),
              'Content-Profile': schema,
              Prefer: 'return=minimal',
            },
            body: JSON.stringify({ read_by: nextReadBy }),
            signal: AbortSignal.timeout(4000),
          }).catch(() => {});
        }
      })
    );
    return true;
  } catch {
    return false;
  }
}

export async function reactToMessageInSupabase(
  config: SupabaseRuntimeConfig,
  messageId: string,
  reaction: string | undefined,
  reactionsMap?: Record<string, string>
): Promise<boolean> {
  const keys = getSupabaseKeys(config.anonKey);
  if (!keys.hasKeys || !messageId) return false;
  try {
    const origin = await resolveValidatedSupabaseOrigin(config.projectUrl);
    const schema = sanitizeSchemaName(config.schemaName);
    const patchUrl = new URL(
      `/rest/v1/lumina_messages?id=eq.${encodeURIComponent(messageId)}`,
      origin
    ).toString();
    const res = await fetch(patchUrl, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        ...buildSupabaseHeaders(keys.activeKey),
        'Content-Profile': schema,
        Prefer: 'return=minimal',
      },
      body: JSON.stringify({
        reaction: reaction || null,
        ...(reactionsMap ? { reactions: reactionsMap } : {}),
      }),
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok) return true;
    if (res.status === 400 && reactionsMap) {
      const retry = await fetch(patchUrl, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...buildSupabaseHeaders(keys.activeKey),
          'Content-Profile': schema,
          Prefer: 'return=minimal',
        },
        body: JSON.stringify({ reaction: reaction || null }),
        signal: AbortSignal.timeout(5000),
      });
      return retry.ok;
    }
    return false;
  } catch {
    return false;
  }
}

export async function updateMessageDeletionInSupabase(
  config: SupabaseRuntimeConfig,
  params: {
    messageId: string;
    scope: 'me' | 'everyone';
    deletedFor?: string[];
    deletedBy?: string;
    deletedAt?: number;
  }
): Promise<boolean> {
  const keys = getSupabaseKeys(config.anonKey);
  if (!keys.hasKeys || !params.messageId) return false;
  try {
    const origin = await resolveValidatedSupabaseOrigin(config.projectUrl);
    const schema = sanitizeSchemaName(config.schemaName);
    const patchUrl = new URL(
      `/rest/v1/lumina_messages?id=eq.${encodeURIComponent(params.messageId)}`,
      origin
    ).toString();
    const headers = {
      'Content-Type': 'application/json',
      ...buildSupabaseHeaders(keys.activeKey),
      'Content-Profile': schema,
      Prefer: 'return=minimal',
    };
    if (params.scope === 'everyone') {
      const fullPatch = {
        deleted_for_all: true,
        deleted_at: new Date(params.deletedAt || Date.now()).toISOString(),
        deleted_by: params.deletedBy || null,
        text: '',
        shared_post_id: null,
        story_reply_url: null,
        audio_url: null,
        audio_duration_sec: null,
        video_url: null,
        video_name: null,
        file_url: null,
        file_name: null,
        file_mime: null,
        file_size: null,
        reply_to_id: null,
        reply_to_sender_id: null,
        reply_to_text: null,
        reaction: null,
        reactions: {},
      };
      const res = await fetch(patchUrl, {
        method: 'PATCH',
        headers,
        body: JSON.stringify(fullPatch),
        signal: AbortSignal.timeout(5000),
      });
      if (res.ok) return true;
      if (res.status === 400) {
        const sentinelPatch = await fetch(patchUrl, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({
            text: '__lumina_deleted_all__',
            shared_post_id: null,
            story_reply_url: null,
            audio_url: null,
            video_url: null,
            reaction: null,
          }),
          signal: AbortSignal.timeout(5000),
        });
        return sentinelPatch.ok;
      }
      return false;
    }

    const mePatch = await fetch(patchUrl, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        deleted_for: Array.isArray(params.deletedFor) ? params.deletedFor.slice(0, 20) : [],
      }),
      signal: AbortSignal.timeout(5000),
    });
    return mePatch.ok;
  } catch {
    return false;
  }
}

export async function fetchDirectThreadsForUserFromSupabase(
  config: SupabaseRuntimeConfig,
  userIds: string[]
): Promise<Array<Record<string, unknown>>> {
  const cleanIds = Array.from(new Set(userIds.map((id) => id.trim()).filter(Boolean)));
  const keys = getSupabaseKeys(config.anonKey);
  if (!keys.hasKeys || cleanIds.length === 0) return [];
  try {
    const origin = await resolveValidatedSupabaseOrigin(config.projectUrl);
    const schema = sanitizeSchemaName(config.schemaName);
    const inList = `(${cleanIds.map((id) => `"${id.replace(/"/g, '')}"`).join(',')})`;
    const orFilter = `or=(sender_id.in.${encodeURIComponent(inList)},recipient_id.in.${encodeURIComponent(inList)})`;

    let rows: Array<Record<string, unknown>> = [];
    for (const selectCols of [
      SELECT_MESSAGES_EXTENDED,
      SELECT_MESSAGES_EXTENDED.replace(',deleted_for,deleted_for_all,deleted_at,deleted_by', ''),
      SELECT_MESSAGES_CORE,
    ]) {
      const res = await fetch(
        new URL(
          `/rest/v1/lumina_messages?select=${selectCols}&${orFilter}&order=created_at.asc&limit=300`,
          origin
        ).toString(),
        {
          method: 'GET',
          headers: {
            ...buildSupabaseHeaders(keys.activeKey),
            'Accept-Profile': schema,
          },
          signal: AbortSignal.timeout(5000),
        }
      );
      if (res.ok) {
        const parsed = (await res.json()) as Array<Record<string, unknown>>;
        if (Array.isArray(parsed)) rows = parsed;
        break;
      }
      if (res.status !== 400) return [];
    }
    if (rows.length === 0) return [];

    const myIdSet = new Set(cleanIds);
    const threadMap = new Map<string, Record<string, unknown>>();

    for (const r of rows) {
      const id = String(r.id || '').trim();
      const senderId = String(r.sender_id || '').trim();
      const recipientId = String(r.recipient_id || '').trim();
      if (!id || !senderId || !recipientId) continue;

      const sortedPair = [senderId, recipientId].sort();
      const threadId =
        typeof r.thread_id === 'string' && r.thread_id.trim()
          ? r.thread_id.trim()
          : `dm_${sortedPair[0]}__${sortedPair[1]}`;
      const createdAt =
        typeof r.created_at === 'string'
          ? Date.parse(r.created_at) || Date.now()
          : typeof r.created_at === 'number'
          ? r.created_at
          : Date.now();
      const readBy = parseStringArray(r.read_by);
      const deletedFor = parseStringArray(r.deleted_for);
      const rawText = String(r.text || '');
      const isDeletedForAll =
        r.deleted_for_all === true || rawText === '__lumina_deleted_all__';
      const deletedAt =
        typeof r.deleted_at === 'string'
          ? Date.parse(r.deleted_at) || undefined
          : typeof r.deleted_at === 'number'
          ? r.deleted_at
          : undefined;
      const rawReactions =
        !isDeletedForAll &&
        r.reactions &&
        typeof r.reactions === 'object' &&
        !Array.isArray(r.reactions)
          ? (r.reactions as Record<string, string>)
          : undefined;
      const seenAt =
        typeof r.seen_at === 'string'
          ? Date.parse(r.seen_at) || undefined
          : typeof r.seen_at === 'number'
          ? r.seen_at
          : undefined;

      const messageObj = {
        id,
        senderId,
        text: isDeletedForAll ? '' : rawText,
        ...(isDeletedForAll ? {} : {
          sharedPostId: typeof r.shared_post_id === 'string' ? r.shared_post_id : undefined,
          storyReplyUrl: typeof r.story_reply_url === 'string' ? r.story_reply_url : undefined,
          audioUrl: typeof r.audio_url === 'string' ? r.audio_url : undefined,
          audioDurationSec:
            typeof r.audio_duration_sec === 'number' ? r.audio_duration_sec : undefined,
          videoUrl: typeof r.video_url === 'string' ? r.video_url : undefined,
          videoName: typeof r.video_name === 'string' ? r.video_name : undefined,
          fileUrl: typeof r.file_url === 'string' ? r.file_url : undefined,
          fileName: typeof r.file_name === 'string' ? r.file_name : undefined,
          fileMime: typeof r.file_mime === 'string' ? r.file_mime : undefined,
          fileSize: typeof r.file_size === 'number' ? r.file_size : undefined,
          replyToId: typeof r.reply_to_id === 'string' ? r.reply_to_id : undefined,
          replyToSenderId:
            typeof r.reply_to_sender_id === 'string' ? r.reply_to_sender_id : undefined,
          replyToText: typeof r.reply_to_text === 'string' ? r.reply_to_text : undefined,
          reaction: typeof r.reaction === 'string' ? r.reaction : undefined,
          reactions: rawReactions,
        }),
        ...(deletedFor.length > 0 ? { deletedFor } : {}),
        ...(isDeletedForAll ? { deletedForAll: true } : {}),
        ...(deletedAt ? { deletedAt } : {}),
        ...(typeof r.deleted_by === 'string' && r.deleted_by ? { deletedBy: r.deleted_by } : {}),
        readBy,
        seenAt,
        createdAt,
      };

      const unreadForMe = !myIdSet.has(senderId) && !cleanIds.some((idVal) => readBy.includes(idVal));
      const existing = threadMap.get(threadId) as
        | {
            id: string;
            participantIds: string[];
            messages: unknown[];
            unreadBy: string[];
            updatedAt: number;
          }
        | undefined;

      if (!existing) {
        threadMap.set(threadId, {
          id: threadId,
          participantIds: [senderId, recipientId].filter((v, i, arr) => arr.indexOf(v) === i),
          messages: [messageObj],
          unreadBy: unreadForMe ? [cleanIds[0]] : [],
          updatedAt: createdAt,
        });
      } else {
        existing.messages.push(messageObj);
        existing.updatedAt = Math.max(existing.updatedAt, createdAt);
        if (unreadForMe && !existing.unreadBy.includes(cleanIds[0])) {
          existing.unreadBy.push(cleanIds[0]);
        }
      }
    }

    return Array.from(threadMap.values()).sort(
      (a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0)
    );
  } catch {
    return [];
  }
}
