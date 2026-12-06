import { Post, PostCategory, UserProfile } from '../types';

export interface GeoCoords {
  latitude: number;
  longitude: number;
  cityLabel?: string;
  updatedAt?: number;
}

const VIEWER_GEO_STORAGE_KEY = 'lumina_viewer_geo_v1';

const TOPIC_KEYWORDS: Record<string, string[]> = {
  esporte: [
    'esporte',
    'esportes',
    'futebol',
    'gol',
    'treino',
    'academia',
    'fitness',
    'corrida',
    'basquete',
    'volei',
    'tenis',
    'natacao',
    'surf',
    'skate',
    'ciclismo',
    'luta',
    'mma',
    'campeonato',
    'jogo',
    'atleta',
    'musculacao',
  ],
  musica: [
    'musica',
    'musicas',
    'som',
    'song',
    'show',
    'banda',
    'cantar',
    'voz',
    'violao',
    'guitarra',
    'piano',
    'bateria',
    'beat',
    'rap',
    'hiphop',
    'trap',
    'funk',
    'sertanejo',
    'pagode',
    'samba',
    'rock',
    'pop',
    'dj',
    'playlist',
    'audio',
    'clipe',
  ],
  fotografia: ['foto', 'fotografia', 'retrato', 'lente', 'camera', 'ensaio', 'paisagem', 'luz'],
  arquitetura: ['arquitetura', 'predio', 'casa', 'urbanismo', 'obra', 'interior', 'fachada'],
  gastronomia: ['comida', 'receita', 'gastronomia', 'cafe', 'restaurante', 'doce', 'prato', 'chef'],
  viagem: ['viagem', 'viajar', 'praia', 'trilha', 'montanha', 'turismo', 'ferias', 'hotel', 'destino'],
  design: ['design', 'ui', 'ux', 'layout', 'tipografia', 'marca', 'criativo', 'decoracao'],
  arte: ['arte', 'pintura', 'desenho', 'ilustracao', 'galeria', 'quadro', 'escultura', 'grafite'],
  tecnologia: ['tech', 'tecnologia', 'codigo', 'app', 'ia', 'computador', 'celular', 'gadget', 'dev'],
  entretenimento: ['humor', 'comedia', 'filme', 'serie', 'cinema', 'danca', 'meme', 'entretenimento'],
};

