import type {
  ContentModerationConfig,
  SiteFeaturesConfig,
  SiteMeta,
  StoryVideoRulesConfig,
  VideoRulesConfig,
} from '../types';
import { DEFAULT_CONTENT_MODERATION, normalizeContentModeration } from './contentModeration';

export const LUMINA_CURRENT_RELEASE_VERSION = '2.7.0';

export const LUMINA_LATEST_RELEASE_NOTES: string[] = [
  'Reels em tela cheia no dispositivo com abas Por perto (usuários próximos via localização/GPS), Seguindo e Pra você',
  'Recomendações personalizadas em Pra você (Feed e Reels) baseadas em interesses como Esporte, Música e tópicos curtidos',
  'Painel único de comentários no Reels em desktop sem abrir caixa dupla, além de cabeçalho e métricas do perfil ajustados no celular',
  'Chamadas de áudio e vídeo com WebRTC para menor latência, avisos de aniversário e armazenamento integrado S3 + CDN ShardCloud + Cloudflare',
  'Compressão inteligente de fotos e vídeos preservando a qualidade visual e criação de conteúdo com câmera frontal/traseira',
  'Gerador dinâmico de arquivos de atualização lumina-update-*.json com a versão e configurações atuais do site',
];

export const LUMINA_LATEST_ANNOUNCEMENT_BANNER =
  'Lumina v2.7.0 ativa — Reels em tela cheia, recomendações personalizadas e chamadas WebRTC.';

// Backward-compatible aliases
export const LUMINA_260_RELEASE_NOTES = LUMINA_LATEST_RELEASE_NOTES;
export const LUMINA_260_ANNOUNCEMENT_BANNER = LUMINA_LATEST_ANNOUNCEMENT_BANNER;

export const DEFAULT_VIDEO_RULES_CONST: VideoRulesConfig = {
  maxVideoSizeMB: 50,
  maxReelDurationSec: 90,
  allowVideoReels: true,
};

export const DEFAULT_STORY_VIDEO_RULES_CONST: StoryVideoRulesConfig = {
  maxStoryVideoSizeMB: 35,
  maxStoryVideoDurationSec: 30,
  allowVideoStories: true,
};

export const DEFAULT_SITE_FEATURES_CONST: SiteFeaturesConfig = {
  showSuggestions: true,
  enableTextPosts: true,
  enableStoryMusic: true,
  enableStoryTemplates: true,
  enableCalls: true,
  showVersionBadge: true,
};

export function suggestNextPatchVersion(currentVersion?: string): string {
  const raw = typeof currentVersion === 'string' ? currentVersion.trim().replace(/^v/i, '') : '';
  const base =
    compareSemver(raw, LUMINA_CURRENT_RELEASE_VERSION) >= 0
      ? raw
      : LUMINA_CURRENT_RELEASE_VERSION;
  const dashIdx = base.indexOf('-');
  const core = dashIdx >= 0 ? base.slice(0, dashIdx) : base;
  const parts = core.split('.').map((p) => {
    const n = Number.parseInt(p, 10);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  });
  const major = parts[0] || 2;
  const minor = parts[1] ?? 7;
  const patch = parts[2] ?? 0;
  // If current is prerelease (e.g. 2.7.1-beta.1), suggest clean 2.7.1; otherwise bump patch
  if (dashIdx >= 0) {
    return `${major}.${minor}.${patch}`;
  }
  return `${major}.${minor}.${patch + 1}`;
}

