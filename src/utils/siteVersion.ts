import type { SiteFeaturesConfig, SiteMeta, StoryVideoRulesConfig, VideoRulesConfig } from '../types';
import { normalizeContentModeration } from './contentModeration';

export const LUMINA_CURRENT_RELEASE_VERSION = '2.6.0';

export const LUMINA_260_RELEASE_NOTES: string[] = [
  'Chamadas de áudio e vídeo em tempo real com entrega dupla (WebSocket + HTTP) e fallback automático para modo escuta caso o dispositivo esteja sem microfone',
  'Mensagens e arquivos no bate-papo entregues imediatamente em segundo plano com barra de progresso, feedback otimista e menor latência de upload',
  'Notificações de menções, comentários, curtidas e seguidores gravadas e transmitidas na hora via evento direto ao destinatário',
  'Web Push via Firebase Cloud Messaging e suporte offline com Service Worker',
  'Stories com música MP3, modelos coloridos, publicações em texto no feed e exclusão administrativa de usuários',
  'Pacote lumina-update-2.6.0.json e instalador do Painel ADM com aplicação real das regras do site, limpeza de cache e atualização em tempo real',
];

export const LUMINA_260_ANNOUNCEMENT_BANNER =
  'Lumina v2.6.0 ativa — bate-papo instantâneo, chamadas corrigidas e notificações em tempo real.';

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