export function normalizeTextToken(raw?: string | null): string {
  return (raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function extractTopicSignals(post: Post): {
  categoryKey: string;
  tags: string[];
  topics: string[];
} {
  const categoryKey = normalizeTextToken(post.category);
  const combinedText = normalizeTextToken(
    `${post.caption || ''} ${post.audioTrack || ''} ${post.location || ''}`
  );
  const words = combinedText.split(/[^a-z0-9_]+/).filter((w) => w.length >= 2);
  const wordSet = new Set(words);

  const hashMatches = (post.caption || '').match(/#[\p{L}\p{N}_]{2,40}/gu) || [];
  const tags = hashMatches.map((h) => normalizeTextToken(h.slice(1))).filter(Boolean);

  const topics = new Set<string>();
  if (categoryKey) topics.add(categoryKey);

  for (const [topicKey, keywords] of Object.entries(TOPIC_KEYWORDS)) {
    if (categoryKey === topicKey) {
      topics.add(topicKey);
      continue;
    }
    for (const kw of keywords) {
      if (wordSet.has(kw) || tags.includes(kw)) {
        topics.add(topicKey);
        break;
      }
    }
  }

  return {
    categoryKey,
    tags,
    topics: Array.from(topics),
  };
}

export interface InterestProfile {
  categoryWeights: Record<string, number>;
  topicWeights: Record<string, number>;
  tagWeights: Record<string, number>;
  authorWeights: Record<string, number>;
  totalSignals: number;
  topTopicLabels: string[];
}

const TOPIC_DISPLAY_LABELS: Record<string, string> = {
  esporte: 'Esporte',
  musica: 'Música',
  fotografia: 'Fotografia',
  arquitetura: 'Arquitetura',
  gastronomia: 'Gastronomia',
  viagem: 'Viagem',
  design: 'Design',
  arte: 'Arte',
  tecnologia: 'Tecnologia',
  entretenimento: 'Entretenimento',
};

export function buildUserInterestProfile(
  posts: Post[],
  currentUser: Pick<UserProfile, 'id' | 'uid' | 'following'>
): InterestProfile {
  const myIds = new Set([currentUser.id, currentUser.uid || ''].filter(Boolean));
  const categoryWeights: Record<string, number> = {};
  const topicWeights: Record<string, number> = {};
  const tagWeights: Record<string, number> = {};
  const authorWeights: Record<string, number> = {};
  let totalSignals = 0;

  const addWeight = (
    target: Record<string, number>,
    key: string,
    delta: number
  ) => {
    if (!key || delta <= 0) return;
    target[key] = (target[key] || 0) + delta;
  };

  for (const post of posts) {
    let interactionWeight = 0;

    if (post.likes.some((id) => myIds.has(id))) {
      interactionWeight += 5;
    }
    if (post.savedBy.some((id) => myIds.has(id))) {
      interactionWeight += 7;
    }
    const userCommented = post.comments.some(
      (c) =>
        myIds.has(c.userId) ||
        c.replies.some((r) => myIds.has(r.userId))
    );
    if (userCommented) {
      interactionWeight += 4;
    }
    if (post.views && post.views.some((id) => myIds.has(id))) {
      interactionWeight += 1.5;
    }

    if (interactionWeight <= 0) continue;
    totalSignals += interactionWeight;

    const { categoryKey, tags, topics } = extractTopicSignals(post);
    addWeight(categoryWeights, categoryKey, interactionWeight);
    for (const topic of topics) {
      addWeight(topicWeights, topic, interactionWeight);
    }
    for (const tag of tags) {
      addWeight(tagWeights, tag, interactionWeight * 0.85);
    }
    if (post.authorId && !myIds.has(post.authorId)) {
      addWeight(authorWeights, post.authorId, interactionWeight * 0.6);
    }
  }

  for (const followedId of currentUser.following || []) {
    addWeight(authorWeights, followedId, 2);
  }

  const topTopicLabels = Object.entries(topicWeights)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([key]) => TOPIC_DISPLAY_LABELS[key] || key);

  return {
    categoryWeights,
    topicWeights,
    tagWeights,
    authorWeights,
    totalSignals,
    topTopicLabels,
  };
}

export function scorePostForUser(
  post: Post,
  profile: InterestProfile,
  boostedAuthorIds: Set<string>,
  nowMs = Date.now()
): number {
  const { categoryKey, tags, topics } = extractTopicSignals(post);

  let affinity = 0;
  if (categoryKey && profile.categoryWeights[categoryKey]) {
    affinity += profile.categoryWeights[categoryKey] * 1.6;
  }
  for (const topic of topics) {
    if (profile.topicWeights[topic]) {
      affinity += profile.topicWeights[topic] * 1.4;
    }
  }
  for (const tag of tags) {
    if (profile.tagWeights[tag]) {
      affinity += profile.tagWeights[tag] * 1.2;
    }
  }
  if (profile.authorWeights[post.authorId]) {
    affinity += profile.authorWeights[post.authorId];
  } else if (post.authorUid && profile.authorWeights[post.authorUid]) {
    affinity += profile.authorWeights[post.authorUid];
  }

  // Normalize strong affinity so high-interest topics (e.g. Esporte, Música) cleanly outrank unrelated posts
  const interestScore = affinity > 0 ? Math.min(80, Math.log1p(affinity) * 16) : 0;

  // Mild engagement signal + time freshness so new posts remain visible
  const engagement =
    post.likes.length * 0.6 +
    post.comments.length * 0.9 +
    (post.views?.length || 0) * 0.12;
  const engagementScore = Math.min(18, Math.log1p(engagement) * 4.5);

  const ageHours = Math.max(0, (nowMs - (post.createdAt || nowMs)) / 3_600_000);
  const recencyScore = 24 / (1 + ageHours / 36);

  const isBoosted =
    boostedAuthorIds.has(post.authorId) ||
    (post.authorUid ? boostedAuthorIds.has(post.authorUid) : false);
  const boostBonus = isBoosted ? 12 : 0;

  return interestScore + engagementScore + recencyScore + boostBonus;
}

export function rankPostsForUser(
  candidatePosts: Post[],
  allPosts: Post[],
  currentUser: Pick<UserProfile, 'id' | 'uid' | 'following'>,
  users: UserProfile[]
): { rankedPosts: Post[]; profile: InterestProfile } {
  const profile = buildUserInterestProfile(allPosts, currentUser);
  const boostedAuthorIds = new Set<string>();
  for (const u of users) {
    if (!u.boosted) continue;
    boostedAuthorIds.add(u.id);
    if (u.uid) boostedAuthorIds.add(u.uid);
  }

  const nowMs = Date.now();
  const scored = candidatePosts.map((post) => ({
    post,
    score: scorePostForUser(post, profile, boostedAuthorIds, nowMs),
  }));

  scored.sort((a, b) => {
    if (Math.abs(b.score - a.score) > 0.05) {
      return b.score - a.score;
    }
    return b.post.createdAt - a.post.createdAt;
  });

  return {
    rankedPosts: scored.map((s) => s.post),
    profile,
  };
}

export function haversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function formatDistanceLabel(km: number): string {
  if (!Number.isFinite(km) || km < 0) return '';
  if (km < 1) return `${Math.max(100, Math.round(km * 1000))} m`;
  if (km < 10) return `${km.toFixed(1).replace('.', ',')} km`;
  return `${Math.round(km)} km`;
}

export function loadStoredViewerGeo(): GeoCoords | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(VIEWER_GEO_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<GeoCoords>;
    if (
      typeof parsed.latitude === 'number' &&
      Number.isFinite(parsed.latitude) &&
      typeof parsed.longitude === 'number' &&
      Number.isFinite(parsed.longitude)
    ) {
      return {
        latitude: parsed.latitude,
        longitude: parsed.longitude,
        cityLabel: typeof parsed.cityLabel === 'string' ? parsed.cityLabel : undefined,
        updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : undefined,
      };
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

export function saveStoredViewerGeo(coords: GeoCoords): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(VIEWER_GEO_STORAGE_KEY, JSON.stringify(coords));
  } catch {
    // Ignore storage write errors
  }
}

export interface NearbyUserEntry {
  user: UserProfile;
  distanceKm: number | null;
  distanceLabel: string;
  cityMatch: boolean;
  latestReelId?: string;
}

export function findNearbyUsersForReels(params: {
  users: UserProfile[];
  reels: Post[];
  currentUser: UserProfile;
  viewerGeo: GeoCoords | null;
}): NearbyUserEntry[] {
  const { users, reels, currentUser, viewerGeo } = params;
  const myIds = new Set([currentUser.id, currentUser.uid || ''].filter(Boolean));
  const viewerCityNorm = normalizeTextToken(
    viewerGeo?.cityLabel || currentUser.location || ''
  );
  const viewerCityTokens = viewerCityNorm
    .split(/[\s,/-]+/)
    .filter((t) => t.length >= 3);

  const latestReelByAuthor = new Map<string, Post>();
  for (const r of reels) {
    if (!latestReelByAuthor.has(r.authorId)) {
      latestReelByAuthor.set(r.authorId, r);
    }
  }

  const entries: NearbyUserEntry[] = [];

  for (const user of users) {
    if (myIds.has(user.id) || (user.uid && myIds.has(user.uid))) continue;
    const userReel = latestReelByAuthor.get(user.id);
    const userLocText = (user.location || userReel?.location || '').trim();
    const userLat =
      typeof user.latitude === 'number'
        ? user.latitude
        : typeof userReel?.latitude === 'number'
        ? userReel.latitude
        : undefined;
    const userLng =
      typeof user.longitude === 'number'
        ? user.longitude
        : typeof userReel?.longitude === 'number'
        ? userReel.longitude
        : undefined;

    let distanceKm: number | null = null;
    if (
      viewerGeo &&
      typeof userLat === 'number' &&
      typeof userLng === 'number'
    ) {
      distanceKm = haversineDistanceKm(
        viewerGeo.latitude,
        viewerGeo.longitude,
        userLat,
        userLng
      );
    }

    const userLocNorm = normalizeTextToken(userLocText);
    const cityMatch = Boolean(
      viewerCityTokens.length > 0 &&
        userLocNorm &&
        viewerCityTokens.some((tok) => userLocNorm.includes(tok))
    );

    // Include users with distance <= 120 km, matching city, or any known location/recent reel creator
    if (distanceKm !== null || cityMatch || userLocText || userReel) {
      entries.push({
        user,
        distanceKm,
        distanceLabel:
          distanceKm !== null
            ? formatDistanceLabel(distanceKm)
            : userLocText || 'Na sua região',
        cityMatch,
        latestReelId: userReel?.id,
      });
    }
  }

  entries.sort((a, b) => {
    if (a.distanceKm !== null && b.distanceKm !== null) {
      return a.distanceKm - b.distanceKm;
    }
    if (a.distanceKm !== null) return -1;
    if (b.distanceKm !== null) return 1;
    if (a.cityMatch !== b.cityMatch) return a.cityMatch ? -1 : 1;
    if (Boolean(a.latestReelId) !== Boolean(b.latestReelId)) {
      return a.latestReelId ? -1 : 1;
    }
    return (b.user.lastActiveAtMs || 0) - (a.user.lastActiveAtMs || 0);
  });

  return entries.slice(0, 16);
}

export const ALL_POST_CATEGORIES: PostCategory[] = [
  'Fotografia',
  'Arquitetura',
  'Gastronomia',
  'Viagem',
  'Design',
  'Arte',
  'Esporte',
  'Música',
  'Tecnologia',
  'Entretenimento',
];
