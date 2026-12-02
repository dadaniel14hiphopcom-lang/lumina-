import type {
  ContentModerationConfig,
  SiteFeaturesConfig,
  VideoRulesConfig,
} from '../types';
import {
  compareSemver,
  LUMINA_260_ANNOUNCEMENT_BANNER,
  LUMINA_260_RELEASE_NOTES,
  LUMINA_CURRENT_RELEASE_VERSION,
} from './siteVersion';

export interface UpdateConfigPatch {
  announcementBanner?: string;
  maintenanceMode?: boolean;
  realUsersOnly?: boolean;
  videoRules?: Partial<VideoRulesConfig>;
  features?: Partial<SiteFeaturesConfig>;
  contentModeration?: Partial<ContentModerationConfig>;
  fcm?: { enabled?: boolean; vapidKey?: string };
  clearCaches?: boolean;
}

export interface UpdateChannelRelease {
  version: string;
  channel: 'stable' | 'beta';
  releaseDate: string;
  title?: string;
  notes: string[];
  configPatch?: UpdateConfigPatch;
}

export interface UpdateChannelFeed {
  channelName: string;
  updatedAt: string;
  channels: {
    stable?: UpdateChannelRelease;
    beta?: UpdateChannelRelease;
  };
  releases: UpdateChannelRelease[];
}

export interface UpdateChannelCheckResult {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseDate: string;
  title?: string;
  channel: 'stable' | 'beta';
  channelName: string;
  changelog: string[];
  configPatch?: UpdateConfigPatch;
  availableReleases: UpdateChannelRelease[];
  checkedAt: number;
  sourceUrl: string;
  error?: string;
}

const UPDATE_CHANNEL_URL_STORAGE_KEY = 'lumina_update_channel_url';

export const DEFAULT_PUBLIC_CHANNEL_PATH = '/lumina-updates-channel.json';

export const DEFAULT_UPDATE_CHANNEL_FEED: UpdateChannelFeed = {
  channelName: 'Canal Oficial Lumina',
  updatedAt: '2026-12-02T12:00:00Z',
  channels: {
    stable: {
      version: LUMINA_CURRENT_RELEASE_VERSION,
      channel: 'stable',
      releaseDate: '2026-11-29',
      title: 'Lumina v2.6.0 — Tempo Real, S3 & Moderação',
      notes: LUMINA_260_RELEASE_NOTES,
      configPatch: {
        announcementBanner: LUMINA_260_ANNOUNCEMENT_BANNER,
        maintenanceMode: false,
        features: {
          showSuggestions: true,
          enableTextPosts: true,
          enableStoryMusic: true,
          enableStoryTemplates: true,
          enableCalls: true,
          showVersionBadge: true,
        },
        clearCaches: true,
      },
    },
    beta: {
      version: '2.6.1-beta.1',
      channel: 'beta',
      releaseDate: '2026-12-02',
      title: 'Lumina v2.6.1-beta.1 — Canal de Atualizações & Mídia S3',
      notes: [
        'Canal automático de atualizações no Painel ADM com detecção imediata de novas versões nos canais Estável e Beta',
        'Envio direto de imagens para Amazon S3 via VITE_S3_API_URL integrado na criação de publicações',
        'Fallback automático de vídeos Reels para streaming HTTP 206 ou Cloud Storage quando as chaves S3 não estiverem configuradas',
      ],
      configPatch: {
        announcementBanner:
          'Lumina v2.6.1-beta.1 ativa — canal de atualizações contínuo e envio otimizado de mídia.',
        maintenanceMode: false,
        features: {
          showSuggestions: true,
          enableTextPosts: true,
          enableStoryMusic: true,
          enableStoryTemplates: true,
          enableCalls: true,
          showVersionBadge: true,
        },
        clearCaches: true,
      },
    },
  },
  releases: [],
};
DEFAULT_UPDATE_CHANNEL_FEED.releases = [
  DEFAULT_UPDATE_CHANNEL_FEED.channels.beta!,
  DEFAULT_UPDATE_CHANNEL_FEED.channels.stable!,
];