export function buildSiteUpdatePackagePayload(params: {
  version: string;
  channel?: 'stable' | 'beta';
  notes?: string[];
  site?: {
    announcementBanner?: string;
    maintenanceMode?: boolean;
    realUsersOnly?: boolean;
    videoRules?: VideoRulesConfig;
    storyVideoRules?: StoryVideoRulesConfig;
    features?: SiteFeaturesConfig;
    contentModeration?: ContentModerationConfig;
  };
}) {
  const cleanVersion =
    typeof params.version === 'string' &&
    /^\d+\.\d+\.\d+(-[a-zA-Z0-9.-]+)?$/.test(params.version.trim())
      ? params.version.trim()
      : LUMINA_CURRENT_RELEASE_VERSION;
  const channel: 'stable' | 'beta' =
    params.channel === 'beta' || /-beta|-alpha|-rc/i.test(cleanVersion)
      ? 'beta'
      : 'stable';
  const notes =
    Array.isArray(params.notes) && params.notes.length > 0
      ? params.notes.filter((n): n is string => typeof n === 'string' && n.trim().length > 0).slice(0, 12)
      : LUMINA_LATEST_RELEASE_NOTES;
  const site = params.site || {};
  return {
    packageType: 'lumina-site-update',
    version: cleanVersion,
    channel,
    releasedAt: new Date().toISOString(),
    notes,
    configPatch: {
      announcementBanner:
        typeof site.announcementBanner === 'string' && site.announcementBanner.trim()
          ? site.announcementBanner.trim()
          : `Lumina v${cleanVersion} ativa — melhorias e configurações aplicadas.`,
      maintenanceMode: Boolean(site.maintenanceMode),
      realUsersOnly: site.realUsersOnly ?? true,
      videoRules: site.videoRules || { ...DEFAULT_VIDEO_RULES_CONST },
      storyVideoRules: normalizeStoryVideoRules(site.storyVideoRules),
      features: {
        ...DEFAULT_SITE_FEATURES_CONST,
        ...(site.features || {}),
      },
      contentModeration: normalizeContentModeration(
        site.contentModeration || DEFAULT_CONTENT_MODERATION
      ),
      clearCaches: true,
    },
  };
}

export function compareSemver(a?: string, b?: string): number {
  const parse = (raw?: string) => {
    if (typeof raw !== 'string') {
      return { nums: [0, 0, 0] as [number, number, number], pre: '' };
    }
    const trimmed = raw.trim().replace(/^v/i, '');
    const dashIdx = trimmed.indexOf('-');
    const core = dashIdx >= 0 ? trimmed.slice(0, dashIdx) : trimmed;
    const pre = dashIdx >= 0 ? trimmed.slice(dashIdx + 1).toLowerCase() : '';
    const parts = core.split('.').map((p) => {
      const n = Number.parseInt(p, 10);
      return Number.isFinite(n) && n >= 0 ? n : 0;
    });
    return {
      nums: [parts[0] || 0, parts[1] || 0, parts[2] || 0] as [number, number, number],
      pre,
    };
  };
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < 3; i++) {
    if (pa.nums[i] !== pb.nums[i]) {
      return pa.nums[i] > pb.nums[i] ? 1 : -1;
    }
  }
  if (!pa.pre && !pb.pre) return 0;
  if (!pa.pre && pb.pre) return 1;
  if (pa.pre && !pb.pre) return -1;
  if (pa.pre === pb.pre) return 0;
  return pa.pre > pb.pre ? 1 : -1;
}

export function shouldAcceptSiteMeta(
  current: SiteMeta,
  incoming: Partial<SiteMeta> & { version?: string; updatedAt?: number }
): boolean {
  if (!incoming || typeof incoming.version !== 'string') return false;
  const trimmedVersion = incoming.version.trim();
  if (!/^\d+\.\d+\.\d+/.test(trimmedVersion)) return false;

  const cmp = compareSemver(trimmedVersion, current.version);
  if (cmp > 0) return true;
  if (cmp < 0) return false;

  const incTs = typeof incoming.updatedAt === 'number' && Number.isFinite(incoming.updatedAt)
    ? incoming.updatedAt
    : 0;
  const curTs = typeof current.updatedAt === 'number' && Number.isFinite(current.updatedAt)
    ? current.updatedAt
    : 0;

  if (incTs > curTs) return true;
  if (incTs < curTs) return false;

  // Same version & equal/missing timestamp: accept if incoming enriches missing fields
  if (
    Array.isArray(incoming.releaseNotes) &&
    incoming.releaseNotes.length > 0 &&
    (!current.releaseNotes || current.releaseNotes.length === 0)
  ) {
    return true;
  }
  return Boolean(
    incoming.features ||
      incoming.contentModeration ||
      incoming.storyVideoRules ||
      incoming.announcementBanner !== undefined
  );
}

export function normalizeStoryVideoRules(
  raw?: Partial<StoryVideoRulesConfig> | null
): StoryVideoRulesConfig {
  return {
    maxStoryVideoSizeMB:
      typeof raw?.maxStoryVideoSizeMB === 'number' && Number.isFinite(raw.maxStoryVideoSizeMB)
        ? Math.min(250, Math.max(1, Math.round(raw.maxStoryVideoSizeMB)))
        : DEFAULT_STORY_VIDEO_RULES_CONST.maxStoryVideoSizeMB,
    maxStoryVideoDurationSec:
      typeof raw?.maxStoryVideoDurationSec === 'number' &&
      Number.isFinite(raw.maxStoryVideoDurationSec)
        ? Math.min(180, Math.max(5, Math.round(raw.maxStoryVideoDurationSec)))
        : DEFAULT_STORY_VIDEO_RULES_CONST.maxStoryVideoDurationSec,
    allowVideoStories:
      typeof raw?.allowVideoStories === 'boolean'
        ? raw.allowVideoStories
        : DEFAULT_STORY_VIDEO_RULES_CONST.allowVideoStories,
  };
}

export function mergeSiteMetaPreservingFields(
  current: SiteMeta,
  incoming: Partial<SiteMeta>
): SiteMeta {
  const nextVideo = incoming.videoRules
    ? {
        maxVideoSizeMB:
          typeof incoming.videoRules.maxVideoSizeMB === 'number' &&
          Number.isFinite(incoming.videoRules.maxVideoSizeMB)
            ? incoming.videoRules.maxVideoSizeMB
            : current.videoRules.maxVideoSizeMB,
        maxReelDurationSec:
          typeof incoming.videoRules.maxReelDurationSec === 'number' &&
          Number.isFinite(incoming.videoRules.maxReelDurationSec)
            ? incoming.videoRules.maxReelDurationSec
            : current.videoRules.maxReelDurationSec,
        allowVideoReels:
          typeof incoming.videoRules.allowVideoReels === 'boolean'
            ? incoming.videoRules.allowVideoReels
            : current.videoRules.allowVideoReels,
      }
    : current.videoRules;

  const baseStoryRules = normalizeStoryVideoRules(current.storyVideoRules);
  const nextStoryVideoRules = incoming.storyVideoRules
    ? normalizeStoryVideoRules({ ...baseStoryRules, ...incoming.storyVideoRules })
    : baseStoryRules;

  const nextFeatures: SiteFeaturesConfig = {
    ...DEFAULT_SITE_FEATURES_CONST,
    ...(current.features || {}),
    ...(incoming.features || {}),
  };

  const nextContentModeration = normalizeContentModeration(
    incoming.contentModeration
      ? { ...(current.contentModeration || {}), ...incoming.contentModeration }
      : current.contentModeration
  );

  return {
    version: typeof incoming.version === 'string' ? incoming.version.trim() : current.version,
    channel:
      incoming.channel === 'beta' || incoming.channel === 'stable'
        ? incoming.channel
        : current.channel || 'stable',
    releaseNotes:
      Array.isArray(incoming.releaseNotes) && incoming.releaseNotes.length > 0
        ? incoming.releaseNotes.filter((n): n is string => typeof n === 'string').slice(0, 20)
        : current.releaseNotes || [],
    updatedAt:
      typeof incoming.updatedAt === 'number' && incoming.updatedAt > 0
        ? incoming.updatedAt
        : current.updatedAt || 0,
    announcementBanner:
      typeof incoming.announcementBanner === 'string'
        ? incoming.announcementBanner
        : current.announcementBanner,
    maintenanceMode:
      typeof incoming.maintenanceMode === 'boolean'
        ? incoming.maintenanceMode
        : current.maintenanceMode,
    realUsersOnly:
      typeof incoming.realUsersOnly === 'boolean'
        ? incoming.realUsersOnly
        : current.realUsersOnly,
    videoRules: nextVideo,
    storyVideoRules: nextStoryVideoRules,
    features: nextFeatures,
    contentModeration: nextContentModeration,
    fcmVapidKey:
      typeof incoming.fcmVapidKey === 'string' && incoming.fcmVapidKey.trim()
        ? incoming.fcmVapidKey.trim()
        : current.fcmVapidKey || '',
  };
}