export function normalizeUpdateChannelUrl(raw?: string | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

export function getEnvUpdateChannelUrl(): string {
  if (
    typeof import.meta !== 'undefined' &&
    import.meta.env &&
    typeof import.meta.env.VITE_UPDATE_CHANNEL_URL === 'string'
  ) {
    return normalizeUpdateChannelUrl(import.meta.env.VITE_UPDATE_CHANNEL_URL);
  }
  return '';
}

export function getConfiguredUpdateChannelUrl(): string {
  if (typeof window !== 'undefined') {
    try {
      const stored = normalizeUpdateChannelUrl(
        window.localStorage.getItem(UPDATE_CHANNEL_URL_STORAGE_KEY)
      );
      if (stored) return stored;
    } catch {
      // Ignore storage error
    }
  }
  return getEnvUpdateChannelUrl();
}

export function setConfiguredUpdateChannelUrl(rawUrl: string): string {
  const normalized = normalizeUpdateChannelUrl(rawUrl);
  if (typeof window !== 'undefined') {
    try {
      if (normalized) {
        window.localStorage.setItem(UPDATE_CHANNEL_URL_STORAGE_KEY, normalized);
      } else {
        window.localStorage.removeItem(UPDATE_CHANNEL_URL_STORAGE_KEY);
      }
    } catch {
      // Ignore storage error
    }
  }
  return normalized;
}

function normalizeReleaseItem(raw: unknown): UpdateChannelRelease | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const version = typeof obj.version === 'string' ? obj.version.trim() : '';
  if (!/^\d+\.\d+\.\d+(-[a-zA-Z0-9.-]+)?$/.test(version)) return null;

  const channel: 'stable' | 'beta' =
    obj.channel === 'beta' || /-beta|-alpha|-rc/i.test(version) ? 'beta' : 'stable';

  const rawDate =
    typeof obj.releaseDate === 'string'
      ? obj.releaseDate
      : typeof obj.releasedAt === 'string'
      ? obj.releasedAt.slice(0, 10)
      : new Date().toISOString().slice(0, 10);

  const notes = Array.isArray(obj.notes)
    ? obj.notes.filter((n): n is string => typeof n === 'string' && n.trim().length > 0).slice(0, 16)
    : Array.isArray(obj.changelog)
    ? obj.changelog
        .filter((n): n is string => typeof n === 'string' && n.trim().length > 0)
        .slice(0, 16)
    : [];

  return {
    version,
    channel,
    releaseDate: rawDate,
    title: typeof obj.title === 'string' ? obj.title.trim() : undefined,
    notes: notes.length > 0 ? notes : [`Atualização Lumina v${version}`],
    configPatch:
      obj.configPatch && typeof obj.configPatch === 'object'
        ? (obj.configPatch as UpdateConfigPatch)
        : undefined,
  };
}

export function parseUpdateChannelManifest(
  raw: unknown
): UpdateChannelFeed | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  // Format A: Multi-channel / releases feed (lumina-updates-channel.json)
  const channelsObj =
    obj.channels && typeof obj.channels === 'object'
      ? (obj.channels as Record<string, unknown>)
      : null;

  const stableRel = channelsObj ? normalizeReleaseItem(channelsObj.stable) : null;
  const betaRel = channelsObj ? normalizeReleaseItem(channelsObj.beta) : null;
  const rawReleases = Array.isArray(obj.releases)
    ? obj.releases
        .map((item) => normalizeReleaseItem(item))
        .filter((item): item is UpdateChannelRelease => Boolean(item))
    : [];

  const mergedReleasesMap = new Map<string, UpdateChannelRelease>();
  for (const rel of [betaRel, stableRel, ...rawReleases]) {
    if (rel && !mergedReleasesMap.has(`${rel.channel}:${rel.version}`)) {
      mergedReleasesMap.set(`${rel.channel}:${rel.version}`, rel);
    }
  }

  // Format B: Single release package (lumina-update-2.x.y.json)
  if (mergedReleasesMap.size === 0) {
    const single = normalizeReleaseItem(obj);
    if (!single) return null;
    mergedReleasesMap.set(`${single.channel}:${single.version}`, single);
  }

  const releases = Array.from(mergedReleasesMap.values()).sort((a, b) =>
    compareSemver(b.version, a.version)
  );

  const latestStable =
    stableRel ||
    releases.find((r) => r.channel === 'stable') ||
    releases[0];
  const latestBeta =
    betaRel ||
    releases.find((r) => r.channel === 'beta') ||
    latestStable;

  return {
    channelName:
      typeof obj.channelName === 'string' && obj.channelName.trim()
        ? obj.channelName.trim()
        : 'Canal de Atualizações',
    updatedAt:
      typeof obj.updatedAt === 'string' ? obj.updatedAt : new Date().toISOString(),
    channels: {
      stable: latestStable,
      beta: latestBeta,
    },
    releases,
  };
}

function appendCacheBuster(url: string): string {
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}_t=${Date.now()}`;
}

export async function checkSiteUpdateChannel(params: {
  currentVersion: string;
  channel: 'stable' | 'beta';
  channelUrl?: string;
  serverAvailable: boolean;
  authFetch?: (url: string, init?: RequestInit) => Promise<Response>;
}): Promise<UpdateChannelCheckResult> {
  const customUrl = normalizeUpdateChannelUrl(params.channelUrl) || getConfiguredUpdateChannelUrl();
  const checkedAt = Date.now();
  let feed: UpdateChannelFeed | null = null;
  let sourceUrl = customUrl || DEFAULT_PUBLIC_CHANNEL_PATH;
  let errorMsg: string | undefined;

  // 1. If a custom JSON channel URL (e.g. VITE_UPDATE_CHANNEL_URL) is configured, fetch it directly with no-store
  if (customUrl) {
    try {
      const res = await fetch(appendCacheBuster(customUrl), { cache: 'no-store' });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ao consultar o canal de atualizações.`);
      }
      const rawText = await res.text();
      let jsonPayload: unknown;
      try {
        jsonPayload = JSON.parse(rawText);
      } catch {
        throw new Error('O endereço do canal (VITE_UPDATE_CHANNEL_URL) não retornou JSON válido.');
      }
      const parsed = parseUpdateChannelManifest(jsonPayload);
      if (!parsed) {
        throw new Error('Formato do manifesto JSON inválido.');
      }
      feed = parsed;
      sourceUrl = customUrl;
    } catch (err) {
      errorMsg =
        err instanceof Error
          ? err.message
          : 'Não foi possível consultar a URL do canal de atualizações.';
    }
  }

  // 2. Otherwise query Node server channel (/api/updates/channel or /api/admin/updates/check) + static /lumina-updates-channel.json
  if (!feed && !customUrl) {
    if (params.serverAvailable && params.authFetch) {
      try {
        const res = await params.authFetch(
          `/api/updates/channel?channel=${encodeURIComponent(params.channel)}&_t=${Date.now()}`,
          { cache: 'no-store' }
        );
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (res.ok && ct.includes('json')) {
          const parsed = parseUpdateChannelManifest(await res.json());
          if (parsed) {
            feed = parsed;
            sourceUrl = '/api/updates/channel';
          }
        }
      } catch {
        // Fallback to static manifest below
      }
    }

    if (!feed) {
      try {
        const res = await fetch(appendCacheBuster(DEFAULT_PUBLIC_CHANNEL_PATH), {
          cache: 'no-store',
        });
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (res.ok && ct.includes('json')) {
          const parsed = parseUpdateChannelManifest(await res.json());
          if (parsed) {
            feed = parsed;
            sourceUrl = DEFAULT_PUBLIC_CHANNEL_PATH;
          }
        }
      } catch {
        // Fallback to built-in default manifest
      }
    }
  }

  const effectiveFeed = feed || DEFAULT_UPDATE_CHANNEL_FEED;
  const channelCandidates = effectiveFeed.releases.filter((r) =>
    params.channel === 'beta' ? true : r.channel === 'stable'
  );
  const sortedCandidates = [...channelCandidates].sort((a, b) =>
    compareSemver(b.version, a.version)
  );
  const picked =
    sortedCandidates[0] ||
    (params.channel === 'beta'
      ? effectiveFeed.channels.beta || effectiveFeed.channels.stable
      : effectiveFeed.channels.stable) ||
    effectiveFeed.releases[0];

  const latestVersion = picked?.version || params.currentVersion;
  const hasUpdate = compareSemver(latestVersion, params.currentVersion) > 0;

  return {
    currentVersion: params.currentVersion,
    latestVersion,
    hasUpdate,
    releaseDate: picked?.releaseDate || new Date().toISOString().slice(0, 10),
    title: picked?.title,
    channel: params.channel,
    channelName: effectiveFeed.channelName,
    changelog: picked?.notes || LUMINA_260_RELEASE_NOTES,
    configPatch: picked?.configPatch,
    availableReleases: effectiveFeed.releases,
    checkedAt,
    sourceUrl,
    error: errorMsg,
  };
}
