import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  ADMIN_EMAIL,
  auth,
  FIREBASE_PROJECT_ID,
  googleProvider,
  isExclusiveAdminUser,
} from '../lib/firebase';
import {
  claimOrUpdateStaticAdminPasscode,
  getConfiguredStaticAdminEmail,
  hasCompletedStaticSetup,
  hasStaticAdminPasscode,
  markStaticSetupCompleted,
  readStaticAdminRecord,
  verifyStaticAdminPasscode,
} from '../utils/staticAdminAuth';
import {
  type BrowserSupabaseConfig,
  canonicalThreadIdForPair,
  clearBrowserSupabaseSession,
  deletePostFromSupabaseBrowser,
  deleteUserFromSupabaseBrowser,
  fetchDirectThreadsForUserFromSupabaseBrowser,
  fetchPublicPostsFromSupabaseBrowser,
  fetchPublicStoriesFromSupabaseBrowser,
  fetchPublicUserByUsernameFromSupabaseBrowser,
  fetchPublicUsersFromSupabaseBrowser,
  getBrowserSupabaseConfig,
  loginSupabaseFromBrowser,
  markThreadMessagesReadInSupabaseBrowser,
  reactToDirectMessageInSupabaseBrowser,
  setRuntimePublicSupabaseConfig,
  signupRealUserInSupabaseFromBrowser,
  syncUsersToSupabaseFromBrowser,
  updateDirectMessageDeletionInSupabaseBrowser,
  updateUserFlagsInSupabaseBrowser,
  updateUserProfileInSupabaseBrowser,
  upsertDirectMessageToSupabaseBrowser,
  upsertPostToSupabaseBrowser,
  upsertStoryToSupabaseBrowser,
} from '../lib/supabaseClient';
import {
  adminDeleteUserInCloud,
  adminUpdateProfileFlagsInCloud,
  clearNotificationsInCloud,
  createInviteInCloud,
  createNotificationInCloud,
  createPostInCloud,
  createStoryInCloud,
  deletePostInCloud,
  ensureAdminDocIfMatched,
  fetchAllProfilesFromCloud,
  fetchProfileByUsernameFromCloud,
  fetchUserProfileAndMediaFromCloud,
  markNotificationsReadInCloud,
  migrateDemoDataToCloud,
  sendCallSignalInCloud,
  subscribeToCallSignalsInCloud,
  subscribeToCloudState,
  syncSiteMetaToCloud,
  toggleNotificationReadInCloud,
  updatePostInteractionInCloud,
  updateProfileFollowersInCloud,
  updateStoryInteractionInCloud,
  updateUserPresenceInCloud,
  upsertOwnProfileInCloud,
  upsertThreadInCloud,
} from '../lib/firestoreSync';
import {
  lookupCachedProfileInstant,
  readAllCachedProfilesIDB,
  readCachedProfilesSync,
  removeCachedProfile,
  upsertCachedProfiles,
} from '../lib/userProfileCache';
import {
  applyLowLatencyCallTuning,
  connectRealtimeSocket,
  createCallPeerConnection,
  getLowLatencyMediaConstraints,
  optimizeSdpForLowLatency,
  preferLowLatencyVideoCodecs,
  preloadCallIceServers,
  type RealtimeSocketHandle,
  startCallAdaptiveController,
  startCallRingtone,
  stopCallRingtone,
  tagMediaStreamLowLatencyHints,
} from '../lib/realtimeCalls';
import {
  DEFAULT_WEB_PUSH_PREFERENCES,
  fetchServerPushConfig,
  getWebPushPermission,
  isFcmMessagingSupported,
  loadStoredWebPushMeta,
  loadWebPushPreferences,
  registerFcmWebPush,
  saveWebPushPreferences,
  subscribeForegroundFcmMessages,
  triggerServerWebPush,
  unregisterFcmWebPush,
  type WebPushPermission,
} from '../lib/webPush';
import {
  clearCapturedGoogleOAuthAccessToken,
  extractGoogleOAuthTokenFromCredentialResult,
} from '../lib/fcmDiagnostics';
import {
  isNotificationSoundEnabled,
  playNotificationSound,
  setNotificationSoundEnabled as persistNotificationSoundEnabled,
  unlockNotificationAudio,
} from '../lib/notificationSounds';
import {
  getBirthdayReminderKey,
  getUpcomingFollowedBirthdays,
  loadSeenBirthdayKeys,
  sanitizeBirthDate,
} from '../utils/birthday';
import {
  ActiveCallSession,
  CallNetworkStats,
  CallQualityMode,
  CallSignalPayload,
  CallType,
  ContentModerationConfig,
  DirectThread,
  InviteRecord,
  NavSection,
  NotificationItem,
  Post,
  PostCategory,
  SiteFeaturesConfig,
  SiteMeta,
  StoryItem,
  TextPostStyle,
  UserProfile,
  VideoRulesConfig,
  WebPushPreferences,
} from '../types';
import {
  DEFAULT_CONTENT_MODERATION,
  moderateSubmission,
  normalizeContentModeration,
} from '../utils/contentModeration';
import {
  compareSemver,
  DEFAULT_STORY_VIDEO_RULES_CONST,
  LUMINA_260_ANNOUNCEMENT_BANNER,
  LUMINA_260_RELEASE_NOTES,
  LUMINA_CURRENT_RELEASE_VERSION,
  mergeSiteMetaPreservingFields,
  normalizeStoryVideoRules,
  shouldAcceptSiteMeta,
} from '../utils/siteVersion';
import {
  checkSiteUpdateChannel,
  getConfiguredUpdateChannelUrl,
  UpdateChannelCheckResult,
} from '../utils/updateChannel';
import {
  SEED_NOTIFICATIONS,
  SEED_POSTS,
  SEED_STORIES,
  SEED_THREADS,
  SEED_USERS,
} from '../data/seed';

interface PersistedState {
  currentUserId: string;
  isAuthenticated?: boolean;
  users: UserProfile[];
  posts: Post[];
  stories: StoryItem[];
  threads: DirectThread[];
  notifications: NotificationItem[];
  recentSearches: string[];
  theme: 'light' | 'dark';
}

export interface PendingInviteMeta {
  code: string;
  email?: string;
  invitedName?: string;
  grantVerified?: boolean;
  expiresAt?: number;
}

const STORAGE_KEY = 'lumina_social_v1';
const INVITES_KEY = 'lumina_invites_v1';
const CREDENTIALS_KEY = 'lumina_user_credentials_v1';
const ADMIN_USER_FLAGS_KEY = 'lumina_admin_user_flags_v1';
const DELETED_USERS_TOMBSTONE_KEY = 'lumina_deleted_users_v1';
const THREAD_READ_WATERMARK_KEY = 'lumina_thread_read_v1';
const NOTIF_READ_IDS_KEY = 'lumina_notif_read_ids_v1';
const NOTIF_UNREAD_OVERRIDE_KEY = 'lumina_notif_unread_override_v1';
const NOTIF_CLEARED_IDS_KEY = 'lumina_notif_cleared_ids_v1';
const NOTIF_CLEARED_BEFORE_KEY = 'lumina_notif_cleared_before_v1';
const VIEWER_DEVICE_ID_KEY = 'lumina_viewer_device_id_v1';
const CHAT_PREFS_KEY = 'lumina_chat_prefs_v1';
const REALTIME_CHANNEL = 'lumina_realtime_sync_v1';
const PRESENCE_STALE_MS = 120_000;

interface DeletedUsersTombstone {
  ids: string[];
  handles: string[];
}

function loadDeletedUserTombstones(): DeletedUsersTombstone {
  try {
    const raw = localStorage.getItem(DELETED_USERS_TOMBSTONE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DeletedUsersTombstone>;
      return {
        ids: Array.isArray(parsed?.ids)
          ? parsed.ids.filter((v): v is string => typeof v === 'string').slice(-500)
          : [],
        handles: Array.isArray(parsed?.handles)
          ? parsed.handles
              .filter((v): v is string => typeof v === 'string')
              .map((h) => h.trim().toLowerCase().replace(/^@/, ''))
              .filter(Boolean)
              .slice(-500)
          : [],
      };
    }
  } catch {
    // Ignore storage read errors
  }
  return { ids: [], handles: [] };
}

function saveDeletedUserTombstones(tombstones: DeletedUsersTombstone): void {
  try {
    localStorage.setItem(
      DELETED_USERS_TOMBSTONE_KEY,
      JSON.stringify({
        ids: Array.from(new Set(tombstones.ids)).slice(-500),
        handles: Array.from(new Set(tombstones.handles)).slice(-500),
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

function recordDeletedUserTombstones(
  ids: string[],
  handles: string[]
): DeletedUsersTombstone {
  const prev = loadDeletedUserTombstones();
  const next: DeletedUsersTombstone = {
    ids: Array.from(new Set([...prev.ids, ...ids.filter(Boolean)])).slice(-500),
    handles: Array.from(
      new Set([
        ...prev.handles,
        ...handles
          .map((h) => h.trim().toLowerCase().replace(/^@/, ''))
          .filter(Boolean),
      ])
    ).slice(-500),
  };
  saveDeletedUserTombstones(next);
  return next;
}

function isUserTombstoned(
  user: Partial<UserProfile>,
  tombstones: DeletedUsersTombstone
): boolean {
  if (!user) return false;
  if (user.id && tombstones.ids.includes(user.id)) return true;
  if (user.uid && tombstones.ids.includes(user.uid)) return true;
  const cleanHandle =
    typeof user.username === 'string'
      ? user.username.trim().toLowerCase().replace(/^@/, '')
      : '';
  if (cleanHandle && !user.isDemoSeed && tombstones.handles.includes(cleanHandle)) {
    return true;
  }
  return false;
}

export function isUserEffectivelyOnline(
  user?: Partial<UserProfile> | null,
  currentUserId?: string
): boolean {
  if (!user || user.restricted) return false;
  if (currentUserId && user.id === currentUserId) return true;
  if (user.isOnline !== true) return false;
  if (typeof user.lastActiveAtMs === 'number' && user.lastActiveAtMs > 0) {
    return Date.now() - user.lastActiveAtMs <= PRESENCE_STALE_MS;
  }
  return true;
}

interface ChatPrefsStore {
  blockedByUser: Record<string, string[]>;
  mutedByUser: Record<string, string[]>;
  pinnedByUser: Record<string, string[]>;
}

function loadChatPrefs(): ChatPrefsStore {
  try {
    const raw = localStorage.getItem(CHAT_PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ChatPrefsStore>;
      if (parsed && typeof parsed === 'object') {
        return {
          blockedByUser:
            parsed.blockedByUser && typeof parsed.blockedByUser === 'object'
              ? parsed.blockedByUser
              : {},
          mutedByUser:
            parsed.mutedByUser && typeof parsed.mutedByUser === 'object'
              ? parsed.mutedByUser
              : {},
          pinnedByUser:
            parsed.pinnedByUser && typeof parsed.pinnedByUser === 'object'
              ? parsed.pinnedByUser
              : {},
        };
      }
    }
  } catch {
    // Ignore storage read error
  }
  return { blockedByUser: {}, mutedByUser: {}, pinnedByUser: {} };
}

function saveChatPrefs(prefs: ChatPrefsStore): void {
  try {
    localStorage.setItem(CHAT_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota error
  }
}

function loadThreadReadWatermarks(): Record<string, number> {
  try {
    const raw = localStorage.getItem(THREAD_READ_WATERMARK_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, number>;
      }
    }
  } catch {
    // Ignore storage read error
  }
  return {};
}

function saveThreadReadWatermarks(map: Record<string, number>): void {
  try {
    localStorage.setItem(THREAD_READ_WATERMARK_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota error
  }
}

function loadReadNotifIds(): Set<string> {
  try {
    const raw = localStorage.getItem(NOTIF_READ_IDS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return new Set(parsed.filter((v): v is string => typeof v === 'string').slice(-400));
      }
    }
  } catch {
    // Ignore storage read error
  }
  return new Set();
}

function saveReadNotifIds(ids: Set<string>): void {
  try {
    localStorage.setItem(NOTIF_READ_IDS_KEY, JSON.stringify(Array.from(ids).slice(-400)));
  } catch {
    // Ignore storage quota error
  }
}

function loadUnreadOverrideNotifIds(): Set<string> {
  try {
    const raw = localStorage.getItem(NOTIF_UNREAD_OVERRIDE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return new Set(parsed.filter((v): v is string => typeof v === 'string').slice(-400));
      }
    }
  } catch {
    // Ignore storage read error
  }
  return new Set();
}

function saveUnreadOverrideNotifIds(ids: Set<string>): void {
  try {
    localStorage.setItem(NOTIF_UNREAD_OVERRIDE_KEY, JSON.stringify(Array.from(ids).slice(-400)));
  } catch {
    // Ignore storage quota error
  }
}

function loadClearedNotifIds(): Set<string> {
  try {
    const raw = localStorage.getItem(NOTIF_CLEARED_IDS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return new Set(parsed.filter((v): v is string => typeof v === 'string').slice(-1000));
      }
    }
  } catch {
    // Ignore storage read error
  }
  return new Set();
}

function saveClearedNotifIds(ids: Set<string>): void {
  try {
    localStorage.setItem(NOTIF_CLEARED_IDS_KEY, JSON.stringify(Array.from(ids).slice(-1000)));
  } catch {
    // Ignore storage quota error
  }
}

function loadClearedNotifBefore(): Record<string, number> {
  try {
    const raw = localStorage.getItem(NOTIF_CLEARED_BEFORE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, number>;
      }
    }
  } catch {
    // Ignore storage read error
  }
  return {};
}

function saveClearedNotifBefore(map: Record<string, number>): void {
  try {
    localStorage.setItem(NOTIF_CLEARED_BEFORE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota error
  }
}

function getOrCreateViewerDeviceId(): string {
  try {
    const existing = localStorage.getItem(VIEWER_DEVICE_ID_KEY);
    if (existing && existing.trim()) return existing.trim();
    const created = `anon_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    localStorage.setItem(VIEWER_DEVICE_ID_KEY, created);
    return created;
  } catch {
    return `anon_${Date.now().toString(36)}`;
  }
}

function mergeNotificationsSmart(
  localList: NotificationItem[],
  remoteList: NotificationItem[],
  readIds: Set<string>,
  unreadOverrideIds?: Set<string>,
  clearedIds?: Set<string>,
  clearedBeforeByUser?: Record<string, number>
): NotificationItem[] {
  const isCleared = (item: NotificationItem): boolean => {
    if (!item?.id) return true;
    if (clearedIds?.has(item.id)) return true;
    const cutoff = clearedBeforeByUser?.[item.recipientId] || 0;
    if (cutoff > 0 && item.createdAt <= cutoff) return true;
    return false;
  };
  const map = new Map<string, NotificationItem>();
  for (const item of localList) {
    if (isCleared(item)) continue;
    if (unreadOverrideIds?.has(item.id)) {
      map.set(item.id, { ...item, read: false });
    } else {
      map.set(item.id, readIds.has(item.id) && !item.read ? { ...item, read: true } : item);
    }
  }
  for (const item of remoteList) {
    if (isCleared(item)) continue;
    const prev = map.get(item.id);
    const forcedUnread = Boolean(unreadOverrideIds?.has(item.id));
    const isRead = forcedUnread
      ? false
      : Boolean(prev?.read || item.read || readIds.has(item.id));
    map.set(item.id, prev ? { ...prev, ...item, read: isRead } : { ...item, read: isRead });
  }
  return Array.from(map.values())
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 250);
}

function extractMentionedUsers(
  text: string,
  users: UserProfile[],
  excludeIds: string[]
): UserProfile[] {
  if (!text) return [];
  const matches = text.match(/(?:^|[\s(])@([a-z0-9._]{2,32})/gi);
  if (!matches) return [];
  const excluded = new Set(excludeIds.filter(Boolean));
  const seenIds = new Set<string>();
  const mentioned: UserProfile[] = [];
  for (const raw of matches) {
    const handle = raw.replace(/^[\s(]*@/, '').trim().toLowerCase();
    if (!handle) continue;
    const candidates = users.filter((u) => u.username.trim().toLowerCase() === handle);
    const target = candidates.find((u) => !u.isDemoSeed) || candidates[0];
    if (!target) continue;
    if (excluded.has(target.id) || (target.uid && excluded.has(target.uid))) continue;
    if (seenIds.has(target.id)) continue;
    seenIds.add(target.id);
    mentioned.push(target);
  }
  return mentioned;
}

interface AdminUserFlagOverride {
  id?: string;
  username?: string;
  verified?: boolean;
  boosted?: boolean;
  restricted?: boolean;
  updatedAt: number;
  expiresAt?: number;
}

type AdminUserFlagOverrideMap = Record<string, AdminUserFlagOverride>;

function loadLocalAdminUserFlags(): AdminUserFlagOverrideMap {
  try {
    const raw = localStorage.getItem(ADMIN_USER_FLAGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as AdminUserFlagOverrideMap;
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return {};
}

function saveLocalAdminUserFlags(flags: AdminUserFlagOverrideMap): void {
  try {
    localStorage.setItem(ADMIN_USER_FLAGS_KEY, JSON.stringify(flags));
  } catch {
    // Ignore storage write errors
  }
}

interface LocalUserCredential {
  userId: string;
  username: string;
  email?: string;
  salt: string;
  hash: string;
  createdAt: number;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.length % 2 === 0 ? hex : `0${hex}`;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16) || 0;
  }
  return out;
}

function generateSaltHex(): string {
  const buf = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(buf);
  } else {
    for (let i = 0; i < buf.length; i++) {
      buf[i] = Math.floor(Math.random() * 256);
    }
  }
  return bytesToHex(buf);
}

async function derivePasswordHash(password: string, saltHex: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      enc.encode(password),
      'PBKDF2',
      false,
      ['deriveBits']
    );
    const bits = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: hexToBytes(saltHex) as BufferSource,
        iterations: 100_000,
        hash: 'SHA-256',
      },
      keyMaterial,
      256
    );
    return `pbkdf2:${bytesToHex(new Uint8Array(bits))}`;
  }
  // Fallback only if subtle crypto is unavailable in a non-secure context
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  const input = `${saltHex}:${password}`;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return `fb:${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function loadLocalCredentials(): LocalUserCredential[] {
  try {
    const raw = localStorage.getItem(CREDENTIALS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Ignore storage read errors
  }
  return [];
}

function saveLocalCredentials(records: LocalUserCredential[]): void {
  try {
    localStorage.setItem(CREDENTIALS_KEY, JSON.stringify(records));
  } catch {
    // Ignore storage quota errors
  }
}

export const DEFAULT_VIDEO_RULES: VideoRulesConfig = {
  maxVideoSizeMB: 50,
  maxReelDurationSec: 90,
  allowVideoReels: true,
};

export const DEFAULT_SITE_FEATURES: SiteFeaturesConfig = {
  showSuggestions: true,
  enableTextPosts: true,
  enableStoryMusic: true,
  enableStoryTemplates: true,
  enableCalls: true,
  showVersionBadge: true,
};

function normalizeSiteFeatures(raw?: Partial<SiteFeaturesConfig>): SiteFeaturesConfig {
  return {
    showSuggestions: raw?.showSuggestions !== false,
    enableTextPosts: raw?.enableTextPosts !== false,
    enableStoryMusic: raw?.enableStoryMusic !== false,
    enableStoryTemplates: raw?.enableStoryTemplates !== false,
    enableCalls: raw?.enableCalls !== false,
    showVersionBadge: raw?.showVersionBadge !== false,
  };
}

const DEFAULT_SITE_META: SiteMeta = {
  version: LUMINA_CURRENT_RELEASE_VERSION,
  channel: 'stable',
  releaseNotes: LUMINA_260_RELEASE_NOTES,
  updatedAt: 0,
  announcementBanner: LUMINA_260_ANNOUNCEMENT_BANNER,
  maintenanceMode: false,
  realUsersOnly: true,
  videoRules: DEFAULT_VIDEO_RULES,
  storyVideoRules: { ...DEFAULT_STORY_VIDEO_RULES_CONST },
  features: DEFAULT_SITE_FEATURES,
  contentModeration: { ...DEFAULT_CONTENT_MODERATION },
  fcmVapidKey: '',
};

function decodeInviteMeta(rawMeta: string | null): PendingInviteMeta | null {
  if (!rawMeta) return null;
  try {
    const base64 = rawMeta.replace(/-/g, '+').replace(/_/g, '/');
    const pad = base64.length % 4 === 0 ? '' : '='.repeat(4 - (base64.length % 4));
    const binary = atob(base64 + pad);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const json = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(json) as PendingInviteMeta;
    if (parsed && typeof parsed.code === 'string') {
      return parsed;
    }
  } catch {
    // Ignore malformed invite token metadata
  }
  return null;
}

export function encodeInviteMeta(meta: PendingInviteMeta): string {
  const json = JSON.stringify(meta);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function loadInitialInvites(): InviteRecord[] {
  try {
    const raw = localStorage.getItem(INVITES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Ignore storage error
  }
  return [];
}

const OFFLINE_FEED_CACHE_NAME = 'lumina-feed-snapshot-v1';
const OFFLINE_FEED_CACHE_URL = '/__lumina_offline_feed__.json';

async function writeFeedCacheSnapshot(snapshot: PersistedState): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) return;
  try {
    const cache = await window.caches.open(OFFLINE_FEED_CACHE_NAME);
    const payload = JSON.stringify({
      users: snapshot.users.slice(0, 120),
      posts: snapshot.posts.slice(0, 120),
      stories: snapshot.stories.slice(0, 60),
      cachedAt: Date.now(),
    });
    await cache.put(
      OFFLINE_FEED_CACHE_URL,
      new Response(payload, {
        headers: { 'Content-Type': 'application/json' },
      })
    );
  } catch {
    // Ignore Cache Storage quota errors
  }
}

async function readFeedCacheSnapshot(): Promise<{
  users?: UserProfile[];
  posts?: Post[];
  stories?: StoryItem[];
} | null> {
  if (typeof window === 'undefined' || !('caches' in window)) return null;
  try {
    const cache = await window.caches.open(OFFLINE_FEED_CACHE_NAME);
    const res = await cache.match(OFFLINE_FEED_CACHE_URL);
    if (!res) return null;
    const parsed = (await res.json()) as {
      users?: UserProfile[];
      posts?: Post[];
      stories?: StoryItem[];
    };
    return parsed && (Array.isArray(parsed.posts) || Array.isArray(parsed.users)) ? parsed : null;
  } catch {
    return null;
  }
}

function loadInitialState(): PersistedState {
  const tombstones = loadDeletedUserTombstones();
  const deletedIdSet = new Set(tombstones.ids);
  const cachedRealUsers = readCachedProfilesSync().filter(
    (u) => !isUserTombstoned(u, tombstones)
  );
  const clearedNotifIds = loadClearedNotifIds();
  const clearedNotifBefore = loadClearedNotifBefore();
  const isNotifClearedInitial = (n: NotificationItem): boolean => {
    if (!n?.id) return true;
    if (clearedNotifIds.has(n.id)) return true;
    const cutoff = clearedNotifBefore[n.recipientId] || 0;
    return cutoff > 0 && n.createdAt <= cutoff;
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as PersistedState;
      if (parsed && Array.isArray(parsed.users) && Array.isArray(parsed.posts)) {
        const mappedUsers = parsed.users
          .map((u) => {
            const seedMatch = SEED_USERS.find((s) => s.id === u.id);
            return {
              ...u,
              isOnline: u.isOnline !== undefined ? u.isOnline : seedMatch?.isOnline ?? false,
              coverUrl: u.coverUrl || seedMatch?.coverUrl,
              isDemoSeed: seedMatch
                ? seedMatch.isDemoSeed
                : u.isDemoSeed !== undefined
                ? u.isDemoSeed
                : false,
            };
          })
          .filter((u) => !isUserTombstoned(u, tombstones));
        const mergedUsers =
          cachedRealUsers.length > 0
            ? mergeUsersSmart(mappedUsers, cachedRealUsers)
            : mappedUsers;
        const current = mergedUsers.find((u) => u.id === parsed.currentUserId);
        const canRestoreAuth =
          parsed.isAuthenticated === true && Boolean(current && !current.isDemoSeed);
        return {
          ...parsed,
          isAuthenticated: canRestoreAuth,
          users: mergedUsers,
          posts: parsed.posts.filter(
            (p) =>
              !deletedIdSet.has(p.authorId) &&
              !(p.authorUid && deletedIdSet.has(p.authorUid))
          ),
          stories: Array.isArray(parsed.stories)
            ? parsed.stories.filter(
                (s) =>
                  !deletedIdSet.has(s.authorId) &&
                  !(s.authorUid && deletedIdSet.has(s.authorUid))
              )
            : SEED_STORIES,
          notifications: Array.isArray(parsed.notifications)
            ? parsed.notifications.filter((n) => !isNotifClearedInitial(n))
            : SEED_NOTIFICATIONS.filter((n) => !isNotifClearedInitial(n)),
        };
      }
    }
  } catch {
    // Fallback to seed + persistent real user cache
  }
  return {
    currentUserId: 'user_daniel',
    isAuthenticated: false,
    users:
      cachedRealUsers.length > 0
        ? mergeUsersSmart(SEED_USERS, cachedRealUsers)
        : SEED_USERS,
    posts: SEED_POSTS,
    stories: SEED_STORIES,
    threads: SEED_THREADS,
    notifications: SEED_NOTIFICATIONS.filter((n) => !isNotifClearedInitial(n)),
    recentSearches: ['arquitetura', 'clara.lentes', '35mm'],
    theme: 'light',
  };
}

interface SocialContextValue {
  currentUser: UserProfile;
  users: UserProfile[];
  allUsers: UserProfile[];
  posts: Post[];
  allPosts: Post[];
  stories: StoryItem[];
  threads: DirectThread[];
  notifications: NotificationItem[];
  recentSearches: string[];
  theme: 'light' | 'dark';
  activeNav: NavSection;
  viewingProfileId: string | null;
  pendingProfileSlug: string | null;
  setPendingProfileSlug: (slug: string | null) => void;
  profileLookupLoading: boolean;
  profileMediaLoading: boolean;
  exploreQuery: string;
  selectedPostId: string | null;
  activeStoryAuthorId: string | null;
  isCreateOpen: boolean;
  sharePostId: string | null;
  toastMessage: string | null;
  siteMeta: SiteMeta;
  setSiteMeta: (meta: SiteMeta) => void;
  refreshSiteMeta: () => Promise<void>;
  availableSiteUpdate: UpdateChannelCheckResult | null;
  setAvailableSiteUpdate: React.Dispatch<React.SetStateAction<UpdateChannelCheckResult | null>>;
  siteUpdateDismissedVersion: string | null;
  dismissSiteUpdateNotice: (version: string) => void;
  adminRequestedTab: 'users' | 'invites' | 'integrations' | 'updates' | 'wordpress' | null;
  setAdminRequestedTab: React.Dispatch<
    React.SetStateAction<'users' | 'invites' | 'integrations' | 'updates' | 'wordpress' | null>
  >;
  refreshPublicUsersFromSupabase: () => Promise<UserProfile[]>;
  mergeExternalUsers: (incoming: UserProfile[]) => void;
  demoMigrationStatus: {
    running: boolean;
    lastResult: {
      profilesMigrated: number;
      postsMigrated: number;
      storiesMigrated: number;
      skipped: number;
    } | null;
    error: string | null;
  };
  migrateDemoToFirestore: () => Promise<{
    profilesMigrated: number;
    postsMigrated: number;
    storiesMigrated: number;
    skipped: number;
  }>;

  invites: InviteRecord[];
  setInvites: React.Dispatch<React.SetStateAction<InviteRecord[]>>;
  pendingInviteCode: string | null;
  setPendingInviteCode: (code: string | null) => void;
  pendingInviteMeta: PendingInviteMeta | null;
  isInviteModalOpen: boolean;
  setIsInviteModalOpen: (open: boolean) => void;
  inviteModalMode: 'register' | 'login';
  openAuthModal: (mode: 'register' | 'login') => void;
  isAuthenticated: boolean;
  guestBrowsing: boolean;
  setGuestBrowsing: (guest: boolean) => void;
  firebaseUser: FirebaseUser | null;
  cloudConnected: boolean;
  isExclusiveAdmin: boolean;
  configuredAdminEmail: string;
  setupState: {
    checking: boolean;
    setupRequired: boolean;
    serverAvailable: boolean;
  };
  refreshSetupStatus: () => Promise<void>;
  completeInitialSetup: (payload: {
    displayName: string;
    username: string;
    email: string;
    password: string;
    bio?: string;
    avatarUrl?: string;
    realUsersOnly?: boolean;
    openAdminAfter?: boolean;
  }) => Promise<{ ok: boolean; error?: string }>;
  adminMemoryToken: string | null;
  setAdminMemoryToken: React.Dispatch<React.SetStateAction<string | null>>;
  activateAdminProfileSession: (token: string, profileOverride?: Partial<UserProfile>) => void;
  loginWithGoogle: () => Promise<{ ok: boolean; error?: string }>;
  loginWithGoogleRedirect: (target?: 'feed' | 'admin') => Promise<{ ok: boolean; error?: string }>;
  logout: () => void;
  hasPasswordForCurrentUser: boolean;
  hasPasswordForUser: (userId: string) => boolean;
  changePassword: (payload: {
    currentPassword?: string;
    newPassword: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  createInvite: (payload: {
    email: string;
    invitedName?: string;
    grantVerified?: boolean;
    expiresInDays?: number;
  }) => InviteRecord;
  revokeInvite: (inviteId: string) => void;
  registerWithInvite: (payload: {
    code: string;
    username: string;
    displayName: string;
    email: string;
    password: string;
    bio: string;
    birthDate?: string;
    avatarUrl?: string;
    coverUrl?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  registerRealUser: (payload: {
    username: string;
    displayName: string;
    email: string;
    password: string;
    bio: string;
    birthDate?: string;
    inviteCode?: string;
    avatarUrl?: string;
    coverUrl?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  loginWithCredentials: (
    identifier: string,
    password: string
  ) => Promise<{ ok: boolean; error?: string }>;
  purgeDemoUsers: () => void;

  pendingChatUserId: string | null;
  setPendingChatUserId: (userId: string | null) => void;
  openChatWithUser: (userId: string) => void;

  setActiveNav: (nav: NavSection) => void;
  openProfile: (userId: string) => void;
  openHashtagInExplore: (tag: string) => void;
  setExploreQuery: (q: string) => void;
  setSelectedPostId: (id: string | null) => void;
  setActiveStoryAuthorId: (id: string | null) => void;
  setIsCreateOpen: (open: boolean) => void;
  setSharePostId: (postId: string | null) => void;
  toggleTheme: () => void;
  showToast: (msg: string) => void;

  switchUser: (userId: string) => void;
  createAccount: (data: {
    username: string;
    displayName: string;
    bio: string;
    birthDate?: string;
    email?: string;
    avatarUrl?: string;
    coverUrl?: string;
  }) => void;
  updateProfile: (
    updates: Partial<
      Pick<
        UserProfile,
        | 'displayName'
        | 'username'
        | 'bio'
        | 'website'
        | 'birthDate'
        | 'location'
        | 'latitude'
        | 'longitude'
        | 'avatarUrl'
        | 'coverUrl'
        | 'email'
      >
    >
  ) => void;

  toggleFollow: (targetUserId: string) => void;
  toggleLikePost: (postId: string) => void;
  pendingLikePostIds: string[];
  toggleSavePost: (postId: string) => void;
  addComment: (
    postId: string,
    text: string,
    parentCommentId?: string,
    replyTarget?: { userId?: string; username?: string }
  ) => boolean;
  editComment: (postId: string, commentId: string, text: string) => boolean;
  deleteComment: (postId: string, commentId: string) => void;
  editReply: (postId: string, commentId: string, replyId: string, text: string) => boolean;
  deleteReply: (postId: string, commentId: string, replyId: string) => void;
  toggleLikeComment: (postId: string, commentId: string) => void;
  deletePost: (postId: string) => void;
  recordReelView: (postId: string) => void;

  publishPost: (payload: {
    mediaUrls: string[];
    mediaAssets?: {
      url: string;
      mediaType?: 'image' | 'video';
      durationSec?: number;
      filterCss?: string;
    }[];
    postType?: 'media' | 'text';
    textStyle?: TextPostStyle;
    caption: string;
    location?: string;
    latitude?: number;
    longitude?: number;
    category: PostCategory;
    aspectRatio: '1:1' | '4:5' | '16:9' | '9:16';
    isReel?: boolean;
    audioTrack?: string;
    sensitiveContent?: boolean;
  }) => boolean;

  publishStory: (payload: {
    mediaUrl: string;
    mediaType?: 'image' | 'video';
    durationSec?: number;
    caption?: string;
    location?: string;
    storyType?: 'media' | 'text';
    templateId?: string;
    templateBg?: string;
    templateTextColor?: string;
    musicUrl?: string;
    musicTitle?: string;
    sensitiveContent?: boolean;
  }) => boolean;
  markStoryViewed: (storyId: string) => void;
  reactToStory: (storyId: string, emoji: string) => void;

  sendMessage: (
    recipientId: string,
    text: string,
    options?: {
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
      isCallLog?: boolean;
      callType?: CallType;
      callStatus?: 'completed' | 'missed' | 'rejected';
      callDurationSec?: number;
    }
  ) => void;
  retrySendMessage: (threadId: string, messageId: string) => void;
  markThreadRead: (threadId: string) => void;
  reactToMessage: (threadId: string, messageId: string, emoji: string) => void;
  deleteMessage: (threadId: string, messageId: string, scope: 'me' | 'everyone') => void;
  typingByUserId: Record<string, number>;
  setTypingStatus: (recipientId: string, isTyping: boolean, threadId?: string) => void;

  // Chat advanced options & blocking
  blockedUserIds: string[];
  mutedThreadIds: string[];
  pinnedThreadIds: string[];
  isUserBlocked: (userId: string) => boolean;
  blockUser: (userId: string) => void;
  unblockUser: (userId: string) => void;
  toggleMuteThread: (threadId: string) => void;
  togglePinThread: (threadId: string) => void;
  clearThreadMessages: (threadId: string) => void;
  deleteThread: (threadId: string) => void;

  // Real-time WebRTC audio & video calls
  activeCall: ActiveCallSession | null;
  localCallStream: MediaStream | null;
  remoteCallStream: MediaStream | null;
  isCallMicMuted: boolean;
  isCallCameraOff: boolean;
  callFacingMode: 'user' | 'environment';
  callQualityMode: CallQualityMode;
  callNetworkStats: CallNetworkStats | null;
  startCall: (peerId: string, callType: CallType) => Promise<void>;
  acceptIncomingCall: () => Promise<void>;
  rejectIncomingCall: () => void;
  endActiveCall: (reasonStatus?: 'completed' | 'missed' | 'rejected') => void;
  toggleCallMic: () => void;
  toggleCallCamera: () => Promise<void>;
  switchCallCamera: () => Promise<void>;
  toggleMinimizeCall: () => void;
  setCallQualityMode: (mode: CallQualityMode) => Promise<void>;

  markNotificationsRead: () => void;
  toggleNotificationRead: (notifId: string, forceRead?: boolean) => void;
  clearNotifications: () => void;
  notificationSoundEnabled: boolean;
  toggleNotificationSound: () => void;
  testNotificationSound: () => void;
  addRecentSearch: (term: string) => void;
  clearRecentSearches: () => void;
  resetDemoData: () => void;

  toggleRestrictUser: (userId: string, tokenOverride?: string | null) => void;
  toggleBoostUser: (userId: string, tokenOverride?: string | null) => void;
  toggleVerifyUser: (userId: string, tokenOverride?: string | null) => void;
  deleteUserByAdmin: (userId: string, tokenOverride?: string | null) => Promise<boolean>;

  webPushState: {
    supported: boolean;
    permission: WebPushPermission;
    enabled: boolean;
    loading: boolean;
    vapidConfigured: boolean;
    serverSenderReady: boolean;
    preferences: WebPushPreferences;
    error: string | null;
    diagnosticCode?: string | null;
    diagnosticDetails?: string | null;
  };
  enableWebPush: () => Promise<{ ok: boolean; error?: string }>;
  disableWebPush: () => Promise<void>;
  updateWebPushPreferences: (prefs: Partial<WebPushPreferences>) => Promise<void>;
  sendTestWebPush: () => Promise<{ ok: boolean; error?: string }>;
  handlePushNavigationUrl: (rawUrl: string) => void;

  getUserById: (id: string) => UserProfile | undefined;
}

const SocialContext = createContext<SocialContextValue | null>(null);

function normalizeVideoRules(raw?: Partial<VideoRulesConfig>): VideoRulesConfig {
  return {
    maxVideoSizeMB:
      typeof raw?.maxVideoSizeMB === 'number' && raw.maxVideoSizeMB > 0
        ? Math.min(250, Math.max(1, raw.maxVideoSizeMB))
        : DEFAULT_VIDEO_RULES.maxVideoSizeMB,
    maxReelDurationSec:
      typeof raw?.maxReelDurationSec === 'number' && raw.maxReelDurationSec > 0
        ? Math.min(300, Math.max(5, raw.maxReelDurationSec))
        : DEFAULT_VIDEO_RULES.maxReelDurationSec,
    allowVideoReels:
      typeof raw?.allowVideoReels === 'boolean'
        ? raw.allowVideoReels
        : DEFAULT_VIDEO_RULES.allowVideoReels,
  };
}

function extractInitialProfileParam(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const rawQuery =
    params.get('perfil') ||
    params.get('profile') ||
    params.get('u') ||
    params.get('user') ||
    '';
  const cleanQuery = rawQuery.trim().replace(/^@/, '').toLowerCase();
  if (cleanQuery.length >= 2) return cleanQuery.slice(0, 64);

  const pathMatch = window.location.pathname.match(/^\/(?:@|perfil\/)([a-zA-Z0-9._]{2,40})\/?$/i);
  return pathMatch ? pathMatch[1].toLowerCase() : null;
}

function resolveFlagOverrideForUser(
  user: { id?: string; uid?: string; username?: string },
  flagOverrides?: AdminUserFlagOverrideMap
): AdminUserFlagOverride | undefined {
  if (!flagOverrides) return undefined;
  const id = typeof user.id === 'string' ? user.id : '';
  const uid = typeof user.uid === 'string' ? user.uid : '';
  const handle =
    typeof user.username === 'string' ? user.username.trim().toLowerCase().replace(/^@/, '') : '';
  const candidate =
    (id && flagOverrides[id]) ||
    (uid && flagOverrides[uid]) ||
    (handle && flagOverrides[`handle:${handle}`]) ||
    undefined;
  if (!candidate) return undefined;
  if (typeof candidate.expiresAt === 'number' && candidate.expiresAt < Date.now()) {
    return undefined;
  }
  return candidate;
}

function mergeUsersSmart(
  localList: UserProfile[],
  remoteList: UserProfile[],
  flagOverrides?: AdminUserFlagOverrideMap
): UserProfile[] {
  const tombstones = loadDeletedUserTombstones();
  const result: UserProfile[] = localList
    .filter((u) => !isUserTombstoned(u, tombstones))
    .map((u) => {
      const ov = resolveFlagOverrideForUser(u, flagOverrides);
      return {
        ...u,
        avatarUrl: u.avatarUrl || '/og-preview.jpg',
        followers: Array.isArray(u.followers) ? u.followers : [],
        following: Array.isArray(u.following) ? u.following : [],
        ...(ov && typeof ov.verified === 'boolean' ? { verified: ov.verified } : {}),
        ...(ov && typeof ov.boosted === 'boolean' ? { boosted: ov.boosted } : {}),
        ...(ov && typeof ov.restricted === 'boolean' ? { restricted: ov.restricted } : {}),
      };
    });

  for (const rawRemote of remoteList) {
    if (!rawRemote || !rawRemote.id || !rawRemote.username) continue;
    if (isUserTombstoned(rawRemote, tombstones)) continue;
    const remote: UserProfile = {
      ...rawRemote,
      avatarUrl: rawRemote.avatarUrl || '/og-preview.jpg',
      followers: Array.isArray(rawRemote.followers) ? rawRemote.followers : [],
      following: Array.isArray(rawRemote.following) ? rawRemote.following : [],
    };
    const rUsername = remote.username.trim().toLowerCase();
    const matchIdx = result.findIndex(
      (u) =>
        u.id === remote.id ||
        (remote.uid && (u.uid === remote.uid || u.id === remote.uid)) ||
        (!remote.isDemoSeed &&
          !u.isDemoSeed &&
          u.username.trim().toLowerCase() === rUsername)
    );
    if (matchIdx === -1) {
      const ov = resolveFlagOverrideForUser(remote, flagOverrides);
      result.push(
        ov
          ? {
              ...remote,
              ...(typeof ov.verified === 'boolean' ? { verified: ov.verified } : {}),
              ...(typeof ov.boosted === 'boolean' ? { boosted: ov.boosted } : {}),
              ...(typeof ov.restricted === 'boolean' ? { restricted: ov.restricted } : {}),
            }
          : remote
      );
    } else {
      const existing = result[matchIdx];
      const ov =
        resolveFlagOverrideForUser(existing, flagOverrides) ||
        resolveFlagOverrideForUser(remote, flagOverrides);
      const prevActive = typeof existing.lastActiveAtMs === 'number' ? existing.lastActiveAtMs : 0;
      const incActive = typeof remote.lastActiveAtMs === 'number' ? remote.lastActiveAtMs : 0;
      const mergedIsOnline =
        typeof remote.isOnline === 'boolean' &&
        (incActive >= prevActive || existing.isOnline === undefined)
          ? remote.isOnline
          : existing.isOnline;
      const mergedLastActive = Math.max(prevActive, incActive) || undefined;

      result[matchIdx] = {
        ...existing,
        ...remote,
        id: existing.id,
        uid: remote.uid || existing.uid || (remote.id !== existing.id ? remote.id : undefined),
        isOnline: mergedIsOnline,
        ...(mergedLastActive ? { lastActiveAtMs: mergedLastActive } : {}),
        ...(ov && typeof ov.verified === 'boolean' ? { verified: ov.verified } : {}),
        ...(ov && typeof ov.boosted === 'boolean' ? { boosted: ov.boosted } : {}),
        ...(ov && typeof ov.restricted === 'boolean' ? { restricted: ov.restricted } : {}),
        followers:
          remote.followers.length >= existing.followers.length
            ? remote.followers
            : existing.followers,
        following:
          remote.following.length >= existing.following.length
            ? remote.following
            : existing.following,
        avatarUrl:
          remote.avatarUrl && remote.avatarUrl !== '/og-preview.jpg'
            ? remote.avatarUrl
            : existing.avatarUrl || '/og-preview.jpg',
        coverUrl: remote.coverUrl || existing.coverUrl,
        bio: remote.bio || existing.bio,
        website: remote.website || existing.website,
        birthDate: remote.birthDate || existing.birthDate,
        email: existing.email || remote.email,
      };
    }
  }
  return result;
}

function mergeThreadsSmart(
  localThreads: DirectThread[],
  remoteThreads: DirectThread[],
  myIds: string[] = [],
  readWatermarks: Record<string, number> = {}
): DirectThread[] {
  const myIdSet = new Set(myIds.filter(Boolean));
  const mergeMsg = (
    base: DirectThread['messages'][number] | undefined,
    inc: DirectThread['messages'][number]
  ): DirectThread['messages'][number] => {
    const incomingStatus =
      inc.deliveryStatus === 'sending' || inc.deliveryStatus === 'error'
        ? inc.deliveryStatus
        : 'sent';
    if (!base) {
      return { ...inc, deliveryStatus: incomingStatus };
    }
    const mergedReadBy = Array.from(
      new Set([...(base.readBy || []), ...(inc.readBy || [])])
    );
    const mergedDeletedFor = Array.from(
      new Set([...(base.deletedFor || []), ...(inc.deletedFor || [])])
    );
    const deletedForAll = Boolean(base.deletedForAll || inc.deletedForAll);
    const mergedReactions = deletedForAll
      ? undefined
      : base.reactions || inc.reactions
      ? { ...(base.reactions || {}), ...(inc.reactions || {}) }
      : undefined;
    const mergedSeenAt =
      typeof base.seenAt === 'number' || typeof inc.seenAt === 'number'
        ? Math.max(base.seenAt || 0, inc.seenAt || 0)
        : undefined;
    const resolvedStatus =
      inc.deliveryStatus === 'sending' || inc.deliveryStatus === 'error'
        ? base.deliveryStatus === 'sent'
          ? 'sent'
          : inc.deliveryStatus
        : 'sent';
    const nextMsg: DirectThread['messages'][number] = {
      ...base,
      ...inc,
      deliveryStatus: resolvedStatus,
      readBy: mergedReadBy.length > 0 ? mergedReadBy : undefined,
      deletedFor: mergedDeletedFor.length > 0 ? mergedDeletedFor : undefined,
      reactions:
        mergedReactions && Object.keys(mergedReactions).length > 0
          ? mergedReactions
          : undefined,
      seenAt: mergedSeenAt,
    };
    if (deletedForAll) {
      nextMsg.deletedForAll = true;
      nextMsg.deletedAt = inc.deletedAt || base.deletedAt || Date.now();
      nextMsg.deletedBy = inc.deletedBy || base.deletedBy;
      nextMsg.text = '';
      delete nextMsg.sharedPostId;
      delete nextMsg.storyReplyUrl;
      delete nextMsg.audioUrl;
      delete nextMsg.audioDurationSec;
      delete nextMsg.videoUrl;
      delete nextMsg.videoName;
      delete nextMsg.fileUrl;
      delete nextMsg.fileName;
      delete nextMsg.fileMime;
      delete nextMsg.fileSize;
      delete nextMsg.replyToId;
      delete nextMsg.replyToSenderId;
      delete nextMsg.replyToText;
      delete nextMsg.reaction;
      delete nextMsg.reactions;
    }
    return nextMsg;
  };

  const map = new Map<string, DirectThread>();
  for (const t of localThreads) {
    map.set(t.id, t);
  }
  for (const rt of remoteThreads) {
    const existing = map.get(rt.id);
    if (!existing) {
      const wm = readWatermarks[rt.id] || 0;
      const mergedLastRead: Record<string, number> = { ...(rt.lastReadBy || {}) };
      for (const idVal of myIdSet) {
        if (wm > 0) mergedLastRead[idVal] = Math.max(mergedLastRead[idVal] || 0, wm);
      }
      const nextUnread = (rt.unreadBy || []).filter((uid) => {
        const readTs = mergedLastRead[uid] || (myIdSet.has(uid) ? wm : 0);
        return rt.messages.some(
          (m) =>
            !m.deletedForAll &&
            !(m.deletedFor || []).includes(uid) &&
            m.senderId !== uid &&
            !(m.readBy || []).includes(uid) &&
            m.createdAt > readTs
        );
      });
      map.set(rt.id, {
        ...rt,
        unreadBy: nextUnread,
        ...(Object.keys(mergedLastRead).length > 0 ? { lastReadBy: mergedLastRead } : {}),
      });
    } else {
      const msgMap = new Map<string, DirectThread['messages'][number]>();
      for (const m of existing.messages) msgMap.set(m.id, m);
      for (const m of rt.messages) msgMap.set(m.id, mergeMsg(msgMap.get(m.id), m));
      const mergedMessages = Array.from(msgMap.values()).sort(
        (a, b) => a.createdAt - b.createdAt
      );

      const wm = readWatermarks[rt.id] || 0;
      const mergedLastRead: Record<string, number> = {
        ...(existing.lastReadBy || {}),
        ...(rt.lastReadBy || {}),
      };
      for (const [k, v] of Object.entries(existing.lastReadBy || {})) {
        mergedLastRead[k] = Math.max(mergedLastRead[k] || 0, v || 0);
      }
      for (const idVal of myIdSet) {
        if (wm > 0) mergedLastRead[idVal] = Math.max(mergedLastRead[idVal] || 0, wm);
      }

      const candidateUnread = Array.from(
        new Set([...(existing.unreadBy || []), ...(rt.unreadBy || [])])
      );
      const filteredUnread = candidateUnread.filter((uid) => {
        const readTs = mergedLastRead[uid] || (myIdSet.has(uid) ? wm : 0);
        const matchIds = myIdSet.has(uid) ? myIdSet : new Set([uid]);
        return mergedMessages.some((m) => {
          if (m.deletedForAll) return false;
          if ((m.deletedFor || []).some((dId) => matchIds.has(dId))) return false;
          if (matchIds.has(m.senderId)) return false;
          const isReadInMsg = (m.readBy || []).some((rId) => matchIds.has(rId));
          if (isReadInMsg) return false;
          return m.createdAt > readTs;
        });
      });

      map.set(rt.id, {
        ...existing,
        ...rt,
        participantIds: Array.from(new Set([...existing.participantIds, ...rt.participantIds])),
        messages: mergedMessages,
        unreadBy: filteredUnread,
        ...(Object.keys(mergedLastRead).length > 0 ? { lastReadBy: mergedLastRead } : {}),
        updatedAt: Math.max(existing.updatedAt, rt.updatedAt),
      });
    }
  }
  return Array.from(map.values()).sort((a, b) => b.updatedAt - a.updatedAt);
}

export function SocialProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<PersistedState>(loadInitialState);
  const [invites, setInvites] = useState<InviteRecord[]>(loadInitialInvites);
  const [pendingProfileSlug, setPendingProfileSlug] = useState<string | null>(() =>
    extractInitialProfileParam()
  );
  const [profileLookupLoading, setProfileLookupLoading] = useState(false);
  const [profileMediaLoading, setProfileMediaLoading] = useState(false);
  const [demoMigrationStatus, setDemoMigrationStatus] = useState<{
    running: boolean;
    lastResult: {
      profilesMigrated: number;
      postsMigrated: number;
      storiesMigrated: number;
      skipped: number;
    } | null;
    error: string | null;
  }>({ running: false, lastResult: null, error: null });
  const [activeNav, setActiveNav] = useState<NavSection>(() => {
    if (extractInitialProfileParam()) return 'profile';
    if (typeof window !== 'undefined') {
      const navParam = new URLSearchParams(window.location.search).get('nav')?.trim();
      if (
        navParam === 'feed' ||
        navParam === 'explore' ||
        navParam === 'reels' ||
        navParam === 'messages' ||
        navParam === 'notifications' ||
        navParam === 'profile'
      ) {
        return navParam;
      }
    }
    return 'feed';
  });
  const [viewingProfileId, setViewingProfileId] = useState<string | null>(null);
  const [exploreQuery, setExploreQuery] = useState('');
  const [selectedPostId, setSelectedPostId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const fromQuery = new URLSearchParams(window.location.search).get('post')?.trim();
    if (fromQuery) return fromQuery;
    const pathMatch = window.location.pathname.match(/^\/(?:p|post)\/([a-zA-Z0-9_-]{1,128})\/?$/);
    return pathMatch ? pathMatch[1] : null;
  });
  const [activeStoryAuthorId, setActiveStoryAuthorId] = useState<string | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [sharePostId, setSharePostId] = useState<string | null>(null);
  const [pendingChatUserId, setPendingChatUserId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [siteMeta, setSiteMeta] = useState<SiteMeta>(DEFAULT_SITE_META);

  const [pendingInviteCode, setPendingInviteCode] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    return params.get('invite')?.trim().toUpperCase() || null;
  });
  const [pendingInviteMeta, setPendingInviteMeta] = useState<PendingInviteMeta | null>(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    return decodeInviteMeta(params.get('meta'));
  });
  const [isInviteModalOpen, setIsInviteModalOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return Boolean(new URLSearchParams(window.location.search).get('invite')?.trim());
  });
  const [inviteModalMode, setInviteModalMode] = useState<'register' | 'login'>('register');
  const [guestBrowsing, setGuestBrowsing] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const hasInitialProfile = Boolean(extractInitialProfileParam());
    const params = new URLSearchParams(window.location.search);
    const hasInitialPost =
      Boolean(params.get('post')?.trim()) ||
      /^\/(?:p|post)\/([a-zA-Z0-9_-]{1,128})\/?$/.test(window.location.pathname);
    return Boolean(hasInitialProfile || hasInitialPost);
  });
  const [credentialsVersion, setCredentialsVersion] = useState(0);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [adminMemoryToken, setAdminMemoryToken] = useState<string | null>(null);
  const userSessionTokenRef = useRef<string | null>(null);
  const [webPushState, setWebPushState] = useState<{
    supported: boolean;
    permission: WebPushPermission;
    enabled: boolean;
    loading: boolean;
    vapidConfigured: boolean;
    serverSenderReady: boolean;
    preferences: WebPushPreferences;
    error: string | null;
    diagnosticCode?: string | null;
    diagnosticDetails?: string | null;
  }>(() => {
    const storedMeta = loadStoredWebPushMeta();
    const perm = getWebPushPermission();
    return {
      supported: perm !== 'unsupported',
      permission: perm,
      enabled: Boolean(storedMeta?.enabled && perm === 'granted'),
      loading: false,
      vapidConfigured: Boolean(
        typeof import.meta !== 'undefined' &&
          typeof import.meta.env?.VITE_FIREBASE_VAPID_KEY === 'string' &&
          import.meta.env.VITE_FIREBASE_VAPID_KEY.trim()
      ),
      serverSenderReady: false,
      preferences: storedMeta?.preferences || loadWebPushPreferences(),
      error: null,
      diagnosticCode: null,
      diagnosticDetails: null,
    };
  });
  const [serverSyncAvailable, setServerSyncAvailable] = useState(false);
  const [siteMetaReady, setSiteMetaReady] = useState(false);
  const [runtimeConfigVersion, setRuntimeConfigVersion] = useState(0);
  const [availableSiteUpdate, setAvailableSiteUpdate] =
    useState<UpdateChannelCheckResult | null>(null);
  const [siteUpdateDismissedVersion, setSiteUpdateDismissedVersion] = useState<string | null>(null);
  const [adminRequestedTab, setAdminRequestedTab] = useState<
    'users' | 'invites' | 'integrations' | 'updates' | 'wordpress' | null
  >(null);
  const [configuredAdminEmail, setConfiguredAdminEmail] = useState<string>(() =>
    getConfiguredStaticAdminEmail()
  );
  const [setupState, setSetupState] = useState<{
    checking: boolean;
    setupRequired: boolean;
    serverAvailable: boolean;
  }>(() => {
    let hasLocalState = false;
    try {
      hasLocalState = Boolean(localStorage.getItem(STORAGE_KEY));
    } catch {
      hasLocalState = false;
    }
    const hasLocalEvidence =
      hasStaticAdminPasscode() ||
      hasCompletedStaticSetup() ||
      hasLocalState;
    return {
      checking: !hasLocalEvidence,
      setupRequired: false,
      serverAvailable: false,
    };
  });

  const openAuthModal = (mode: 'register' | 'login') => {
    setInviteModalMode(mode);
    setIsInviteModalOpen(true);
  };

  const channelRef = useRef<BroadcastChannel | null>(null);
  const tabIdRef = useRef<string>(`tab_${Math.random().toString(36).slice(2, 10)}`);
  const skipNextStateBroadcastRef = useRef(false);
  const skipNextInvitesBroadcastRef = useRef(false);
  const skipNextServerPushRef = useRef(false);
  const lastServerUpdatedAtRef = useRef(0);
  const pullServerStateInFlightRef = useRef(false);
  const serverAdminFlagsRef = useRef<AdminUserFlagOverrideMap>({});
  const pendingAdminFlagsRef = useRef<AdminUserFlagOverrideMap>({});
  const threadReadWatermarkRef = useRef<Record<string, number>>(loadThreadReadWatermarks());
  const readNotifIdsRef = useRef<Set<string>>(loadReadNotifIds());
  const unreadOverrideNotifIdsRef = useRef<Set<string>>(loadUnreadOverrideNotifIds());
  const clearedNotifIdsRef = useRef<Set<string>>(loadClearedNotifIds());
  const clearedNotifBeforeRef = useRef<Record<string, number>>(loadClearedNotifBefore());
  const recordedReelViewsRef = useRef<Set<string>>(new Set());
  const [notificationSoundEnabled, setNotificationSoundEnabledState] = useState<boolean>(() =>
    isNotificationSoundEnabled()
  );
  const notificationSoundEnabledRef = useRef(notificationSoundEnabled);
  notificationSoundEnabledRef.current = notificationSoundEnabled;
  const notifSoundBaselineRef = useRef<{
    ready: boolean;
    seenIds: Set<string>;
    mountedAt: number;
  }>({
    ready: false,
    seenIds: new Set(state.notifications.map((n) => n.id)),
    mountedAt: Date.now(),
  });
  const [typingByUserId, setTypingByUserId] = useState<Record<string, number>>({});
  const lastTypingEmitRef = useRef<Record<string, number>>({});
  const [pendingLikePostIds, setPendingLikePostIds] = useState<string[]>([]);
  const [chatPrefs, setChatPrefs] = useState<ChatPrefsStore>(loadChatPrefs);
  const chatPrefsRef = useRef(chatPrefs);
  chatPrefsRef.current = chatPrefs;

  // WebSocket + WebRTC Call refs & states
  const wsHandleRef = useRef<RealtimeSocketHandle | null>(null);
  const wsConnectedRef = useRef(false);
  const pullMessagesNowRef = useRef<(() => Promise<void>) | null>(null);
  const pullServerStateNowRef = useRef<(() => Promise<void>) | null>(null);
  const handleCallSignalRef = useRef<((sig: CallSignalPayload) => void) | null>(null);
  const seenCallSignalsRef = useRef<Set<string>>(new Set());
  const demoMigrationAttemptedUidRef = useRef<string | null>(null);

  const [activeCall, setActiveCall] = useState<ActiveCallSession | null>(null);
  const activeCallRef = useRef<ActiveCallSession | null>(null);
  activeCallRef.current = activeCall;
  const [localCallStream, setLocalCallStream] = useState<MediaStream | null>(null);
  const localCallStreamRef = useRef<MediaStream | null>(null);
  localCallStreamRef.current = localCallStream;
  const [remoteCallStream, setRemoteCallStream] = useState<MediaStream | null>(null);
  const [isCallMicMuted, setIsCallMicMuted] = useState(false);
  const [isCallCameraOff, setIsCallCameraOff] = useState(false);
  const [callFacingMode, setCallFacingMode] = useState<'user' | 'environment'>('user');
  const [callQualityMode, setCallQualityModeState] = useState<CallQualityMode>('low-latency');
  const callQualityModeRef = useRef<CallQualityMode>('low-latency');
  callQualityModeRef.current = callQualityMode;
  const [callNetworkStats, setCallNetworkStats] = useState<CallNetworkStats | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const adaptiveStopRef = useRef<(() => void) | null>(null);
  const iceRestartInFlightRef = useRef(false);
  const pendingIncomingOfferRef = useRef<CallSignalPayload | null>(null);
  const pendingIceCandidatesRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const callRingTimeoutRef = useRef<number | null>(null);

  const currentUserIdRef = useRef(state.currentUserId);
  currentUserIdRef.current = state.currentUserId;
  const siteMetaRef = useRef(siteMeta);
  siteMetaRef.current = siteMeta;

  useEffect(() => {
    void preloadCallIceServers();
    notifSoundBaselineRef.current.ready = true;
    const onFirstGesture = () => {
      unlockNotificationAudio();
    };
    window.addEventListener('pointerdown', onFirstGesture, { once: true, passive: true });
    window.addEventListener('keydown', onFirstGesture, { once: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('keydown', onFirstGesture);
    };
  }, []);

  const notifySoundForFreshItems = (incoming: NotificationItem[]) => {
    if (!Array.isArray(incoming) || incoming.length === 0) return;
    const baseline = notifSoundBaselineRef.current;
    if (!baseline.ready || !notificationSoundEnabledRef.current) {
      for (const n of incoming) {
        if (n?.id) baseline.seenIds.add(n.id);
      }
      return;
    }
    const me = usersRef.current.find((u) => u.id === currentUserIdRef.current);
    const myIds = new Set([currentUserIdRef.current, me?.uid || ''].filter(Boolean));
    const now = Date.now();
    const freshForMe: NotificationItem[] = [];
    for (const item of incoming) {
      if (!item?.id) continue;
      const alreadySeen = baseline.seenIds.has(item.id);
      baseline.seenIds.add(item.id);
      if (alreadySeen) continue;
      if (!myIds.has(item.recipientId)) continue;
      if (myIds.has(item.actorId)) continue;
      if (item.read) continue;
      if (now - item.createdAt < 60_000 && item.createdAt >= baseline.mountedAt - 5_000) {
        freshForMe.push(item);
      }
    }
    if (freshForMe.length > 0) {
      const latest = freshForMe.sort((a, b) => b.createdAt - a.createdAt)[0];
      playNotificationSound(latest.type);
    }
  };

  const birthdayChimePlayedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!state.isAuthenticated) return;
    const me = state.users.find((u) => u.id === state.currentUserId);
    if (!me || me.isDemoSeed) return;
    const todaysBirthdays = getUpcomingFollowedBirthdays(state.users, me, 0);
    if (todaysBirthdays.length === 0) return;
    const seen = loadSeenBirthdayKeys();
    const unseenToday = todaysBirthdays.filter(
      (entry) => !seen.has(getBirthdayReminderKey(entry.user.id, entry.targetYear))
    );
    if (unseenToday.length === 0) return;
    const sig = `${me.id}:${new Date().toDateString()}`;
    if (birthdayChimePlayedRef.current === sig) return;
    birthdayChimePlayedRef.current = sig;
    if (notificationSoundEnabledRef.current) {
      playNotificationSound('follow');
    }
  }, [state.isAuthenticated, state.currentUserId, state.users]);

  const getActiveAdminFlagOverrides = (): AdminUserFlagOverrideMap => {
    const now = Date.now();
    const combined: AdminUserFlagOverrideMap = {};
    const mergeSource = (src: AdminUserFlagOverrideMap, allowExpiredCheck = false) => {
      for (const [key, entry] of Object.entries(src)) {
        if (!entry) continue;
        if (allowExpiredCheck && typeof entry.expiresAt === 'number' && entry.expiresAt < now) {
          delete pendingAdminFlagsRef.current[key];
          continue;
        }
        const prev = combined[key];
        const prevTs = typeof prev?.updatedAt === 'number' ? prev.updatedAt : 0;
        const nextTs = typeof entry.updatedAt === 'number' ? entry.updatedAt : 0;
        if (!prev || nextTs >= prevTs) {
          combined[key] = { ...prev, ...entry };
        }
      }
    };
    mergeSource(loadLocalAdminUserFlags());
    mergeSource(serverAdminFlagsRef.current);
    mergeSource(pendingAdminFlagsRef.current, true);
    return combined;
  };

  const applySiteMetaIfFresher = (
    incoming: Partial<SiteMeta> & { version?: string },
    options?: { force?: boolean; mirrorLocal?: boolean }
  ): boolean => {
    const current = siteMetaRef.current;
    if (!options?.force && !shouldAcceptSiteMeta(current, incoming)) {
      if (
        typeof incoming.fcmVapidKey === 'string' &&
        incoming.fcmVapidKey.trim() &&
        incoming.fcmVapidKey.trim() !== (current.fcmVapidKey || '').trim()
      ) {
        const updatedWithVapid: SiteMeta = {
          ...current,
          fcmVapidKey: incoming.fcmVapidKey.trim(),
        };
        siteMetaRef.current = updatedWithVapid;
        setSiteMeta(updatedWithVapid);
        setWebPushState((prev) => ({ ...prev, vapidConfigured: true }));
      }
      return false;
    }

    const nextMeta = mergeSiteMetaPreservingFields(current, incoming);
    siteMetaRef.current = nextMeta;
    setSiteMeta(nextMeta);
    if (nextMeta.fcmVapidKey?.trim()) {
      setWebPushState((prev) => ({ ...prev, vapidConfigured: true }));
    }

    if (options?.mirrorLocal !== false) {
      try {
        const rawLocal = localStorage.getItem('lumina_admin_local_state_v1');
        if (rawLocal) {
          const parsedLocal = JSON.parse(rawLocal) as Record<string, unknown>;
          const prevSite =
            parsedLocal.site && typeof parsedLocal.site === 'object'
              ? (parsedLocal.site as Record<string, unknown>)
              : {};
          localStorage.setItem(
            'lumina_admin_local_state_v1',
            JSON.stringify({
              ...parsedLocal,
              site: {
                ...prevSite,
                version: nextMeta.version,
                channel: nextMeta.channel || 'stable',
                announcementBanner: nextMeta.announcementBanner,
                maintenanceMode: nextMeta.maintenanceMode,
                realUsersOnly: nextMeta.realUsersOnly,
                updatedAt: nextMeta.updatedAt,
                videoRules: nextMeta.videoRules,
                storyVideoRules: nextMeta.storyVideoRules,
                features: nextMeta.features,
                contentModeration: nextMeta.contentModeration,
              },
            })
          );
        }
      } catch {
        // Ignore local cache mirror errors
      }
    }
    return true;
  };

  const refreshSiteMeta = async () => {
    let loadedFromServer = false;
    try {
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 4500);
      const res = await fetch('/api/site/meta', {
        cache: 'no-store',
        signal: controller.signal,
      });
      window.clearTimeout(timeoutId);
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        setServerSyncAvailable(true);
        const data = (await res.json()) as Partial<SiteMeta> & {
          supabase?: Partial<BrowserSupabaseConfig>;
        };
        if (data?.supabase) {
          setRuntimePublicSupabaseConfig(data.supabase);
        }
        if (data && typeof data.version === 'string') {
          const nextMeta: SiteMeta = {
            version: data.version,
            channel: data.channel === 'beta' ? 'beta' : 'stable',
            releaseNotes: Array.isArray(data.releaseNotes)
              ? data.releaseNotes.filter((n): n is string => typeof n === 'string')
              : [],
            updatedAt: typeof data.updatedAt === 'number' ? data.updatedAt : Date.now(),
            announcementBanner: data.announcementBanner || '',
            maintenanceMode: Boolean(data.maintenanceMode),
            realUsersOnly: Boolean(data.realUsersOnly),
            videoRules: normalizeVideoRules(data.videoRules),
            storyVideoRules: normalizeStoryVideoRules(data.storyVideoRules),
            features: normalizeSiteFeatures(data.features),
            contentModeration: normalizeContentModeration(data.contentModeration),
            fcmVapidKey: typeof data.fcmVapidKey === 'string' ? data.fcmVapidKey : '',
          };
          loadedFromServer = true;
          applySiteMetaIfFresher(nextMeta, { mirrorLocal: true });
        }
      }
    } catch {
      // Fallback to local admin state on static hosting
    } finally {
      if (!loadedFromServer) {
        try {
          const raw = localStorage.getItem('lumina_admin_local_state_v1');
          if (raw) {
            const parsed = JSON.parse(raw) as {
              site?: Partial<SiteMeta>;
              supabase?: Partial<BrowserSupabaseConfig>;
              fcm?: { vapidKey?: string };
            };
            if (parsed?.supabase) {
              setRuntimePublicSupabaseConfig(parsed.supabase);
            }
            const localVapid =
              (typeof parsed?.fcm?.vapidKey === 'string' ? parsed.fcm.vapidKey.trim() : '') ||
              (typeof parsed?.site?.fcmVapidKey === 'string' ? parsed.site.fcmVapidKey.trim() : '');
            if (localVapid) {
              applySiteMetaIfFresher(
                { version: siteMetaRef.current.version, fcmVapidKey: localVapid },
                { mirrorLocal: false }
              );
            }
            if (parsed?.site) {
              const cur = siteMetaRef.current;
              const candidate: Partial<SiteMeta> & { version?: string } = {
                version: typeof parsed.site.version === 'string' ? parsed.site.version : cur.version,
                channel: parsed.site.channel === 'beta' ? 'beta' : cur.channel || 'stable',
                releaseNotes: Array.isArray(parsed.site.releaseNotes)
                  ? parsed.site.releaseNotes
                  : cur.releaseNotes,
                updatedAt:
                  typeof parsed.site.updatedAt === 'number' ? parsed.site.updatedAt : cur.updatedAt,
                announcementBanner:
                  typeof parsed.site.announcementBanner === 'string'
                    ? parsed.site.announcementBanner
                    : cur.announcementBanner,
                maintenanceMode:
                  typeof parsed.site.maintenanceMode === 'boolean'
                    ? parsed.site.maintenanceMode
                    : cur.maintenanceMode,
                realUsersOnly:
                  typeof parsed.site.realUsersOnly === 'boolean'
                    ? parsed.site.realUsersOnly
                    : cur.realUsersOnly,
                videoRules: parsed.site.videoRules
                  ? normalizeVideoRules(parsed.site.videoRules)
                  : cur.videoRules,
                storyVideoRules: parsed.site.storyVideoRules
                  ? normalizeStoryVideoRules(parsed.site.storyVideoRules)
                  : cur.storyVideoRules,
                features: parsed.site.features
                  ? normalizeSiteFeatures(parsed.site.features)
                  : cur.features,
                contentModeration: parsed.site.contentModeration
                  ? normalizeContentModeration(parsed.site.contentModeration)
                  : cur.contentModeration,
                fcmVapidKey: localVapid || cur.fcmVapidKey || '',
              };
              applySiteMetaIfFresher(candidate, { mirrorLocal: false });
            }
          }
        } catch {
          // Ignore storage error
        }
      }
      setSiteMetaReady(true);
      setRuntimeConfigVersion((v) => v + 1);
    }
  };

  const refreshSetupStatus = async () => {
    try {
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 1500);
      const res = await fetch('/api/admin/auth/status', {
        cache: 'no-store',
        signal: controller.signal,
      });
      window.clearTimeout(timeoutId);
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (res.ok && ct.includes('application/json')) {
        const data = (await res.json()) as {
          setupRequired?: boolean;
          claimed?: boolean;
          adminEmail?: string;
        };
        const nextAdminEmail = (data.adminEmail || ADMIN_EMAIL).trim().toLowerCase();
        const required =
          typeof data.setupRequired === 'boolean' ? data.setupRequired : !data.claimed;
        setServerSyncAvailable(true);
        setConfiguredAdminEmail(nextAdminEmail);
        if (!required) {
          markStaticSetupCompleted(nextAdminEmail);
        }
        setSetupState({
          checking: false,
          setupRequired: required,
          serverAvailable: true,
        });
        return;
      }
    } catch {
      // Static hosting or unreachable API fallback
    }

    let hasStoredSocial = false;
    try {
      hasStoredSocial = Boolean(localStorage.getItem(STORAGE_KEY));
    } catch {
      hasStoredSocial = false;
    }
    const staticReady =
      hasStaticAdminPasscode() ||
      hasCompletedStaticSetup() ||
      hasStoredSocial ||
      isExclusiveAdminUser(auth.currentUser);
    setConfiguredAdminEmail(getConfiguredStaticAdminEmail());
    setSetupState({
      checking: false,
      setupRequired: !staticReady,
      serverAvailable: false,
    });
  };

  useEffect(() => {
    void refreshSetupStatus();
    void refreshSiteMeta();
    const timer = window.setInterval(() => {
      void refreshSiteMeta();
    }, 15_000);
    return () => window.clearInterval(timer);
  }, []);

  // Hydrate full persistent IndexedDB profile cache into memory on mount
  useEffect(() => {
    let active = true;
    void readAllCachedProfilesIDB()
      .then((cachedProfiles) => {
        if (!active || cachedProfiles.length === 0) return;
        const activeFlags = getActiveAdminFlagOverrides();
        skipNextServerPushRef.current = true;
        skipNextStateBroadcastRef.current = true;
        setState((prev) => ({
          ...prev,
          users: mergeUsersSmart(prev.users, cachedProfiles, activeFlags),
        }));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Keep client-side canonical URL and OpenGraph preview metadata synchronized
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const baseUrl = `${window.location.origin}/`;
    const activePost = selectedPostId
      ? state.posts.find((p) => p.id === selectedPostId)
      : undefined;
    const activeAuthor = activePost
      ? state.users.find((u) => u.id === activePost.authorId)
      : undefined;
    const activeProfileUser =
      !activePost && activeNav === 'profile'
        ? state.users.find((u) => u.id === viewingProfileId) ||
          (pendingProfileSlug
            ? state.users.find(
                (u) => u.username.toLowerCase() === pendingProfileSlug.toLowerCase()
              )
            : undefined)
        : undefined;

    const activeProfileSlug =
      !activePost && activeNav === 'profile'
        ? activeProfileUser?.username || pendingProfileSlug || ''
        : '';

    const nextUrl = activePost
      ? `${baseUrl}?post=${encodeURIComponent(activePost.id)}`
      : activeProfileSlug
      ? `${baseUrl}?perfil=${encodeURIComponent(activeProfileSlug)}`
      : baseUrl;
    const nextTitle = activePost
      ? `${activePost.isReel ? 'Reel' : 'Publicação'} de @${activeAuthor?.username || 'lumina'} na Lumina`
      : activeProfileUser
      ? `${activeProfileUser.displayName} (@${activeProfileUser.username}) na Lumina`
      : activeProfileSlug
      ? `@${activeProfileSlug} na Lumina`
      : 'Lumina — Rede Social Visual';
    const nextDesc = activePost
      ? activePost.caption?.trim().slice(0, 155) ||
        'Rede social visual com feed em tempo real, stories interativos, reels em vídeo, estúdio de filtros e mensagens diretas na Lumina.'
      : activeProfileUser
      ? activeProfileUser.bio?.trim().slice(0, 155) ||
        `Veja o perfil e as publicações de @${activeProfileUser.username} na Lumina.`
      : 'Rede social visual com feed em tempo real, stories interativos, reels em vídeo, estúdio de filtros e mensagens diretas na Lumina.';
    const rawFirstImg = activePost
      ? activePost.media.find((m) => m.mediaType !== 'video')?.url
      : activeProfileUser?.avatarUrl;
    const nextImage =
      rawFirstImg && /^https?:\/\//i.test(rawFirstImg)
        ? rawFirstImg
        : activePost && rawFirstImg?.startsWith('data:image/') && serverSyncAvailable
        ? `${window.location.origin}/api/og/image/${encodeURIComponent(activePost.id)}.jpg`
        : `${window.location.origin}/og-preview.jpg`;

    document.title = nextTitle;
    const setMeta = (selector: string, value: string, attr = 'content') => {
      const el = document.querySelector(selector);
      if (el) el.setAttribute(attr, value);
    };
    setMeta('link[rel="canonical"]', nextUrl, 'href');
    setMeta('meta[property="og:url"]', nextUrl);
    setMeta('meta[property="og:title"]', nextTitle);
    setMeta('meta[property="og:description"]', nextDesc);
    setMeta('meta[property="og:image"]', nextImage);
    setMeta('meta[property="og:image:secure_url"]', nextImage);
    setMeta('meta[property="og:image:alt"]', nextTitle);
    setMeta('meta[name="twitter:title"]', nextTitle);
    setMeta('meta[name="twitter:description"]', nextDesc);
    setMeta('meta[name="twitter:image"]', nextImage);
    setMeta('meta[name="twitter:image:alt"]', nextTitle);

    if (!window.location.search.includes('invite=')) {
      const url = new URL(window.location.href);
      if (/^\/(?:p|post|@|perfil\/)/.test(url.pathname)) {
        url.pathname = '/';
      }
      if (selectedPostId) {
        url.searchParams.set('post', selectedPostId);
        url.searchParams.delete('perfil');
        url.searchParams.delete('profile');
        url.searchParams.delete('u');
        url.searchParams.delete('user');
      } else if (activeNav === 'profile' && activeProfileSlug) {
        url.searchParams.delete('post');
        url.searchParams.set('perfil', activeProfileSlug);
        url.searchParams.delete('profile');
        url.searchParams.delete('u');
        url.searchParams.delete('user');
      } else {
        url.searchParams.delete('post');
        url.searchParams.delete('perfil');
        url.searchParams.delete('profile');
        url.searchParams.delete('u');
        url.searchParams.delete('user');
      }
      const nextRelative = url.pathname + url.search + url.hash;
      if (nextRelative !== window.location.pathname + window.location.search + window.location.hash) {
        window.history.replaceState({}, '', nextRelative);
      }
    }
  }, [selectedPostId, activeNav, viewingProfileId, pendingProfileSlug, state.posts, state.users, serverSyncAvailable]);

  // Helper to merge remote records cleanly by ID without losing local seed fallback or views
  const mergeRecordsById = <T extends { id: string }>(localList: T[], remoteList: T[]): T[] => {
    const map = new Map<string, T>();
    for (const item of localList) map.set(item.id, item);
    for (const item of remoteList) {
      const prev = map.get(item.id);
      if (
        prev &&
        ('views' in (prev as Record<string, unknown>) ||
          'views' in (item as Record<string, unknown>))
      ) {
        const prevViews = Array.isArray((prev as unknown as Post).views)
          ? ((prev as unknown as Post).views as string[])
          : [];
        const incViews = Array.isArray((item as unknown as Post).views)
          ? ((item as unknown as Post).views as string[])
          : [];
        const mergedViews = Array.from(new Set([...prevViews, ...incViews]));
        map.set(item.id, {
          ...item,
          ...(mergedViews.length > 0 ? { views: mergedViews } : {}),
        });
      } else {
        map.set(item.id, item);
      }
    }
    return Array.from(map.values());
  };

  const isAuthenticatedRef = useRef(Boolean(state.isAuthenticated));
  isAuthenticatedRef.current = Boolean(state.isAuthenticated);
  const usersRef = useRef(state.users);
  usersRef.current = state.users;
  const postsRef = useRef(state.posts);
  postsRef.current = state.posts;
  const notificationsRef = useRef(state.notifications);
  notificationsRef.current = state.notifications;

  const hydrateGoogleProfileSession = (
    fbUser: FirebaseUser,
    options?: { silent?: boolean; openAdminIfEligible?: boolean }
  ) => {
    void ensureAdminDocIfMatched(fbUser).catch(() => {});

    const isExclusiveAdmin = isExclusiveAdminUser(fbUser);
    const cleanEmail = (fbUser.email || '').trim().toLowerCase();
    const existingMatch = usersRef.current.find(
      (u) =>
        !u.isDemoSeed &&
        (u.uid === fbUser.uid ||
          u.id === fbUser.uid ||
          (cleanEmail && u.email?.toLowerCase() === cleanEmail))
    );

    let activeProfile: UserProfile;
    if (existingMatch) {
      activeProfile = {
        ...existingMatch,
        uid: fbUser.uid,
        email: existingMatch.email || cleanEmail || undefined,
        avatarUrl: existingMatch.avatarUrl || fbUser.photoURL || SEED_USERS[0].avatarUrl,
        verified: isExclusiveAdmin ? true : existingMatch.verified,
        isOnline: true,
        lastActiveAtMs: Date.now(),
        isDemoSeed: false,
      };
      setState((prev) => ({
        ...prev,
        users: prev.users.map((u) => (u.id === existingMatch.id ? activeProfile : u)),
        currentUserId: activeProfile.id,
        isAuthenticated: true,
      }));
    } else {
      const baseHandle = (
        fbUser.email?.split('@')[0] ||
        fbUser.displayName ||
        'usuario'
      )
        .toLowerCase()
        .replace(/[^a-z0-9._]/g, '')
        .slice(0, 24);
      const safeHandle =
        baseHandle.length >= 3
          ? usersRef.current.some((u) => u.username.toLowerCase() === baseHandle)
            ? `${baseHandle}.${fbUser.uid.slice(0, 4).toLowerCase()}`
            : baseHandle
          : `user.${fbUser.uid.slice(0, 6).toLowerCase()}`;

      activeProfile = {
        id: fbUser.uid,
        uid: fbUser.uid,
        username: safeHandle,
        displayName: fbUser.displayName?.trim() || safeHandle,
        avatarUrl: fbUser.photoURL || SEED_USERS[0].avatarUrl,
        coverUrl: SEED_USERS[0].coverUrl,
        bio: isExclusiveAdmin
          ? 'Administrador exclusivo da rede Lumina.'
          : 'Perfil conectado na nuvem Lumina.',
        email: cleanEmail || undefined,
        verified: isExclusiveAdmin,
        isOnline: true,
        lastActiveAtMs: Date.now(),
        isDemoSeed: false,
        followers: [],
        following: [],
      };
      setState((prev) => ({
        ...prev,
        users: [activeProfile, ...prev.users.filter((u) => u.id !== activeProfile.id)],
        currentUserId: activeProfile.id,
        isAuthenticated: true,
      }));
    }

    void upsertCachedProfiles([activeProfile]);
    setGuestBrowsing(false);
    setViewingProfileId(null);
    setIsInviteModalOpen(false);
    if (options?.openAdminIfEligible && isExclusiveAdmin) {
      setActiveNav('admin');
    }

    void (async () => {
      await upsertOwnProfileInCloud(activeProfile, fbUser).catch(() => {});
      if (isExclusiveAdmin) {
        await adminUpdateProfileFlagsInCloud(activeProfile, fbUser).catch(() => {});
      }
      let serverSynced = false;
      try {
        const idToken = await fbUser.getIdToken();
        const syncRes = await fetch('/api/supabase/sync-user', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            username: activeProfile.username,
            displayName: activeProfile.displayName,
            bio: activeProfile.bio,
            avatarUrl: activeProfile.avatarUrl,
            coverUrl: activeProfile.coverUrl,
          }),
        });
        if (syncRes.ok && syncRes.headers.get('content-type')?.includes('application/json')) {
          const data = (await syncRes.json()) as { synced?: boolean };
          serverSynced = Boolean(data.synced);
        }
      } catch {
        // Ignore if running on static hosting without Node backend
      }
      if (!serverSynced) {
        const sbConfig = getBrowserSupabaseConfig();
        if (sbConfig.autoSyncUsers && sbConfig.anonKey) {
          await syncUsersToSupabaseFromBrowser(sbConfig, [activeProfile]).catch(() => {});
        }
      }
    })();

    if (!options?.silent) {
      showToast(
        isExclusiveAdmin
          ? `Administrador conectado: @${activeProfile.username}`
          : `Conectado na nuvem como @${activeProfile.username}`
      );
    }
    return activeProfile;
  };

  const migrateDemoToFirestore = async (): Promise<{
    profilesMigrated: number;
    postsMigrated: number;
    storiesMigrated: number;
    skipped: number;
  }> => {
    const fbUser = auth.currentUser;
    if (!fbUser || !fbUser.emailVerified || !isExclusiveAdminUser(fbUser)) {
      const msg = 'Entre como administrador verificado no Firebase para migrar os dados demo.';
      setDemoMigrationStatus({ running: false, lastResult: null, error: msg });
      showToast(msg);
      return { profilesMigrated: 0, postsMigrated: 0, storiesMigrated: 0, skipped: 0 };
    }
    setDemoMigrationStatus((prev) => ({ ...prev, running: true, error: null }));
    try {
      const result = await migrateDemoDataToCloud(fbUser, SEED_USERS, SEED_POSTS, SEED_STORIES);
      setDemoMigrationStatus({ running: false, lastResult: result, error: null });
      return result;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao migrar usuários demo para Firestore.';
      setDemoMigrationStatus((prev) => ({ ...prev, running: false, error: msg }));
      return { profilesMigrated: 0, postsMigrated: 0, storiesMigrated: 0, skipped: 0 };
    }
  };

  // Firebase Auth & Firestore real-time cross-device sync
  useEffect(() => {
    let unsubCloud: (() => void) | null = null;
    let unsubCallSignals: (() => void) | null = null;

    getRedirectResult(auth)
      .then((result) => {
        if (result) {
          extractGoogleOAuthTokenFromCredentialResult(result);
        }
        const fbUser = result?.user;
        if (fbUser && fbUser.emailVerified) {
          let openAdmin = false;
          try {
            openAdmin = sessionStorage.getItem('lumina_google_redirect_target') === 'admin';
            sessionStorage.removeItem('lumina_google_redirect_target');
          } catch {
            // Ignore storage access errors
          }
          hydrateGoogleProfileSession(fbUser, { openAdminIfEligible: openAdmin });
        }
      })
      .catch(() => {
        try {
          sessionStorage.removeItem('lumina_google_redirect_target');
        } catch {
          // Ignore
        }
      });

    const unsubAuth = onAuthStateChanged(auth, (fbUser) => {
      setFirebaseUser(fbUser);
      if (unsubCloud) {
        unsubCloud();
        unsubCloud = null;
      }
      if (unsubCallSignals) {
        unsubCallSignals();
        unsubCallSignals = null;
      }
      if (!fbUser || !fbUser.emailVerified) return;

      void ensureAdminDocIfMatched(fbUser).catch(() => {});
      const activeUserNow = usersRef.current.find((u) => u.id === currentUserIdRef.current);
      const needsAdminEmailRepair =
        isExclusiveAdminUser(fbUser) &&
        (!activeUserNow ||
          activeUserNow.email?.trim().toLowerCase() !== ADMIN_EMAIL.toLowerCase() ||
          activeUserNow.uid !== fbUser.uid);
      if (!isAuthenticatedRef.current || needsAdminEmailRepair) {
        let openAdmin = false;
        try {
          openAdmin = sessionStorage.getItem('lumina_google_redirect_target') === 'admin';
          if (openAdmin) sessionStorage.removeItem('lumina_google_redirect_target');
        } catch {
          // Ignore
        }
        hydrateGoogleProfileSession(fbUser, {
          silent: true,
          openAdminIfEligible: openAdmin,
        });
      }

      if (isExclusiveAdminUser(fbUser) && demoMigrationAttemptedUidRef.current !== fbUser.uid) {
        demoMigrationAttemptedUidRef.current = fbUser.uid;
        void migrateDemoDataToCloud(fbUser, SEED_USERS, SEED_POSTS, SEED_STORIES)
          .then((result) => {
            setDemoMigrationStatus({ running: false, lastResult: result, error: null });
          })
          .catch(() => {});
      }

      unsubCloud = subscribeToCloudState(fbUser, {
        onProfiles: (cloudProfiles) => {
          if (cloudProfiles.length === 0) return;
          void upsertCachedProfiles(cloudProfiles.filter((u) => !u.isDemoSeed));
          skipNextStateBroadcastRef.current = true;
          skipNextServerPushRef.current = true;
          const activeFlags = getActiveAdminFlagOverrides();
          setState((prev) => {
            const merged = mergeUsersSmart(prev.users, cloudProfiles, activeFlags);
            return { ...prev, users: merged };
          });
        },
        onPosts: (cloudPosts) => {
          if (cloudPosts.length === 0) return;
          skipNextStateBroadcastRef.current = true;
          skipNextServerPushRef.current = true;
          setState((prev) => ({
            ...prev,
            posts: mergeRecordsById(prev.posts, cloudPosts).sort((a, b) => b.createdAt - a.createdAt),
          }));
        },
        onStories: (cloudStories) => {
          if (cloudStories.length === 0) return;
          skipNextStateBroadcastRef.current = true;
          skipNextServerPushRef.current = true;
          setState((prev) => ({
            ...prev,
            stories: mergeRecordsById(prev.stories, cloudStories).sort((a, b) => b.createdAt - a.createdAt),
          }));
        },
        onThreads: (cloudThreads) => {
          if (cloudThreads.length === 0) return;
          skipNextStateBroadcastRef.current = true;
          skipNextServerPushRef.current = true;
          setState((prev) => {
            const me = prev.users.find((u) => u.id === prev.currentUserId);
            const myIds = [prev.currentUserId, me?.uid || ''].filter(Boolean);
            return {
              ...prev,
              threads: mergeThreadsSmart(
                prev.threads,
                cloudThreads,
                myIds,
                threadReadWatermarkRef.current
              ),
            };
          });
        },
        onNotifications: (cloudNotifs) => {
          if (cloudNotifs.length === 0) return;
          notifySoundForFreshItems(cloudNotifs);
          skipNextStateBroadcastRef.current = true;
          skipNextServerPushRef.current = true;
          setState((prev) => ({
            ...prev,
            notifications: mergeNotificationsSmart(
              prev.notifications,
              cloudNotifs,
              readNotifIdsRef.current,
              unreadOverrideNotifIdsRef.current,
              clearedNotifIdsRef.current,
              clearedNotifBeforeRef.current
            ),
          }));
        },
        onSiteMeta: (cloudMeta) => {
          if (compareSemver(siteMetaRef.current.version, cloudMeta.version) > 0) {
            if (
              auth.currentUser &&
              auth.currentUser.emailVerified &&
              isExclusiveAdminUser(auth.currentUser)
            ) {
              void syncSiteMetaToCloud(siteMetaRef.current, auth.currentUser).catch(() => {});
            }
            return;
          }
          applySiteMetaIfFresher(cloudMeta, { mirrorLocal: true });
        },
      });

      unsubCallSignals = subscribeToCallSignalsInCloud(fbUser, (sig) => {
        handleCallSignalRef.current?.(sig);
      });
    });

    return () => {
      unsubAuth();
      if (unsubCloud) unsubCloud();
      if (unsubCallSignals) unsubCallSignals();
    };
  }, []);

  const mergeExternalUsers = (incoming: UserProfile[]) => {
    if (!Array.isArray(incoming) || incoming.length === 0) return;
    void upsertCachedProfiles(incoming.filter((u) => !u.isDemoSeed));
    skipNextServerPushRef.current = true;
    skipNextStateBroadcastRef.current = true;
    const activeFlags = getActiveAdminFlagOverrides();
    setState((prev) => ({
      ...prev,
      users: mergeUsersSmart(prev.users, incoming, activeFlags),
    }));
  };

  const refreshPublicUsersFromSupabase = async (): Promise<UserProfile[]> => {
    let collected: UserProfile[] = [];
    const activeUser = usersRef.current.find((u) => u.id === currentUserIdRef.current);
    const activeIds =
      isAuthenticatedRef.current && activeUser && !activeUser.isDemoSeed
        ? [activeUser.id, activeUser.uid || ''].filter(Boolean)
        : [];
    const qs = activeIds.length > 0 ? `?userIds=${encodeURIComponent(activeIds.join(','))}` : '';

    try {
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 4500);
      const res = await fetch(`/api/social/state${qs}`, {
        cache: 'no-store',
        signal: controller.signal,
      });
      window.clearTimeout(timeoutId);
      const ct = res.headers.get('content-type') || '';
      if (res.ok && ct.includes('application/json')) {
        setServerSyncAvailable(true);
        const data = (await res.json()) as {
          ok?: boolean;
          state?: {
            updatedAt?: number;
            users?: UserProfile[];
            posts?: Post[];
            stories?: StoryItem[];
            threads?: DirectThread[];
            notifications?: NotificationItem[];
            userFlagOverrides?: AdminUserFlagOverrideMap;
            deletedUserIds?: string[];
            deletedUserHandles?: string[];
          } | null;
        };
        const remote = data.state;
        if (remote?.deletedUserIds || remote?.deletedUserHandles) {
          recordDeletedUserTombstones(
            Array.isArray(remote.deletedUserIds) ? remote.deletedUserIds : [],
            Array.isArray(remote.deletedUserHandles) ? remote.deletedUserHandles : []
          );
        }
        if (remote?.userFlagOverrides && typeof remote.userFlagOverrides === 'object') {
          serverAdminFlagsRef.current = remote.userFlagOverrides;
        }
        if (remote && Array.isArray(remote.users) && Array.isArray(remote.posts)) {
          const tombstones = loadDeletedUserTombstones();
          const deletedIdSet = new Set(tombstones.ids);
          const activeFlags = getActiveAdminFlagOverrides();
          collected = mergeUsersSmart([], remote.users, activeFlags);
          void upsertCachedProfiles(collected.filter((u) => !u.isDemoSeed));
          lastServerUpdatedAtRef.current = Math.max(
            lastServerUpdatedAtRef.current,
            remote.updatedAt || Date.now()
          );
          skipNextServerPushRef.current = true;
          skipNextStateBroadcastRef.current = true;
          setState((prev) => {
            const me = prev.users.find((u) => u.id === prev.currentUserId);
            const myIds = [prev.currentUserId, me?.uid || ''].filter(Boolean);
            return {
              ...prev,
              users: mergeUsersSmart(prev.users, remote.users!, activeFlags),
              posts: mergeRecordsById(prev.posts, remote.posts!)
                .filter(
                  (p) =>
                    !deletedIdSet.has(p.authorId) &&
                    !(p.authorUid && deletedIdSet.has(p.authorUid))
                )
                .sort((a, b) => b.createdAt - a.createdAt),
              stories: Array.isArray(remote.stories)
                ? mergeRecordsById(prev.stories, remote.stories)
                    .filter(
                      (s) =>
                        !deletedIdSet.has(s.authorId) &&
                        !(s.authorUid && deletedIdSet.has(s.authorUid))
                    )
                    .sort((a, b) => b.createdAt - a.createdAt)
                : prev.stories,
              threads: Array.isArray(remote.threads)
                ? mergeThreadsSmart(
                    prev.threads,
                    remote.threads,
                    myIds,
                    threadReadWatermarkRef.current
                  )
                : prev.threads,
              notifications: Array.isArray(remote.notifications)
                ? mergeNotificationsSmart(
                    prev.notifications,
                    remote.notifications,
                    readNotifIdsRef.current,
                    unreadOverrideNotifIdsRef.current,
                    clearedNotifIdsRef.current,
                    clearedNotifBeforeRef.current
                  )
                : prev.notifications,
            };
          });
        }
      }
    } catch {
      // Static hosting without /api/social/state
    }

    if (isExclusiveAdminUser(auth.currentUser)) {
      try {
        const cloudProfiles = await fetchAllProfilesFromCloud(auth.currentUser);
        if (cloudProfiles.length > 0) {
          const activeFlags = getActiveAdminFlagOverrides();
          collected = mergeUsersSmart(collected, cloudProfiles, activeFlags);
          void upsertCachedProfiles(cloudProfiles.filter((u) => !u.isDemoSeed));
          skipNextServerPushRef.current = true;
          skipNextStateBroadcastRef.current = true;
          setState((prev) => ({
            ...prev,
            users: mergeUsersSmart(prev.users, cloudProfiles, activeFlags),
          }));
        }
      } catch {
        // Non-fatal: continue with Supabase/Node fetch
      }
    }

    const sbConfig = getBrowserSupabaseConfig();
    if (sbConfig.autoSyncUsers && sbConfig.anonKey) {
      const [sbUsers, sbPosts, sbStories, sbThreads] = await Promise.all([
        fetchPublicUsersFromSupabaseBrowser(sbConfig),
        fetchPublicPostsFromSupabaseBrowser(sbConfig),
        fetchPublicStoriesFromSupabaseBrowser(sbConfig),
        activeIds.length > 0
          ? fetchDirectThreadsForUserFromSupabaseBrowser(sbConfig, activeIds)
          : Promise.resolve([] as DirectThread[]),
      ]);
      if (sbUsers.length > 0 || sbPosts.length > 0 || sbStories.length > 0 || sbThreads.length > 0) {
        const activeFlags = getActiveAdminFlagOverrides();
        collected = mergeUsersSmart(collected, sbUsers, activeFlags);
        if (sbUsers.length > 0) {
          void upsertCachedProfiles(sbUsers.filter((u) => !u.isDemoSeed));
        }
        skipNextServerPushRef.current = true;
        skipNextStateBroadcastRef.current = true;
        setState((prev) => {
          const me = prev.users.find((u) => u.id === prev.currentUserId);
          const myIds = [prev.currentUserId, me?.uid || ''].filter(Boolean);
          return {
            ...prev,
            users: sbUsers.length > 0 ? mergeUsersSmart(prev.users, sbUsers, activeFlags) : prev.users,
            posts:
              sbPosts.length > 0
                ? mergeRecordsById(prev.posts, sbPosts).sort((a, b) => b.createdAt - a.createdAt)
                : prev.posts,
            stories:
              sbStories.length > 0
                ? mergeRecordsById(prev.stories, sbStories).sort((a, b) => b.createdAt - a.createdAt)
                : prev.stories,
            threads:
              sbThreads.length > 0
                ? mergeThreadsSmart(prev.threads, sbThreads, myIds, threadReadWatermarkRef.current)
                : prev.threads,
          };
        });
      }
    }
    return collected;
  };

  // Resolve shared profile links (?perfil=username or /@username) across instant cache, server, Supabase, and Firestore
  useEffect(() => {
    if (!pendingProfileSlug) {
      setProfileLookupLoading(false);
      return;
    }
    const cleanSlug = pendingProfileSlug.trim().toLowerCase().replace(/^@/, '');
    const rawTrimmed = pendingProfileSlug.trim().replace(/^@/, '');
    const currentUsers = usersRef.current;
    const localMatches = currentUsers.filter(
      (u) =>
        u.username.toLowerCase() === cleanSlug ||
        u.id.toLowerCase() === cleanSlug ||
        (u.uid && u.uid.toLowerCase() === cleanSlug)
    );
    const localReal = localMatches.find((u) => !u.isDemoSeed);
    const cachedSyncHit = !localReal
      ? readCachedProfilesSync().find(
          (u) =>
            u.username.toLowerCase() === cleanSlug ||
            u.id.toLowerCase() === cleanSlug ||
            (u.uid && u.uid.toLowerCase() === cleanSlug)
        )
      : undefined;
    const immediateReal = localReal || cachedSyncHit;
    const localPreferred = immediateReal || localMatches[0];

    if (cachedSyncHit) {
      skipNextServerPushRef.current = true;
      skipNextStateBroadcastRef.current = true;
      const activeFlags = getActiveAdminFlagOverrides();
      setState((prev) => ({
        ...prev,
        users: mergeUsersSmart(prev.users, [cachedSyncHit], activeFlags),
      }));
    }

    if (immediateReal) {
      setViewingProfileId(immediateReal.id);
      setProfileLookupLoading(false);
    } else if (localPreferred && siteMetaReady && !getBrowserSupabaseConfig().anonKey) {
      setViewingProfileId(localPreferred.id);
    }

    let cancelled = false;
    if (!immediateReal) {
      setProfileLookupLoading(true);
    }

    const applyResolvedUser = (
      foundUser: UserProfile,
      foundPosts: Post[] = [],
      foundStories: StoryItem[] = []
    ) => {
      if (cancelled || !foundUser?.id) return;
      void upsertCachedProfiles([foundUser]);
      skipNextServerPushRef.current = true;
      skipNextStateBroadcastRef.current = true;
      const activeFlags = getActiveAdminFlagOverrides();
      setState((prev) => ({
        ...prev,
        users: mergeUsersSmart(prev.users, [foundUser], activeFlags),
        posts:
          foundPosts.length > 0
            ? mergeRecordsById(prev.posts, foundPosts).sort((a, b) => b.createdAt - a.createdAt)
            : prev.posts,
        stories:
          foundStories.length > 0
            ? mergeRecordsById(prev.stories, foundStories).sort((a, b) => b.createdAt - a.createdAt)
            : prev.stories,
      }));
      setViewingProfileId(foundUser.id);
      setProfileLookupLoading(false);
    };

    const lookupRemoteProfile = async () => {
      if (!immediateReal) {
        const idbHit = await lookupCachedProfileInstant(rawTrimmed).catch(() => null);
        if (!cancelled && idbHit && idbHit.id) {
          applyResolvedUser(idbHit);
        }
      }

      const sbConfig = getBrowserSupabaseConfig();
      const canQuerySupabase = Boolean(sbConfig.anonKey);

      const nodePromise = fetch(`/api/social/profile/${encodeURIComponent(cleanSlug)}`)
        .then(async (res) => {
          const ct = res.headers.get('content-type') || '';
          if (!res.ok || !ct.includes('application/json')) return null;
          const data = (await res.json()) as {
            ok?: boolean;
            user?: UserProfile;
            posts?: Post[];
            stories?: StoryItem[];
          };
          return data.ok && data.user ? data : null;
        })
        .catch(() => null);

      const sbPromise = canQuerySupabase
        ? fetchPublicUserByUsernameFromSupabaseBrowser(sbConfig, rawTrimmed).catch(() => null)
        : Promise.resolve(null);

      const cloudPromise =
        auth.currentUser && auth.currentUser.emailVerified
          ? fetchUserProfileAndMediaFromCloud(rawTrimmed, auth.currentUser).catch(() => null)
          : Promise.resolve(null);

      const [nodeHit, sbHit, cloudBundle] = await Promise.all([
        nodePromise,
        sbPromise,
        cloudPromise,
      ]);

      if (cancelled) return;

      const cloudPosts = cloudBundle?.posts || [];
      const cloudStories = cloudBundle?.stories || [];

      if (nodeHit?.user) {
        applyResolvedUser(
          nodeHit.user,
          mergeRecordsById(Array.isArray(nodeHit.posts) ? nodeHit.posts : [], cloudPosts),
          mergeRecordsById(Array.isArray(nodeHit.stories) ? nodeHit.stories : [], cloudStories)
        );
        return;
      }

      let remoteUser = sbHit || cloudBundle?.user || null;

      if (!remoteUser && canQuerySupabase) {
        const allPublic = await fetchPublicUsersFromSupabaseBrowser(sbConfig).catch(() => []);
        if (cancelled) return;
        if (allPublic.length > 0) {
          void upsertCachedProfiles(allPublic.filter((u) => !u.isDemoSeed));
          remoteUser =
            allPublic.find(
              (u) =>
                u.username.toLowerCase() === cleanSlug ||
                u.id.toLowerCase() === cleanSlug ||
                (u.uid && u.uid.toLowerCase() === cleanSlug)
            ) || null;
        }
      }

      if (remoteUser && remoteUser.id) {
        const authorFilters = [remoteUser.id, remoteUser.uid || ''].filter(Boolean);
        const [sbPosts, sbStories] = canQuerySupabase
          ? await Promise.all([
              fetchPublicPostsFromSupabaseBrowser(sbConfig, authorFilters),
              fetchPublicStoriesFromSupabaseBrowser(sbConfig, authorFilters),
            ])
          : [[], []];
        if (!cancelled) {
          applyResolvedUser(
            remoteUser,
            mergeRecordsById(sbPosts, cloudPosts),
            mergeRecordsById(sbStories, cloudStories)
          );
          return;
        }
      } else if (cloudPosts.length > 0 || cloudStories.length > 0) {
        skipNextServerPushRef.current = true;
        skipNextStateBroadcastRef.current = true;
        setState((prev) => ({
          ...prev,
          posts: mergeRecordsById(prev.posts, cloudPosts).sort((a, b) => b.createdAt - a.createdAt),
          stories: mergeRecordsById(prev.stories, cloudStories).sort(
            (a, b) => b.createdAt - a.createdAt
          ),
        }));
      }

      if (!cancelled) {
        if (!siteMetaReady && !immediateReal) {
          return;
        }
        if (localPreferred) {
          setViewingProfileId(localPreferred.id);
        }
        setProfileLookupLoading(false);
      }
    };
    void lookupRemoteProfile();
    return () => {
      cancelled = true;
    };
  }, [pendingProfileSlug, siteMetaReady, runtimeConfigVersion, firebaseUser?.uid]);

  // Hydrate visited profile's photos, Reels, stories & fresh profile metadata on openProfile / navigation
  const hydrateProfileMediaForTarget = async (identifier: string) => {
    const clean = identifier.trim().replace(/^@/, '');
    if (!clean) return;
    setProfileMediaLoading(true);
    try {
      const existingUser =
        usersRef.current.find(
          (u) =>
            u.id === clean ||
            u.uid === clean ||
            u.username.toLowerCase() === clean.toLowerCase()
        ) || null;
      const sbConfig = getBrowserSupabaseConfig();
      const canQuerySupabase = Boolean(sbConfig.anonKey);
      const authorFilters = Array.from(
        new Set([clean, existingUser?.id, existingUser?.uid].filter((v): v is string => Boolean(v)))
      );

      const nodePromise = fetch(`/api/social/profile/${encodeURIComponent(existingUser?.username || clean)}`)
        .then(async (res) => {
          const ct = res.headers.get('content-type') || '';
          if (!res.ok || !ct.includes('application/json')) return null;
          const data = (await res.json()) as {
            ok?: boolean;
            user?: UserProfile;
            posts?: Post[];
            stories?: StoryItem[];
          };
          return data.ok ? data : null;
        })
        .catch(() => null);

      const cloudPromise =
        auth.currentUser && auth.currentUser.emailVerified
          ? fetchUserProfileAndMediaFromCloud(existingUser?.username || clean, auth.currentUser).catch(
              () => null
            )
          : Promise.resolve(null);

      const sbPostsPromise =
        canQuerySupabase && authorFilters.length > 0
          ? fetchPublicPostsFromSupabaseBrowser(sbConfig, authorFilters).catch(() => [] as Post[])
          : Promise.resolve([] as Post[]);

      const sbStoriesPromise =
        canQuerySupabase && authorFilters.length > 0
          ? fetchPublicStoriesFromSupabaseBrowser(sbConfig, authorFilters).catch(
              () => [] as StoryItem[]
            )
          : Promise.resolve([] as StoryItem[]);

      const sbUserPromise =
        canQuerySupabase && !existingUser
          ? fetchPublicUserByUsernameFromSupabaseBrowser(sbConfig, clean).catch(() => null)
          : Promise.resolve(null);

      const [nodeHit, cloudBundle, sbPosts, sbStories, sbUser] = await Promise.all([
        nodePromise,
        cloudPromise,
        sbPostsPromise,
        sbStoriesPromise,
        sbUserPromise,
      ]);

      const mergedUsers = [nodeHit?.user, sbUser, cloudBundle?.user].filter(
        (u): u is UserProfile => Boolean(u && u.id)
      );
      const mergedPosts = mergeRecordsById(
        mergeRecordsById(Array.isArray(nodeHit?.posts) ? nodeHit!.posts! : [], sbPosts),
        cloudBundle?.posts || []
      );
      const mergedStories = mergeRecordsById(
        mergeRecordsById(Array.isArray(nodeHit?.stories) ? nodeHit!.stories! : [], sbStories),
        cloudBundle?.stories || []
      );

      if (mergedUsers.length > 0 || mergedPosts.length > 0 || mergedStories.length > 0) {
        if (mergedUsers.length > 0) {
          void upsertCachedProfiles(mergedUsers.filter((u) => !u.isDemoSeed));
        }
        const activeFlags = getActiveAdminFlagOverrides();
        skipNextServerPushRef.current = true;
        skipNextStateBroadcastRef.current = true;
        setState((prev) => ({
          ...prev,
          users: mergedUsers.length > 0 ? mergeUsersSmart(prev.users, mergedUsers, activeFlags) : prev.users,
          posts:
            mergedPosts.length > 0
              ? mergeRecordsById(prev.posts, mergedPosts).sort((a, b) => b.createdAt - a.createdAt)
              : prev.posts,
          stories:
            mergedStories.length > 0
              ? mergeRecordsById(prev.stories, mergedStories).sort(
                  (a, b) => b.createdAt - a.createdAt
                )
              : prev.stories,
        }));
      }
    } finally {
      setProfileMediaLoading(false);
    }
  };

  useEffect(() => {
    if (activeNav !== 'profile' || !viewingProfileId) return;
    void hydrateProfileMediaForTarget(viewingProfileId);
  }, [activeNav, viewingProfileId, firebaseUser?.uid, runtimeConfigVersion]);

  useEffect(() => {
    if (!selectedPostId) return;
    const matchedPost = state.posts.find((p) => p.id === selectedPostId);
    const matchedAuthor = matchedPost ? getUserById(matchedPost.authorId) : undefined;
    if (matchedPost && matchedAuthor) return;

    let cancelled = false;
    fetch(`/api/social/post/${encodeURIComponent(selectedPostId)}`, { cache: 'no-store' })
      .then(async (res) => {
        const ct = res.headers.get('content-type') || '';
        if (!res.ok || !ct.includes('application/json')) return null;
        return (await res.json()) as {
          ok?: boolean;
          post?: Post;
          author?: UserProfile | null;
        };
      })
      .then((data) => {
        if (cancelled || !data?.ok || !data.post?.id) return;
        const activeFlags = getActiveAdminFlagOverrides();
        if (data.author && !data.author.isDemoSeed) {
          void upsertCachedProfiles([data.author]);
        }
        skipNextServerPushRef.current = true;
        skipNextStateBroadcastRef.current = true;
        setState((prev) => ({
          ...prev,
          users: data.author
            ? mergeUsersSmart(prev.users, [data.author], activeFlags)
            : prev.users,
          posts: mergeRecordsById(prev.posts, [data.post!]).sort(
            (a, b) => b.createdAt - a.createdAt
          ),
        }));
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [selectedPostId, state.posts, state.users]);

  // Hydrate offline Cache Storage feed snapshot on startup (ensures feed renders offline even if localStorage was compact)
  useEffect(() => {
    let active = true;
    void readFeedCacheSnapshot().then((cached) => {
      if (!active || !cached) return;
      const activeFlags = getActiveAdminFlagOverrides();
      skipNextStateBroadcastRef.current = true;
      setState((prev) => {
        const nextUsers =
          Array.isArray(cached.users) && cached.users.length > 0
            ? mergeUsersSmart(prev.users, cached.users, activeFlags)
            : prev.users;
        const nextPosts =
          Array.isArray(cached.posts) && cached.posts.length > 0
            ? mergeRecordsById(prev.posts, cached.posts).sort((a, b) => b.createdAt - a.createdAt)
            : prev.posts;
        const nextStories =
          Array.isArray(cached.stories) && cached.stories.length > 0
            ? mergeRecordsById(prev.stories, cached.stories).sort((a, b) => b.createdAt - a.createdAt)
            : prev.stories;
        return {
          ...prev,
          users: nextUsers,
          posts: nextPosts,
          stories: nextStories,
        };
      });
    });
    return () => {
      active = false;
    };
  }, []);

  // Node server + Supabase cross-device sync (decoupled so fast Node updates never block on Supabase)
  useEffect(() => {
    let active = true;
    const pullServerState = async () => {
      if (pullServerStateInFlightRef.current) return;
      pullServerStateInFlightRef.current = true;
      try {
        const activeUser = usersRef.current.find((u) => u.id === currentUserIdRef.current);
        const activeIds =
          isAuthenticatedRef.current && activeUser && !activeUser.isDemoSeed
            ? [activeUser.id, activeUser.uid || ''].filter(Boolean)
            : [];
        const qs = activeIds.length > 0 ? `?userIds=${encodeURIComponent(activeIds.join(','))}` : '';
        const sbConfig = getBrowserSupabaseConfig();

        const nodePromise = (async () => {
          try {
            const controller = new AbortController();
            const timeoutId = window.setTimeout(() => controller.abort(), 4500);
            const res = await fetch(`/api/social/state${qs}`, {
              cache: 'no-store',
              signal: controller.signal,
            });
            window.clearTimeout(timeoutId);
            const ct = res.headers.get('content-type') || '';
            if (!res.ok || !ct.includes('application/json')) return;
            const nodeData = (await res.json()) as {
              ok?: boolean;
              state?: {
                updatedAt?: number;
                users?: UserProfile[];
                posts?: Post[];
                stories?: StoryItem[];
                threads?: DirectThread[];
                notifications?: NotificationItem[];
                userFlagOverrides?: AdminUserFlagOverrideMap;
                deletedUserIds?: string[];
                deletedUserHandles?: string[];
              } | null;
            };
            if (!active || !nodeData?.ok) return;
            setServerSyncAvailable(true);
            const remote = nodeData.state;
            if (remote?.deletedUserIds || remote?.deletedUserHandles) {
              recordDeletedUserTombstones(
                Array.isArray(remote.deletedUserIds) ? remote.deletedUserIds : [],
                Array.isArray(remote.deletedUserHandles) ? remote.deletedUserHandles : []
              );
            }
            if (remote?.userFlagOverrides && typeof remote.userFlagOverrides === 'object') {
              serverAdminFlagsRef.current = remote.userFlagOverrides;
            }
            if (remote && Array.isArray(remote.users) && Array.isArray(remote.posts)) {
              const tombstones = loadDeletedUserTombstones();
              const deletedIdSet = new Set(tombstones.ids);
              const isNewerTimestamp =
                !remote.updatedAt || remote.updatedAt > lastServerUpdatedAtRef.current;
              const hasUnseenUsers = remote.users.some(
                (ru) =>
                  !isUserTombstoned(ru, tombstones) &&
                  !usersRef.current.some(
                    (lu) =>
                      lu.id === ru.id ||
                      (!ru.isDemoSeed &&
                        !lu.isDemoSeed &&
                        lu.username.toLowerCase() === ru.username.toLowerCase())
                  )
              );
              const hasUnseenPosts = remote.posts.some(
                (rp) =>
                  !deletedIdSet.has(rp.authorId) &&
                  !(rp.authorUid && deletedIdSet.has(rp.authorUid)) &&
                  !postsRef.current.some((lp) => lp.id === rp.id)
              );
              const hasUnseenNotifications =
                Array.isArray(remote.notifications) &&
                remote.notifications.some(
                  (rn) => rn?.id && !notificationsRef.current.some((ln) => ln.id === rn.id)
                );
              if (Array.isArray(remote.notifications)) {
                notifySoundForFreshItems(remote.notifications);
              }
              if (isNewerTimestamp || hasUnseenUsers || hasUnseenPosts || hasUnseenNotifications) {
                if (remote.updatedAt) {
                  lastServerUpdatedAtRef.current = Math.max(
                    lastServerUpdatedAtRef.current,
                    remote.updatedAt
                  );
                }
                const activeFlags = getActiveAdminFlagOverrides();
                void upsertCachedProfiles(
                  remote.users.filter((u) => !u.isDemoSeed && !isUserTombstoned(u, tombstones))
                );
                skipNextServerPushRef.current = true;
                skipNextStateBroadcastRef.current = true;
                setState((prev) => {
                  const me = prev.users.find((u) => u.id === prev.currentUserId);
                  const myIds = [prev.currentUserId, me?.uid || ''].filter(Boolean);
                  return {
                    ...prev,
                    users: mergeUsersSmart(prev.users, remote.users!, activeFlags),
                    posts: mergeRecordsById(prev.posts, remote.posts!)
                      .filter(
                        (p) =>
                          !deletedIdSet.has(p.authorId) &&
                          !(p.authorUid && deletedIdSet.has(p.authorUid))
                      )
                      .sort((a, b) => b.createdAt - a.createdAt),
                    stories: Array.isArray(remote.stories)
                      ? mergeRecordsById(prev.stories, remote.stories)
                          .filter(
                            (s) =>
                              !deletedIdSet.has(s.authorId) &&
                              !(s.authorUid && deletedIdSet.has(s.authorUid))
                          )
                          .sort((a, b) => b.createdAt - a.createdAt)
                      : prev.stories,
                    threads: Array.isArray(remote.threads)
                      ? mergeThreadsSmart(
                          prev.threads,
                          remote.threads,
                          myIds,
                          threadReadWatermarkRef.current
                        )
                      : prev.threads,
                    notifications: Array.isArray(remote.notifications)
                      ? mergeNotificationsSmart(
                          prev.notifications,
                          remote.notifications,
                          readNotifIdsRef.current,
                          unreadOverrideNotifIdsRef.current,
                          clearedNotifIdsRef.current,
                          clearedNotifBeforeRef.current
                        )
                      : prev.notifications,
                  };
                });
              }
            }
          } catch {
            // Non-fatal Node poll error
          }
        })();

        const sbPromise =
          sbConfig.autoSyncUsers && sbConfig.anonKey
            ? Promise.all([
                fetchPublicUsersFromSupabaseBrowser(sbConfig).catch(() => [] as UserProfile[]),
                fetchPublicPostsFromSupabaseBrowser(sbConfig).catch(() => [] as Post[]),
                fetchPublicStoriesFromSupabaseBrowser(sbConfig).catch(() => [] as StoryItem[]),
                activeIds.length > 0
                  ? fetchDirectThreadsForUserFromSupabaseBrowser(sbConfig, activeIds).catch(
                      () => [] as DirectThread[]
                    )
                  : Promise.resolve([] as DirectThread[]),
              ])
                .then(([sbUsers, sbPosts, sbStories, sbThreads]) => {
                  if (!active) return;
                  const tombstones = loadDeletedUserTombstones();
                  const deletedIdSet = new Set(tombstones.ids);
                  const filteredSbUsers = sbUsers.filter((u) => !isUserTombstoned(u, tombstones));
                  const filteredSbPosts = sbPosts.filter(
                    (p) =>
                      !deletedIdSet.has(p.authorId) &&
                      !(p.authorUid && deletedIdSet.has(p.authorUid))
                  );
                  const filteredSbStories = sbStories.filter(
                    (s) =>
                      !deletedIdSet.has(s.authorId) &&
                      !(s.authorUid && deletedIdSet.has(s.authorUid))
                  );
                  if (
                    filteredSbUsers.length > 0 ||
                    filteredSbPosts.length > 0 ||
                    filteredSbStories.length > 0 ||
                    sbThreads.length > 0
                  ) {
                    const activeFlags = getActiveAdminFlagOverrides();
                    if (filteredSbUsers.length > 0) {
                      void upsertCachedProfiles(filteredSbUsers.filter((u) => !u.isDemoSeed));
                    }
                    skipNextServerPushRef.current = true;
                    skipNextStateBroadcastRef.current = true;
                    setState((prev) => {
                      const me = prev.users.find((u) => u.id === prev.currentUserId);
                      const myIds = [prev.currentUserId, me?.uid || ''].filter(Boolean);
                      return {
                        ...prev,
                        users:
                          filteredSbUsers.length > 0
                            ? mergeUsersSmart(prev.users, filteredSbUsers, activeFlags)
                            : prev.users,
                        posts:
                          filteredSbPosts.length > 0
                            ? mergeRecordsById(prev.posts, filteredSbPosts).sort(
                                (a, b) => b.createdAt - a.createdAt
                              )
                            : prev.posts,
                        stories:
                          filteredSbStories.length > 0
                            ? mergeRecordsById(prev.stories, filteredSbStories).sort(
                                (a, b) => b.createdAt - a.createdAt
                              )
                            : prev.stories,
                        threads:
                          sbThreads.length > 0
                            ? mergeThreadsSmart(
                                prev.threads,
                                sbThreads,
                                myIds,
                                threadReadWatermarkRef.current
                              )
                            : prev.threads,
                      };
                    });
                  }
                })
                .catch(() => {})
            : Promise.resolve();

        await Promise.allSettled([nodePromise, sbPromise]);
      } finally {
        pullServerStateInFlightRef.current = false;
      }
    };
    pullServerStateNowRef.current = pullServerState;
    void pullServerState();
    const timer = window.setInterval(() => {
      void pullServerState();
    }, 3000);
    return () => {
      active = false;
      pullServerStateNowRef.current = null;
      window.clearInterval(timer);
    };
  }, [runtimeConfigVersion, state.currentUserId, state.isAuthenticated]);

  // Fast decoupled Messenger sync loop (messages + read receipts + live typing indicator)
  useEffect(() => {
    if (!state.isAuthenticated) return;
    const activeUser = usersRef.current.find((u) => u.id === currentUserIdRef.current);
    if (!activeUser || activeUser.isDemoSeed) return;
    const activeIds = [activeUser.id, activeUser.uid || ''].filter(Boolean);
    if (activeIds.length === 0) return;

    let active = true;
    const intervalMs = activeNav === 'messages' ? 900 : 4000;

    const applyIncomingThreads = (incomingThreads: DirectThread[]) => {
      if (!active || incomingThreads.length === 0) return;
      skipNextServerPushRef.current = true;
      skipNextStateBroadcastRef.current = true;
      setState((prev) => {
        const me = prev.users.find((u) => u.id === prev.currentUserId);
        const myIds = [prev.currentUserId, me?.uid || ''].filter(Boolean);
        const merged = mergeThreadsSmart(
          prev.threads,
          incomingThreads,
          myIds,
          threadReadWatermarkRef.current
        );
        const sig = (list: DirectThread[]) =>
          list
            .map((t) => {
              const last = t.messages[t.messages.length - 1];
              const lastReadLen = last?.readBy?.length || 0;
              const statusSig = last?.deliveryStatus || 'sent';
              const reactCount = t.messages.reduce(
                (acc, m) => acc + Object.keys(m.reactions || {}).length + (m.reaction ? 1 : 0),
                0
              );
                const deletedSig = t.messages.reduce(
                  (acc, m) => acc + (m.deletedForAll ? 1 : 0) + (m.deletedFor?.length || 0),
                  0
                );
              return `${t.id}:${t.messages.length}:${t.unreadBy.join(',')}:${lastReadLen}:${statusSig}:${reactCount}:${deletedSig}`;
            })
            .join('|');
        if (sig(merged) === sig(prev.threads)) {
          return prev;
        }
        return { ...prev, threads: merged };
      });
    };

    const pullMessagesAndTyping = async () => {
      const qs = `?userIds=${encodeURIComponent(activeIds.join(','))}`;
      const sbConfig = getBrowserSupabaseConfig();

      const nodeMsgsPromise = fetch(`/api/social/messages${qs}`, { cache: 'no-store' })
        .then(async (r) => {
          if (!r.ok || !r.headers.get('content-type')?.includes('application/json')) return;
          const nodeMsgsRes = (await r.json()) as { ok?: boolean; threads?: DirectThread[] };
          if (Array.isArray(nodeMsgsRes?.threads)) {
            applyIncomingThreads(nodeMsgsRes.threads);
          }
        })
        .catch(() => {});

      const typingPromise =
        activeNav === 'messages'
          ? fetch(`/api/social/typing${qs}`, { cache: 'no-store' })
              .then(async (r) => {
                if (!r.ok || !r.headers.get('content-type')?.includes('application/json')) return;
                const typingRes = (await r.json()) as { ok?: boolean; typingFromIds?: string[] };
                if (!active || !typingRes?.ok || !Array.isArray(typingRes.typingFromIds)) return;
                const now = Date.now();
                setTypingByUserId((prev) => {
                  const next: Record<string, number> = {};
                  for (const [k, ts] of Object.entries(prev)) {
                    if (now - ts < 1600 && !isUserBlocked(k)) {
                      next[k] = ts;
                    }
                  }
                  for (const id of typingRes.typingFromIds!) {
                    if (!isUserBlocked(id)) {
                      next[id] = now;
                    }
                  }
                  const prevKeys = Object.keys(prev);
                  const nextKeys = Object.keys(next);
                  if (
                    prevKeys.length === nextKeys.length &&
                    nextKeys.every((k) => prev[k] !== undefined && now - prev[k] < 900)
                  ) {
                    return prev;
                  }
                  return next;
                });
              })
              .catch(() => {})
          : Promise.resolve();

      const sbThreadsPromise = sbConfig.anonKey
        ? fetchDirectThreadsForUserFromSupabaseBrowser(sbConfig, activeIds)
            .then((sbThreads) => {
              applyIncomingThreads(sbThreads);
            })
            .catch(() => {})
        : Promise.resolve();

      await Promise.allSettled([nodeMsgsPromise, typingPromise, sbThreadsPromise]);
    };

    pullMessagesNowRef.current = pullMessagesAndTyping;
    void pullMessagesAndTyping();
    const timer = window.setInterval(() => {
      void pullMessagesAndTyping();
    }, intervalMs);
    const onWake = () => {
      void pullMessagesAndTyping();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void pullMessagesAndTyping();
      }
    };
    window.addEventListener('focus', onWake);
    window.addEventListener('online', onWake);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      active = false;
      pullMessagesNowRef.current = null;
      window.clearInterval(timer);
      window.removeEventListener('focus', onWake);
      window.removeEventListener('online', onWake);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [activeNav, state.isAuthenticated, state.currentUserId, firebaseUser?.uid, serverSyncAvailable, runtimeConfigVersion]);

  // Real-time WebSocket signaling + HTTP polling fallback for instant DM & WebRTC Calls
  useEffect(() => {
    if (!state.isAuthenticated) {
      wsHandleRef.current?.close();
      wsHandleRef.current = null;
      wsConnectedRef.current = false;
      return;
    }
    const activeUser = usersRef.current.find((u) => u.id === currentUserIdRef.current);
    if (!activeUser || activeUser.isDemoSeed) {
      wsHandleRef.current?.close();
      wsHandleRef.current = null;
      wsConnectedRef.current = false;
      return;
    }
    const activeIds = Array.from(new Set([activeUser.id, activeUser.uid || ''].filter(Boolean)));
    if (activeIds.length === 0) return;

    let active = true;
    const handle = connectRealtimeSocket(
      activeIds,
      (event) => {
        if (!active) return;
        if (event.type === 'call_signal' && event.signal) {
          handleCallSignalRef.current?.(event.signal);
        } else if (event.type === 'chat_message') {
          if (event.senderId) {
            const senderObj = usersRef.current.find(
              (u) => u.id === event.senderId || u.uid === event.senderId
            );
            setTypingByUserId((prev) => {
              if (
                !prev[event.senderId] &&
                !(senderObj?.id && prev[senderObj.id]) &&
                !(senderObj?.uid && prev[senderObj.uid])
              ) {
                return prev;
              }
              const next = { ...prev };
              delete next[event.senderId];
              if (senderObj?.id) delete next[senderObj.id];
              if (senderObj?.uid) delete next[senderObj.uid];
              return next;
            });
          }
          if (event.message && event.threadId) {
            const incomingMsg = event.message;
            const incomingThreadId = event.threadId;
            const incomingSenderId = event.senderId;
            const incomingRecipientId = event.recipientId;
            const incomingUpdatedAt =
              event.threadUpdatedAt || incomingMsg.createdAt || Date.now();
            skipNextServerPushRef.current = true;
            skipNextStateBroadcastRef.current = true;
            setState((prev) => {
              const me = prev.users.find((u) => u.id === prev.currentUserId);
              const myIds = [prev.currentUserId, me?.uid || ''].filter(Boolean);
              const myIdSet = new Set(myIds);
              const isFromMe = myIdSet.has(incomingSenderId);
              const syntheticThread: DirectThread = {
                id: incomingThreadId,
                participantIds: Array.from(
                  new Set([incomingSenderId, incomingRecipientId].filter(Boolean))
                ),
                messages: [incomingMsg],
                unreadBy: !isFromMe && incomingRecipientId ? [incomingRecipientId] : [],
                updatedAt: incomingUpdatedAt,
              };
              return {
                ...prev,
                threads: mergeThreadsSmart(
                  prev.threads,
                  [syntheticThread],
                  myIds,
                  threadReadWatermarkRef.current
                ),
              };
            });
          } else {
            void pullMessagesNowRef.current?.();
          }
        } else if (event.type === 'chat_read') {
          void pullMessagesNowRef.current?.();
        } else if (event.type === 'chat_message_updated' && event.threadId && event.messageId) {
          skipNextServerPushRef.current = true;
          skipNextStateBroadcastRef.current = true;
          setState((prev) => ({
            ...prev,
            threads: prev.threads.map((t) => {
              if (t.id !== event.threadId) return t;
              const nextMessages = t.messages.map((m) => {
                if (m.id !== event.messageId) return m;
                if (event.scope === 'everyone' || event.deletedForAll) {
                  return {
                    id: m.id,
                    senderId: m.senderId,
                    text: '',
                    readBy: m.readBy,
                    seenAt: m.seenAt,
                    deletedFor: m.deletedFor,
                    deletedForAll: true,
                    deletedAt: event.deletedAt || Date.now(),
                    deletedBy: event.deletedBy,
                    createdAt: m.createdAt,
                  };
                }
                const nextDeletedFor = Array.from(
                  new Set([...(m.deletedFor || []), ...(event.deletedFor || [])])
                );
                return { ...m, deletedFor: nextDeletedFor };
              });
              return { ...t, messages: nextMessages };
            }),
          }));
        } else if (event.type === 'notification_new' && Array.isArray(event.notifications)) {
          if (event.notifications.length > 0) {
            notifySoundForFreshItems(event.notifications);
            skipNextServerPushRef.current = true;
            skipNextStateBroadcastRef.current = true;
            setState((prev) => ({
              ...prev,
              notifications: mergeNotificationsSmart(
                prev.notifications,
                event.notifications,
                readNotifIdsRef.current,
                unreadOverrideNotifIdsRef.current,
                clearedNotifIdsRef.current,
                clearedNotifBeforeRef.current
              ),
            }));
          }
        } else if (event.type === 'social_update') {
          void pullServerStateNowRef.current?.();
        } else if (event.type === 'site_meta_update') {
          if (event.clearCaches && typeof window !== 'undefined') {
            if ('caches' in window) {
              void window.caches
                .keys()
                .then((keys) =>
                  Promise.all(
                    keys
                      .filter((k) => k.startsWith('lumina-') || k.includes('workbox'))
                      .map((k) => window.caches.delete(k))
                  )
                )
                .catch(() => {});
            }
            if ('serviceWorker' in navigator) {
              void navigator.serviceWorker
                .getRegistrations()
                .then((regs) => regs.forEach((r) => void r.update().catch(() => {})))
                .catch(() => {});
            }
          }
          const nextVer = typeof event.version === 'string' ? event.version : '';
          if (nextVer && nextVer !== siteMetaRef.current.version) {
            showToast(`Versão v${nextVer} aplicada no site`);
          }
          void refreshSiteMeta();
          void pullServerStateNowRef.current?.();
        } else if (event.type === 'presence_update' && event.userId) {
          skipNextServerPushRef.current = true;
          skipNextStateBroadcastRef.current = true;
          setState((prev) => ({
            ...prev,
            users: prev.users.map((u) => {
              const matches =
                u.id === event.userId ||
                (event.uid && (u.uid === event.uid || u.id === event.uid));
              if (!matches) return u;
              return {
                ...u,
                isOnline: event.isOnline,
                lastActiveAtMs: event.lastActiveAtMs,
              };
            }),
          }));
        } else if (event.type === 'chat_typing' && event.fromUserId) {
          if (
            isUserBlocked(event.fromUserId) ||
            (event.fromUid && isUserBlocked(event.fromUid))
          ) {
            return;
          }
          setTypingByUserId((prev) => {
            const next = { ...prev };
            const now = Date.now();
            if (event.isTyping) {
              next[event.fromUserId] = now;
              if (event.fromUid) next[event.fromUid] = now;
            } else {
              delete next[event.fromUserId];
              if (event.fromUid) delete next[event.fromUid];
            }
            return next;
          });
        }
      },
      (connected) => {
        wsConnectedRef.current = connected;
      }
    );
    wsHandleRef.current = handle;

    // Pull server-persisted blocked list for current user
    void (async () => {
      try {
        const res = await fetch(
          `/api/social/blocks?userId=${encodeURIComponent(activeUser.id)}`
        );
        if (res.ok && res.headers.get('content-type')?.includes('application/json')) {
          const data = (await res.json()) as { ok?: boolean; blockedIds?: string[] };
          if (active && data.ok && Array.isArray(data.blockedIds)) {
            setChatPrefs((prev) => {
              const existing = prev.blockedByUser[activeUser.id] || [];
              const merged = Array.from(new Set([...existing, ...data.blockedIds!]));
              const nextStore = {
                ...prev,
                blockedByUser: { ...prev.blockedByUser, [activeUser.id]: merged },
              };
              saveChatPrefs(nextStore);
              return nextStore;
            });
          }
        }
      } catch {
        // Ignore on static hosting
      }
    })();

    // HTTP REST polling fallback for call signals (catches cross-device calls reliably)
    const pollCallSignals = async () => {
      if (!active) return;
      try {
        const res = await fetch(
          `/api/social/calls/poll?userIds=${encodeURIComponent(activeIds.join(','))}`
        );
        if (!res.ok || !res.headers.get('content-type')?.includes('application/json')) return;
        const data = (await res.json()) as { ok?: boolean; signals?: CallSignalPayload[] };
        if (active && data.ok && Array.isArray(data.signals)) {
          for (const sig of data.signals) {
            handleCallSignalRef.current?.(sig);
          }
        }
      } catch {
        // Ignore on static hosting
      }
    };

    void pollCallSignals();
    const callPollTimer = window.setInterval(() => {
      void pollCallSignals();
    }, 1000);

    return () => {
      active = false;
      window.clearInterval(callPollTimer);
      handle.close();
      if (wsHandleRef.current === handle) {
        wsHandleRef.current = null;
      }
      wsConnectedRef.current = false;
    };
  }, [state.isAuthenticated, state.currentUserId, firebaseUser?.uid, runtimeConfigVersion]);

  // Real-time online/offline presence heartbeat for real authenticated users
  useEffect(() => {
    if (!state.isAuthenticated) return;
    const activeUser = usersRef.current.find((u) => u.id === currentUserIdRef.current);
    if (!activeUser || activeUser.isDemoSeed) return;

    const profileId = activeUser.id;
    const profileUid = activeUser.uid;

    const sendPresence = (online: boolean, useBeacon = false) => {
      const now = Date.now();
      skipNextServerPushRef.current = true;
      setState((prev) => ({
        ...prev,
        users: prev.users.map((u) =>
          u.id === profileId ? { ...u, isOnline: online, lastActiveAtMs: now } : u
        ),
      }));

      const payload = JSON.stringify({
        userId: profileId,
        uid: profileUid,
        isOnline: online,
      });

      if (useBeacon && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
        try {
          navigator.sendBeacon('/api/social/presence', new Blob([payload], { type: 'text/plain' }));
        } catch {
          // Ignore beacon errors on static hosts
        }
      } else {
        void fetch('/api/social/presence', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
          keepalive: !online,
        }).catch(() => {});
      }

      if (auth.currentUser && auth.currentUser.emailVerified) {
        void updateUserPresenceInCloud(profileId, online, auth.currentUser).catch(() => {});
      }
    };

    sendPresence(true);

    const heartbeatTimer = window.setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState !== 'hidden') {
        sendPresence(true);
      }
    }, 20_000);

    const onVisibilityOrFocus = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        sendPresence(true);
      }
    };

    const onOfflineOrUnload = () => {
      sendPresence(false, true);
    };

    window.addEventListener('focus', onVisibilityOrFocus);
    window.addEventListener('online', onVisibilityOrFocus);
    document.addEventListener('visibilitychange', onVisibilityOrFocus);
    window.addEventListener('beforeunload', onOfflineOrUnload);
    window.addEventListener('pagehide', onOfflineOrUnload);

    return () => {
      window.clearInterval(heartbeatTimer);
      window.removeEventListener('focus', onVisibilityOrFocus);
      window.removeEventListener('online', onVisibilityOrFocus);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      window.removeEventListener('beforeunload', onOfflineOrUnload);
      window.removeEventListener('pagehide', onOfflineOrUnload);
    };
  }, [state.isAuthenticated, state.currentUserId, firebaseUser?.uid]);

  // Cross-tab real-time synchronization for real user messages, posts, and profiles
  useEffect(() => {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(REALTIME_CHANNEL);
      channelRef.current = ch;
      ch.onmessage = (event: MessageEvent) => {
        const payload = event.data as {
          senderTabId?: string;
          type?: string;
          users?: UserProfile[];
          posts?: Post[];
          stories?: StoryItem[];
          threads?: DirectThread[];
          notifications?: NotificationItem[];
          invites?: InviteRecord[];
          siteMeta?: SiteMeta;
          fromUserId?: string;
          fromUid?: string;
          toUserId?: string;
          isTyping?: boolean;
          signal?: CallSignalPayload;
        };
        if (!payload || payload.senderTabId === tabIdRef.current) return;
        if (payload.type === 'call_signal' && payload.signal) {
          handleCallSignalRef.current?.(payload.signal);
          return;
        }
        if (payload.type === 'typing_sync' && payload.fromUserId) {
          if (
            isUserBlocked(payload.fromUserId) ||
            (payload.fromUid && isUserBlocked(payload.fromUid))
          ) {
            return;
          }
          const me = usersRef.current.find((u) => u.id === currentUserIdRef.current);
          const myIds = new Set([currentUserIdRef.current, me?.uid || ''].filter(Boolean));
          const toUid = (payload as { toUid?: string }).toUid;
          if (
            (!payload.toUserId && !toUid) ||
            (payload.toUserId && myIds.has(payload.toUserId)) ||
            (toUid && myIds.has(toUid))
          ) {
            setTypingByUserId((prev) => {
              const next = { ...prev };
              const now = Date.now();
              if (payload.isTyping) {
                next[payload.fromUserId!] = now;
                if (payload.fromUid) next[payload.fromUid] = now;
              } else {
                delete next[payload.fromUserId!];
                if (payload.fromUid) delete next[payload.fromUid];
              }
              return next;
            });
          }
          return;
        }
        if (payload.type === 'state_sync') {
          skipNextStateBroadcastRef.current = true;
          setState((prev) => {
            const me = prev.users.find((u) => u.id === prev.currentUserId);
            const myIds = [prev.currentUserId, me?.uid || ''].filter(Boolean);
            return {
              ...prev,
              users: Array.isArray(payload.users) ? payload.users : prev.users,
              posts: Array.isArray(payload.posts) ? payload.posts : prev.posts,
              stories: Array.isArray(payload.stories) ? payload.stories : prev.stories,
              threads: Array.isArray(payload.threads)
                ? mergeThreadsSmart(
                    prev.threads,
                    payload.threads,
                    myIds,
                    threadReadWatermarkRef.current
                  )
                : prev.threads,
              notifications: Array.isArray(payload.notifications)
                ? mergeNotificationsSmart(
                    prev.notifications,
                    payload.notifications,
                    readNotifIdsRef.current,
                    unreadOverrideNotifIdsRef.current
                  )
                : prev.notifications,
            };
          });
        } else if (payload.type === 'invites_sync' && Array.isArray(payload.invites)) {
          skipNextInvitesBroadcastRef.current = true;
          setInvites(payload.invites);
        } else if (payload.type === 'sitemeta_sync' && payload.siteMeta) {
          applySiteMetaIfFresher(payload.siteMeta, { mirrorLocal: false });
        }
      };
    }

    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue) as PersistedState;
          if (parsed && Array.isArray(parsed.users)) {
            skipNextStateBroadcastRef.current = true;
            setState((prev) => {
              const me = prev.users.find((u) => u.id === prev.currentUserId);
              const myIds = [prev.currentUserId, me?.uid || ''].filter(Boolean);
              return {
                ...prev,
                users: parsed.users,
                posts: parsed.posts,
                stories: parsed.stories,
                threads: mergeThreadsSmart(
                  prev.threads,
                  parsed.threads || [],
                  myIds,
                  threadReadWatermarkRef.current
                ),
                notifications: mergeNotificationsSmart(
                  prev.notifications,
                  parsed.notifications || [],
                  readNotifIdsRef.current,
                  unreadOverrideNotifIdsRef.current
                ),
              };
            });
          }
        } catch {
          // Ignore malformed storage event
        }
      } else if (e.key === INVITES_KEY && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue);
          if (Array.isArray(parsed)) {
            skipNextInvitesBroadcastRef.current = true;
            setInvites(parsed);
          }
        } catch {
          // Ignore
        }
      } else if (e.key === 'lumina_admin_local_state_v1') {
        refreshSiteMeta();
      }
    };

    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('storage', onStorage);
      channelRef.current?.close();
      channelRef.current = null;
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (state.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [state.theme]);

  const latestStateRef = useRef(state);
  latestStateRef.current = state;

  const persistLocalStorageNow = (snapshot: PersistedState) => {
    void writeFeedCacheSnapshot(snapshot);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
    } catch {
      try {
        const compactState: PersistedState = {
          ...snapshot,
          posts: snapshot.posts.map((p) => ({
            ...p,
            media: p.media.map((m) => ({
              ...m,
              url:
                m.url.startsWith('data:video/') && m.url.length > 750_000
                  ? SEED_POSTS[0].media[0].url
                  : m.url,
            })),
          })),
          threads: snapshot.threads.map((t) => ({
            ...t,
            messages: t.messages.map((m) => ({
              ...m,
              videoUrl: m.videoUrl && m.videoUrl.length > 500_000 ? undefined : m.videoUrl,
              audioUrl: m.audioUrl && m.audioUrl.length > 500_000 ? undefined : m.audioUrl,
              fileUrl: m.fileUrl && m.fileUrl.length > 350_000 ? undefined : m.fileUrl,
            })),
          })),
        };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(compactState));
      } catch {
        // Keep running smoothly in memory
      }
    }
  };

  useEffect(() => {
    const handleFlush = () => {
      persistLocalStorageNow(latestStateRef.current);
      const realUsers = latestStateRef.current.users.filter((u) => !u.isDemoSeed);
      if (realUsers.length > 0) {
        void upsertCachedProfiles(realUsers);
      }
    };
    window.addEventListener('beforeunload', handleFlush);
    window.addEventListener('pagehide', handleFlush);
    return () => {
      window.removeEventListener('beforeunload', handleFlush);
      window.removeEventListener('pagehide', handleFlush);
    };
  }, []);

  // Keep dedicated real-user localStorage + IndexedDB cache continuously updated
  useEffect(() => {
    const realUsers = state.users.filter((u) => !u.isDemoSeed);
    if (realUsers.length === 0) return;
    const timer = window.setTimeout(() => {
      void upsertCachedProfiles(realUsers);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [state.users]);

  useEffect(() => {
    if (skipNextStateBroadcastRef.current) {
      skipNextStateBroadcastRef.current = false;
      return;
    }

    const storageTimer = window.setTimeout(() => {
      persistLocalStorageNow(state);
      channelRef.current?.postMessage({
        senderTabId: tabIdRef.current,
        type: 'state_sync',
        users: state.users,
        posts: state.posts,
        stories: state.stories,
        threads: state.threads,
        notifications: state.notifications,
      });
    }, 150);

    let pushTimer: number | null = null;
    if (skipNextServerPushRef.current) {
      skipNextServerPushRef.current = false;
    } else if (serverSyncAvailable) {
      pushTimer = window.setTimeout(() => {
        fetch('/api/social/state', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            users: state.users,
            posts: state.posts,
            stories: state.stories,
            threads: state.threads,
            notifications: state.notifications,
          }),
        })
          .then(async (res) => {
            if (res.ok) {
              const data = (await res.json()) as { updatedAt?: number };
              if (data.updatedAt) lastServerUpdatedAtRef.current = data.updatedAt;
            }
          })
          .catch(() => {});
      }, 150);
    }

    return () => {
      window.clearTimeout(storageTimer);
      if (pushTimer !== null) window.clearTimeout(pushTimer);
    };
  }, [state, serverSyncAvailable]);

  // Always index public post previews on Node SSR server (even for posts loaded from Firestore)
  useEffect(() => {
    if (!serverSyncAvailable || state.posts.length === 0) return;
    const timer = window.setTimeout(() => {
      const items = state.posts.slice(0, 60).map((post) => {
        const author = state.users.find((u) => u.id === post.authorId);
        const firstImg = post.media.find((m) => m.mediaType !== 'video')?.url;
        const firstVid = post.media.find((m) => m.mediaType === 'video')?.url;
        return {
          id: post.id,
          authorUsername: author?.username || 'lumina',
          authorDisplayName: author?.displayName || 'Lumina',
          authorAvatarUrl: author?.avatarUrl,
          caption: (post.caption || '').slice(0, 400),
          isReel: Boolean(post.isReel),
          imageUrl: firstImg,
          videoUrl: firstVid && /^https?:\/\//i.test(firstVid) ? firstVid : undefined,
        };
      });
      fetch('/api/social/previews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items }),
      }).catch(() => {});
    }, 600);
    return () => window.clearTimeout(timer);
  }, [state.posts, state.users, serverSyncAvailable]);

  useEffect(() => {
    if (skipNextInvitesBroadcastRef.current) {
      skipNextInvitesBroadcastRef.current = false;
      return;
    }
    try {
      localStorage.setItem(INVITES_KEY, JSON.stringify(invites));
    } catch {
      // Ignore quota errors
    }
    channelRef.current?.postMessage({
      senderTabId: tabIdRef.current,
      type: 'invites_sync',
      invites,
    });
  }, [invites]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((curr) => (curr === msg ? null : curr));
    }, 2800);
  };

  const currentUser = useMemo(
    () => state.users.find((u) => u.id === state.currentUserId) || state.users[0],
    [state.users, state.currentUserId]
  );

  const normalizedConfiguredAdmin =
    configuredAdminEmail.trim().toLowerCase() || ADMIN_EMAIL.toLowerCase();

  const isExclusiveAdmin = Boolean(
    isExclusiveAdminUser(firebaseUser) ||
      (state.isAuthenticated &&
        currentUser?.email &&
        (currentUser.email.trim().toLowerCase() === ADMIN_EMAIL.toLowerCase() ||
          currentUser.email.trim().toLowerCase() === normalizedConfiguredAdmin) &&
        (!firebaseUser?.email ||
          firebaseUser.email.trim().toLowerCase() === ADMIN_EMAIL.toLowerCase() ||
          firebaseUser.email.trim().toLowerCase() === normalizedConfiguredAdmin))
  );

  useEffect(() => {
    if (activeNav !== 'admin') return;
    if (!isExclusiveAdmin) {
      setActiveNav('feed');
    }
  }, [activeNav, isExclusiveAdmin]);

  // Keep availableSiteUpdate synchronized whenever installed siteMeta.version advances
  useEffect(() => {
    setAvailableSiteUpdate((prev) => {
      if (!prev) return prev;
      const stillHasUpdate = compareSemver(prev.latestVersion, siteMeta.version) > 0;
      if (prev.currentVersion === siteMeta.version && prev.hasUpdate === stillHasUpdate) {
        return prev;
      }
      return {
        ...prev,
        currentVersion: siteMeta.version,
        hasUpdate: stillHasUpdate,
      };
    });
  }, [siteMeta.version]);

  // Background check of VITE_UPDATE_CHANNEL_URL for admin users so header notification is immediate
  useEffect(() => {
    if (!isExclusiveAdmin) return;
    const channelUrl = getConfiguredUpdateChannelUrl();
    if (!channelUrl) return;
    let active = true;
    void checkSiteUpdateChannel({
      currentVersion: siteMeta.version,
      channel: siteMeta.channel || 'stable',
      channelUrl,
      serverAvailable: setupState.serverAvailable,
    }).then((result) => {
      if (!active) return;
      if (!result.error || result.hasUpdate) {
        setAvailableSiteUpdate(result);
      }
    });
    return () => {
      active = false;
    };
  }, [isExclusiveAdmin, siteMeta.version, siteMeta.channel, setupState.serverAvailable]);

  const dismissSiteUpdateNotice = (version: string) => {
    setSiteUpdateDismissedVersion(version);
  };

  const visibleUsers = useMemo(() => {
    const nonRestricted = state.users.filter((u) => !u.restricted || u.id === state.currentUserId);
    if (!siteMeta.realUsersOnly) return nonRestricted;
    return nonRestricted.filter((u) => !u.isDemoSeed || u.id === state.currentUserId);
  }, [state.users, state.currentUserId, siteMeta.realUsersOnly]);

  const visibleUserIds = useMemo(() => {
    const ids = new Set<string>();
    for (const u of visibleUsers) {
      ids.add(u.id);
      if (u.uid) ids.add(u.uid);
    }
    return ids;
  }, [visibleUsers]);

  const visiblePosts = useMemo(() => {
    if (!siteMeta.realUsersOnly) return state.posts;
    return state.posts.filter(
      (p) => visibleUserIds.has(p.authorId) || (p.authorUid && visibleUserIds.has(p.authorUid))
    );
  }, [state.posts, visibleUserIds, siteMeta.realUsersOnly]);

  const visibleStories = useMemo(() => {
    const activeWindow = state.stories.filter(
      (s) => Date.now() - s.createdAt <= 24 * 60 * 60 * 1000
    );
    if (!siteMeta.realUsersOnly) return activeWindow;
    return activeWindow.filter(
      (s) => visibleUserIds.has(s.authorId) || (s.authorUid && visibleUserIds.has(s.authorUid))
    );
  }, [state.stories, visibleUserIds, siteMeta.realUsersOnly]);

  const usersIndexMap = useMemo(() => {
    const map = new Map<string, UserProfile>();
    // Index demo seeds first so real profiles win on handle collisions
    for (const u of state.users) {
      if (!u.isDemoSeed) continue;
      map.set(u.id, u);
      if (u.uid) map.set(u.uid, u);
      if (u.username) map.set(u.username.trim().toLowerCase(), u);
    }
    for (const u of state.users) {
      if (u.isDemoSeed) continue;
      map.set(u.id, u);
      if (u.uid) map.set(u.uid, u);
      if (u.username) map.set(u.username.trim().toLowerCase(), u);
    }
    return map;
  }, [state.users]);

  const getUserById = (id: string) => {
    if (!id) return undefined;
    const direct = usersIndexMap.get(id);
    if (direct) return direct;
    const normalized = id.trim().replace(/^@/, '').toLowerCase();
    return normalized ? usersIndexMap.get(normalized) : undefined;
  };

  const openProfile = (userId: string) => {
    const matched = getUserById(userId);
    const resolvedId = matched?.id || userId;
    setPendingProfileSlug(null);
    setViewingProfileId(resolvedId);
    setActiveNav('profile');
    void hydrateProfileMediaForTarget(matched?.username || resolvedId);
  };

  const openChatWithUser = (userId: string) => {
    setPendingChatUserId(userId);
    setActiveNav('messages');
  };

  const openHashtagInExplore = (tag: string) => {
    setExploreQuery(tag);
    setSelectedPostId(null);
    setActiveNav('explore');
  };

  const toggleTheme = () => {
    setState((prev) => {
      const nextTheme = prev.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.classList.toggle('dark', nextTheme === 'dark');
      return {
        ...prev,
        theme: nextTheme,
      };
    });
  };

  const isAuthenticated = state.isAuthenticated !== false;

  const hasPasswordForUser = (userId: string) => {
    void credentialsVersion;
    const u = state.users.find((item) => item.id === userId);
    const creds = loadLocalCredentials();
    return creds.some(
      (c) =>
        c.userId === userId ||
        (u && c.username.toLowerCase() === u.username.toLowerCase())
    );
  };

  const hasPasswordForCurrentUser = useMemo(() => {
    void credentialsVersion;
    const creds = loadLocalCredentials();
    return creds.some(
      (c) =>
        c.userId === currentUser.id ||
        c.username.toLowerCase() === currentUser.username.toLowerCase()
    );
  }, [currentUser.id, currentUser.username, credentialsVersion]);

  const cloudConnected = Boolean(
    (firebaseUser && firebaseUser.emailVerified) || serverSyncAvailable
  );

  const requireAuthForAction = (): boolean => {
    if (isAuthenticated) return true;
    showToast('Entre com uma conta cadastrada para interagir');
    openAuthModal('login');
    return false;
  };

  const formatGoogleAuthError = (err: unknown): string => {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    const host = typeof window !== 'undefined' ? window.location.hostname : '';
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      return 'Janela de login do Google fechada antes de concluir.';
    }
    if (code === 'auth/popup-blocked') {
      return 'O navegador bloqueou o pop-up do Google. Use o botão "Usar redirecionamento Google" abaixo ou entre com sua senha de administrador.';
    }
    if (code === 'auth/unauthorized-domain') {
      return `O domínio "${host}" precisa estar em Authorized domains do projeto Firebase "${FIREBASE_PROJECT_ID}" (Authentication > Settings > Authorized domains) ou entre com a senha de administrador.`;
    }
    if (code === 'auth/operation-not-allowed') {
      return 'O provedor Google não está habilitado no Firebase Authentication. Use a senha de administrador ou ative o Google no console.';
    }
    if (code === 'auth/network-request-failed') {
      return 'Falha de conexão ao autenticar com o Google. Verifique sua internet ou use a senha de administrador.';
    }
    if (code) {
      return `Erro no login Google (${code}). Use "Redirecionamento Google" ou entre com a senha de administrador.`;
    }
    return 'Não foi possível conectar com o Google. Tente novamente ou use a senha de administrador.';
  };

  const loginWithGoogle = async (): Promise<{ ok: boolean; error?: string }> => {
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      extractGoogleOAuthTokenFromCredentialResult(cred);
      const fbUser = cred.user;
      if (!fbUser || !fbUser.emailVerified) {
        return { ok: false, error: 'Use uma conta Google com e-mail verificado.' };
      }
      hydrateGoogleProfileSession(fbUser);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: formatGoogleAuthError(err) };
    }
  };

  const loginWithGoogleRedirect = async (
    target: 'feed' | 'admin' = 'feed'
  ): Promise<{ ok: boolean; error?: string }> => {
    try {
      try {
        sessionStorage.setItem('lumina_google_redirect_target', target);
      } catch {
        // Ignore sessionStorage restrictions
      }
      await signInWithRedirect(auth, googleProvider);
      return { ok: true };
    } catch (err) {
      try {
        sessionStorage.removeItem('lumina_google_redirect_target');
      } catch {
        // Ignore
      }
      return { ok: false, error: formatGoogleAuthError(err) };
    }
  };

  const activateAdminProfileSession = (
    token: string,
    profileOverride?: Partial<UserProfile>
  ) => {
    setAdminMemoryToken(token);
    const targetEmail = (
      profileOverride?.email ||
      configuredAdminEmail ||
      ADMIN_EMAIL
    )
      .trim()
      .toLowerCase();
    const targetHandle = (profileOverride?.username || 'dadaniel14hiphop')
      .trim()
      .toLowerCase()
      .replace(/^@/, '');
    setState((prev) => {
      const existing = prev.users.find(
        (u) =>
          !u.isDemoSeed &&
          ((profileOverride?.id && u.id === profileOverride.id) ||
            u.id === 'admin_daniel' ||
            (u.email && u.email.toLowerCase() === targetEmail) ||
            u.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase() ||
            u.username.toLowerCase() === targetHandle ||
            u.username.toLowerCase() === 'dadaniel14hiphop')
      );
      const adminProfile: UserProfile = existing
        ? {
            ...existing,
            ...profileOverride,
            id: profileOverride?.id || existing.id,
            username: profileOverride?.username || existing.username,
            displayName: profileOverride?.displayName || existing.displayName,
            bio: profileOverride?.bio || existing.bio,
            avatarUrl: profileOverride?.avatarUrl || existing.avatarUrl,
            coverUrl: profileOverride?.coverUrl || existing.coverUrl,
            email: profileOverride?.email || existing.email || targetEmail,
            verified: true,
            isOnline: true,
            lastActiveAtMs: Date.now(),
            isDemoSeed: false,
          }
        : {
            id:
              profileOverride?.id ||
              (targetEmail === ADMIN_EMAIL.toLowerCase()
                ? 'admin_daniel'
                : `admin_${Date.now()}`),
            username: targetHandle,
            displayName: profileOverride?.displayName || 'Administrador Lumina',
            avatarUrl: profileOverride?.avatarUrl || SEED_USERS[0].avatarUrl,
            coverUrl: profileOverride?.coverUrl || SEED_USERS[0].coverUrl,
            bio: profileOverride?.bio || 'Administrador exclusivo da rede Lumina.',
            email: targetEmail,
            verified: true,
            isOnline: true,
            lastActiveAtMs: Date.now(),
            isDemoSeed: false,
            followers: [],
            following: [],
          };
      const remaining = prev.users.filter((u) => u.id !== adminProfile.id);
      return {
        ...prev,
        users: [adminProfile, ...remaining],
        currentUserId: adminProfile.id,
        isAuthenticated: true,
      };
    });
    setGuestBrowsing(false);
    setViewingProfileId(null);
    setIsInviteModalOpen(false);
  };

  const completeInitialSetup = async (payload: {
    displayName: string;
    username: string;
    email: string;
    password: string;
    bio?: string;
    avatarUrl?: string;
    realUsersOnly?: boolean;
    openAdminAfter?: boolean;
  }): Promise<{ ok: boolean; error?: string }> => {
    const cleanDisplayName = payload.displayName.trim().slice(0, 60);
    const rawUsername = payload.username.trim().toLowerCase().replace(/^@/, '');
    const cleanHandle = rawUsername.replace(/[^a-z0-9._]/g, '').slice(0, 32);
    const cleanEmail = payload.email.trim().toLowerCase().slice(0, 140);
    const cleanPassword = payload.password.trim();
    const cleanBio = (payload.bio || '').trim().slice(0, 160) || 'Administrador principal da rede Lumina.';
    const realUsersOnly = payload.realUsersOnly ?? true;

    if (cleanDisplayName.length < 2) {
      return { ok: false, error: 'Informe o nome de exibição do Administrador (mínimo 2 caracteres).' };
    }
    if (cleanHandle.length < 3 || cleanHandle !== rawUsername) {
      return {
        ok: false,
        error: 'Informe um @usuário válido de 3 a 32 caracteres (letras, números, ponto e _).',
      };
    }
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { ok: false, error: 'Informe um e-mail válido para o Administrador.' };
    }
    if (cleanPassword.length < 6 || cleanPassword.length > 128) {
      return { ok: false, error: 'A senha de Administrador deve ter entre 6 e 128 caracteres.' };
    }

    let usedBackendApi = false;
    let resolvedToken = `static_admin_${Date.now()}`;
    let resolvedUser: UserProfile = {
      id:
        cleanEmail === ADMIN_EMAIL.toLowerCase()
          ? 'admin_daniel'
          : `admin_${Date.now()}`,
      username: cleanHandle,
      displayName: cleanDisplayName,
      avatarUrl: payload.avatarUrl || SEED_USERS[0].avatarUrl,
      coverUrl: SEED_USERS[0].coverUrl,
      bio: cleanBio,
      email: cleanEmail,
      verified: true,
      isOnline: true,
      lastActiveAtMs: Date.now(),
      isDemoSeed: false,
      followers: [],
      following: [],
    };
    let resolvedEmail = cleanEmail;

    try {
      const res = await fetch('/api/setup/bootstrap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: cleanDisplayName,
          username: cleanHandle,
          email: cleanEmail,
          password: cleanPassword,
          bio: cleanBio,
          avatarUrl: payload.avatarUrl,
          realUsersOnly,
        }),
      });
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('application/json')) {
        usedBackendApi = true;
        const data = (await res.json()) as {
          ok?: boolean;
          token?: string;
          userToken?: string;
          adminEmail?: string;
          user?: UserProfile;
          site?: Partial<SiteMeta>;
          error?: string;
        };
        if (!res.ok || !data.ok || !data.token) {
          if (res.status === 409) {
            void refreshSetupStatus();
          }
          return {
            ok: false,
            error: data.error || 'Não foi possível concluir a configuração no servidor.',
          };
        }
        resolvedToken = data.token;
        if (data.userToken) {
          userSessionTokenRef.current = data.userToken;
        }
        resolvedEmail = (data.adminEmail || cleanEmail).trim().toLowerCase();
        if (data.user) {
          resolvedUser = {
            ...resolvedUser,
            ...data.user,
            email: resolvedEmail,
            verified: true,
            isOnline: true,
            isDemoSeed: false,
          };
        }
        if (data.site) {
          setSiteMeta((prev) => ({
            ...prev,
            realUsersOnly:
              typeof data.site?.realUsersOnly === 'boolean'
                ? data.site.realUsersOnly
                : realUsersOnly,
          }));
        }
      }
    } catch {
      // Static hosting without Node backend
    }

    const staticSave = await claimOrUpdateStaticAdminPasscode(
      cleanPassword,
      resolvedEmail,
      cleanHandle
    );
    if (!usedBackendApi && !staticSave.ok) {
      return {
        ok: false,
        error: staticSave.error || 'Não foi possível salvar as credenciais do Administrador.',
      };
    }

    await upsertLocalCredentialCache({
      userId: resolvedUser.id,
      username: resolvedUser.username,
      email: resolvedEmail,
      password: cleanPassword,
    });

    if (!usedBackendApi) {
      try {
        const rawLocalAdmin = localStorage.getItem('lumina_admin_local_state_v1');
        const parsedLocalAdmin = rawLocalAdmin
          ? (JSON.parse(rawLocalAdmin) as Record<string, unknown>)
          : {};
        const prevSite =
          parsedLocalAdmin.site && typeof parsedLocalAdmin.site === 'object'
            ? (parsedLocalAdmin.site as Record<string, unknown>)
            : {};
        localStorage.setItem(
          'lumina_admin_local_state_v1',
          JSON.stringify({
            ...parsedLocalAdmin,
            site: {
              ...prevSite,
              version:
                typeof prevSite.version === 'string' &&
                compareSemver(prevSite.version, LUMINA_CURRENT_RELEASE_VERSION) >= 0
                  ? prevSite.version
                  : LUMINA_CURRENT_RELEASE_VERSION,
              announcementBanner:
                typeof prevSite.announcementBanner === 'string' ? prevSite.announcementBanner : '',
              maintenanceMode: Boolean(prevSite.maintenanceMode),
              realUsersOnly,
            },
          })
        );
      } catch {
        // Ignore local admin state persistence error
      }
      setSiteMeta((prev) => ({ ...prev, realUsersOnly }));
    }

    void upsertCachedProfiles([resolvedUser]);
    setConfiguredAdminEmail(resolvedEmail);
    markStaticSetupCompleted(resolvedEmail);
    setSetupState({
      checking: false,
      setupRequired: false,
      serverAvailable: usedBackendApi,
    });
    activateAdminProfileSession(resolvedToken, resolvedUser);
    setActiveNav(payload.openAdminAfter ? 'admin' : 'feed');

    if (auth.currentUser && auth.currentUser.emailVerified) {
      void upsertOwnProfileInCloud(resolvedUser, auth.currentUser).catch(() => {});
    }

    showToast(`Configuração inicial concluída! Bem-vindo, @${resolvedUser.username}.`);
    return { ok: true };
  };

  const logout = () => {
    const leavingUser = usersRef.current.find((u) => u.id === currentUserIdRef.current);
    const offlineTs = Date.now();
    if (leavingUser && !leavingUser.isDemoSeed) {
      void fetch('/api/social/presence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: leavingUser.id,
          uid: leavingUser.uid,
          isOnline: false,
        }),
      }).catch(() => {});
      if (auth.currentUser && auth.currentUser.emailVerified) {
        void updateUserPresenceInCloud(leavingUser.id, false, auth.currentUser).catch(() => {});
      }
    }
    clearBrowserSupabaseSession();
    clearCapturedGoogleOAuthAccessToken();
    setSelectedPostId(null);
    setActiveStoryAuthorId(null);
    setIsCreateOpen(false);
    setSharePostId(null);
    setGuestBrowsing(false);
    setViewingProfileId(null);
    setAdminMemoryToken(null);
    userSessionTokenRef.current = null;
    setActiveNav('feed');
    setState((prev) => ({
      ...prev,
      isAuthenticated: false,
      users: prev.users.map((u) =>
        u.id === prev.currentUserId ? { ...u, isOnline: false, lastActiveAtMs: offlineTs } : u
      ),
    }));
    if (auth.currentUser) {
      void signOut(auth).catch(() => {});
    }
    showToast('Você saiu da sua conta');
  };

  const switchUser = (userId: string) => {
    const target = state.users.find((item) => item.id === userId);
    if (
      !target ||
      target.isDemoSeed ||
      (!hasPasswordForUser(target.id) && !target.uid)
    ) {
      showToast('Apenas contas cadastradas podem entrar');
      openAuthModal('login');
      return;
    }
    setState((prev) => ({ ...prev, currentUserId: userId, isAuthenticated: true }));
    setGuestBrowsing(false);
    setViewingProfileId(null);
    showToast(`Conectado como @${target.username}`);
  };

  const createAccount = (data: {
    username: string;
    displayName: string;
    bio: string;
    birthDate?: string;
    email?: string;
    avatarUrl?: string;
    coverUrl?: string;
  }) => {
    const cleanHandle =
      data.username.toLowerCase().replace(/[^a-z0-9._]/g, '') || `usuario.${Date.now()}`;
    const newId = `user_${Date.now()}`;
    const cleanBirthDate = sanitizeBirthDate(data.birthDate);
    const newUser: UserProfile = {
      id: newId,
      username: cleanHandle,
      displayName: data.displayName.trim() || cleanHandle,
      avatarUrl: data.avatarUrl || SEED_USERS[0].avatarUrl,
      coverUrl: data.coverUrl || SEED_USERS[0].coverUrl,
      bio: data.bio.trim() || 'Novo perfil real na Lumina.',
      ...(cleanBirthDate ? { birthDate: cleanBirthDate } : {}),
      email: data.email?.trim() || undefined,
      verified: false,
      isOnline: true,
      isDemoSeed: false,
      followers: [],
      following: [],
    };
    setState((prev) => ({
      ...prev,
      users: [newUser, ...prev.users],
      currentUserId: newId,
      isAuthenticated: true,
    }));
    setGuestBrowsing(false);
    setViewingProfileId(null);
    showToast(`Conta @${cleanHandle} criada com sucesso`);
  };

  const createInvite = (payload: {
    email: string;
    invitedName?: string;
    grantVerified?: boolean;
    expiresInDays?: number;
  }): InviteRecord => {
    const cleanCode = `LUM-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    const days = Math.min(90, Math.max(1, payload.expiresInDays || 7));
    const record: InviteRecord = {
      id: `inv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      code: cleanCode,
      email: payload.email.trim().toLowerCase(),
      invitedName: payload.invitedName?.trim() || undefined,
      grantVerified: Boolean(payload.grantVerified),
      status: 'pending',
      createdAt: Date.now(),
      expiresAt: Date.now() + days * 24 * 60 * 60 * 1000,
    };
    setInvites((prev) => [record, ...prev]);
    if (auth.currentUser && auth.currentUser.emailVerified) {
      void createInviteInCloud(record, auth.currentUser).catch(() => {});
    }
    return record;
  };

  const revokeInvite = (inviteId: string) => {
    setInvites((prev) =>
      prev.map((inv) =>
        inv.id === inviteId ? { ...inv, status: 'revoked' } : inv
      )
    );
    showToast('Convite revogado');
  };

  const registerWithInvite = async (payload: {
    code: string;
    username: string;
    displayName: string;
    email: string;
    password: string;
    bio: string;
    birthDate?: string;
    avatarUrl?: string;
    coverUrl?: string;
  }): Promise<{ ok: boolean; error?: string }> => {
    const cleanBirthDate = sanitizeBirthDate(payload.birthDate);
    const cleanCode = payload.code.trim().toUpperCase();
    if (!cleanCode) {
      return { ok: false, error: 'Informe o código de convite recebido.' };
    }
    const cleanHandle = payload.username
      .trim()
      .toLowerCase()
      .replace(/^@/, '')
      .replace(/[^a-z0-9._]/g, '');

    if (cleanHandle.length < 3) {
      return { ok: false, error: 'Escolha um @usuario com pelo menos 3 caracteres.' };
    }

    const password = payload.password || '';
    if (password.length < 6) {
      return { ok: false, error: 'Crie uma senha de acesso com pelo menos 6 caracteres.' };
    }

    if (state.users.some((u) => u.username.toLowerCase() === cleanHandle)) {
      return { ok: false, error: `O nome @${cleanHandle} já está em uso.` };
    }

    const newId = `user_${Date.now()}`;
    const cleanEmail = payload.email.trim().toLowerCase();
    let grantVerified = false;
    const localMatch = invites.find((i) => i.code.toUpperCase() === cleanCode);

    if (localMatch) {
      if (localMatch.status === 'revoked') {
        return { ok: false, error: 'Este convite foi revogado pelo administrador.' };
      }
      if (localMatch.status === 'accepted') {
        return { ok: false, error: 'Este convite já foi utilizado.' };
      }
      if (Date.now() > localMatch.expiresAt) {
        return { ok: false, error: 'Este convite expirou. Solicite um novo link ao admin.' };
      }
      grantVerified = localMatch.grantVerified;
    } else if (pendingInviteMeta && pendingInviteMeta.code.toUpperCase() === cleanCode) {
      if (pendingInviteMeta.expiresAt && Date.now() > pendingInviteMeta.expiresAt) {
        return { ok: false, error: 'Este link de convite expirou.' };
      }
      grantVerified = Boolean(pendingInviteMeta.grantVerified);
    } else {
      // Check backend if available
      try {
        const res = await fetch('/api/invites/accept', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code: cleanCode,
            userId: newId,
            username: cleanHandle,
            displayName: payload.displayName.trim() || cleanHandle,
            bio: payload.bio.trim() || undefined,
            birthDate: cleanBirthDate,
            avatarUrl: payload.avatarUrl,
            coverUrl: payload.coverUrl,
            email: cleanEmail || undefined,
            password,
          }),
        });
        const contentType = res.headers.get('content-type') || '';
        if (!contentType.includes('application/json')) {
          return { ok: false, error: 'Código de convite não encontrado ou inválido.' };
        }
        const data = (await res.json()) as {
          ok?: boolean;
          error?: string;
          grantVerified?: boolean;
          invite?: { grantVerified?: boolean };
        };
        if (!res.ok || !data.ok) {
          return { ok: false, error: data.error || 'Código de convite inválido.' };
        }
        grantVerified = Boolean(data.grantVerified ?? data.invite?.grantVerified);
      } catch {
        return { ok: false, error: 'Código de convite não encontrado ou inválido.' };
      }
    }

    // Notify server too if localMatch existed and server is reachable
    if (localMatch || pendingInviteMeta) {
      fetch('/api/invites/accept', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: cleanCode,
          userId: newId,
          username: cleanHandle,
          displayName: payload.displayName.trim() || cleanHandle,
          bio: payload.bio.trim() || undefined,
          birthDate: cleanBirthDate,
          avatarUrl: payload.avatarUrl,
          coverUrl: payload.coverUrl,
          email: cleanEmail || localMatch?.email || pendingInviteMeta?.email,
          password,
        }),
      }).catch(() => {});
    }

    // Persist salted PBKDF2 password hash locally in isolated store (never on UserProfile)
    const salt = generateSaltHex();
    const hash = await derivePasswordHash(password, salt);
    const resolvedEmail = cleanEmail || localMatch?.email || pendingInviteMeta?.email;
    const existingCreds = loadLocalCredentials().filter(
      (c) => c.userId !== newId && c.username.toLowerCase() !== cleanHandle
    );
    existingCreds.unshift({
      userId: newId,
      username: cleanHandle,
      email: resolvedEmail?.toLowerCase(),
      salt,
      hash,
      createdAt: Date.now(),
    });
    saveLocalCredentials(existingCreds);
    setCredentialsVersion((v) => v + 1);

    let finalUid = auth.currentUser?.uid;
    const resolvedEmailForSb = cleanEmail || localMatch?.email || pendingInviteMeta?.email;
    const sbConfig = getBrowserSupabaseConfig();
    if (resolvedEmailForSb && sbConfig.autoSyncUsers && sbConfig.anonKey) {
      const sbRes = await signupRealUserInSupabaseFromBrowser(sbConfig, {
        id: newId,
        username: cleanHandle,
        displayName: payload.displayName.trim() || cleanHandle,
        email: resolvedEmailForSb,
        password,
        bio: payload.bio.trim() || 'Novo membro convidado na Lumina.',
        birthDate: cleanBirthDate,
        avatarUrl: payload.avatarUrl,
        coverUrl: payload.coverUrl,
      }).catch(() => null);
      if (sbRes?.authUid) {
        finalUid = sbRes.authUid;
      }
    }

    const newUser: UserProfile = {
      id: newId,
      uid: finalUid,
      username: cleanHandle,
      displayName: payload.displayName.trim() || cleanHandle,
      avatarUrl: payload.avatarUrl || SEED_USERS[0].avatarUrl,
      coverUrl: payload.coverUrl || SEED_USERS[0].coverUrl,
      bio: payload.bio.trim() || 'Novo membro convidado na Lumina.',
      ...(cleanBirthDate ? { birthDate: cleanBirthDate } : {}),
      email: resolvedEmail,
      verified: grantVerified,
      isOnline: true,
      isDemoSeed: false,
      followers: [],
      following: [],
    };

    void upsertCachedProfiles([newUser]);
    setState((prev) => ({
      ...prev,
      users: [newUser, ...prev.users],
      currentUserId: newId,
      isAuthenticated: true,
    }));
    setGuestBrowsing(false);
    setAdminMemoryToken(null);

    if (auth.currentUser && auth.currentUser.emailVerified) {
      void upsertOwnProfileInCloud(newUser, auth.currentUser).catch(() => {});
    }
    void refreshPublicUsersFromSupabase();

    if (localMatch) {
      setInvites((prev) =>
        prev.map((i) =>
          i.id === localMatch.id
            ? { ...i, status: 'accepted', acceptedByUserId: newId }
            : i
        )
      );
    }

    setPendingInviteCode(null);
    setPendingInviteMeta(null);
    setIsInviteModalOpen(false);
    setViewingProfileId(null);
    setActiveNav('feed');

    if (typeof window !== 'undefined' && window.location.search) {
      const url = new URL(window.location.href);
      url.searchParams.delete('invite');
      url.searchParams.delete('meta');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    }

    showToast(`Bem-vindo(a), @${cleanHandle}! Cadastro por convite concluído.`);
    return { ok: true };
  };

  const registerRealUser = async (payload: {
    username: string;
    displayName: string;
    email: string;
    password: string;
    bio: string;
    birthDate?: string;
    inviteCode?: string;
    avatarUrl?: string;
    coverUrl?: string;
  }): Promise<{ ok: boolean; error?: string }> => {
    const cleanBirthDate = sanitizeBirthDate(payload.birthDate);
    if (payload.birthDate && !cleanBirthDate) {
      return { ok: false, error: 'Informe uma data de aniversário válida.' };
    }
    const cleanCode = (payload.inviteCode || '').trim().toUpperCase();
    if (cleanCode) {
      return registerWithInvite({
        code: cleanCode,
        username: payload.username,
        displayName: payload.displayName,
        email: payload.email,
        password: payload.password,
        bio: payload.bio,
        birthDate: cleanBirthDate,
        avatarUrl: payload.avatarUrl,
        coverUrl: payload.coverUrl,
      });
    }

    const rawHandle = payload.username.trim().toLowerCase().replace(/^@/, '');
    const cleanHandle = rawHandle.replace(/[^a-z0-9._]/g, '');
    if (cleanHandle.length < 3 || cleanHandle !== rawHandle) {
      return {
        ok: false,
        error: 'Escolha um @usuario válido com pelo menos 3 caracteres (letras, números, ponto e _).',
      };
    }

    const cleanEmail = payload.email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { ok: false, error: 'Informe um e-mail real válido para criar a conta.' };
    }

    const password = payload.password || '';
    if (password.length < 6) {
      return { ok: false, error: 'Crie uma senha de acesso com pelo menos 6 caracteres.' };
    }

    if (state.users.some((u) => !u.isDemoSeed && u.username.toLowerCase() === cleanHandle)) {
      return { ok: false, error: `O nome @${cleanHandle} já está em uso.` };
    }

    let resolvedId = `user_${Date.now()}`;
    let resolvedUid = auth.currentUser?.uid;
    let resolvedVerified = false;
    let supabaseSynced = false;
    let usedBackendApi = false;

    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: cleanHandle,
          displayName: payload.displayName.trim() || cleanHandle,
          email: cleanEmail,
          password,
          bio: payload.bio.trim(),
          birthDate: cleanBirthDate,
          avatarUrl: payload.avatarUrl,
          coverUrl: payload.coverUrl,
        }),
      });
      const ct = res.headers.get('content-type') || '';
      if (ct.includes('application/json')) {
        usedBackendApi = true;
        const data = (await res.json()) as {
          ok?: boolean;
          error?: string;
          user?: UserProfile;
          userToken?: string;
          grantVerified?: boolean;
          supabaseSynced?: boolean;
        };
        if (!res.ok || !data.ok) {
          return { ok: false, error: data.error || 'Não foi possível concluir o cadastro.' };
        }
        if (data.userToken) {
          userSessionTokenRef.current = data.userToken;
        }
        if (data.user?.id) resolvedId = data.user.id;
        resolvedVerified = Boolean(data.grantVerified ?? data.user?.verified);
        supabaseSynced = Boolean(data.supabaseSynced);
      }
    } catch {
      // Static hosting without Node backend
    }

    let supabaseNeedsEmailConfirm = false;
    if (!usedBackendApi || !supabaseSynced) {
      const sbConfig = getBrowserSupabaseConfig();
      if (sbConfig.autoSyncUsers && sbConfig.anonKey) {
        const sbRes = await signupRealUserInSupabaseFromBrowser(sbConfig, {
          id: resolvedId,
          username: cleanHandle,
          displayName: payload.displayName.trim() || cleanHandle,
          email: cleanEmail,
          password,
          bio: payload.bio.trim(),
          birthDate: cleanBirthDate,
          avatarUrl: payload.avatarUrl,
          coverUrl: payload.coverUrl,
        });
        if (!usedBackendApi && !sbRes.ok) {
          return { ok: false, error: sbRes.error || 'Não foi possível gravar usuário no Supabase.' };
        }
        if (sbRes.authUid) resolvedUid = sbRes.authUid;
        if (sbRes.tableSynced) {
          supabaseSynced = true;
        } else if (sbRes.needsEmailConfirm) {
          supabaseNeedsEmailConfirm = true;
        }
      }
    }

    const salt = generateSaltHex();
    const hash = await derivePasswordHash(password, salt);
    const existingCreds = loadLocalCredentials().filter(
      (c) => c.userId !== resolvedId && c.username.toLowerCase() !== cleanHandle
    );
    existingCreds.unshift({
      userId: resolvedId,
      username: cleanHandle,
      email: cleanEmail,
      salt,
      hash,
      createdAt: Date.now(),
    });
    saveLocalCredentials(existingCreds);
    setCredentialsVersion((v) => v + 1);

    const newUser: UserProfile = {
      id: resolvedId,
      uid: resolvedUid,
      username: cleanHandle,
      displayName: payload.displayName.trim() || cleanHandle,
      avatarUrl: payload.avatarUrl || SEED_USERS[0].avatarUrl,
      coverUrl: payload.coverUrl || SEED_USERS[0].coverUrl,
      bio: payload.bio.trim() || 'Novo usuário real na Lumina.',
      ...(cleanBirthDate ? { birthDate: cleanBirthDate } : {}),
      email: cleanEmail,
      verified: resolvedVerified,
      isOnline: true,
      isDemoSeed: false,
      followers: [],
      following: [],
    };

    void upsertCachedProfiles([newUser]);
    setState((prev) => ({
      ...prev,
      users: [newUser, ...prev.users.filter((u) => u.id !== resolvedId)],
      currentUserId: resolvedId,
      isAuthenticated: true,
    }));
    setGuestBrowsing(false);
    setAdminMemoryToken(null);
    setPendingInviteCode(null);
    setPendingInviteMeta(null);
    setIsInviteModalOpen(false);
    setPendingProfileSlug(null);
    setViewingProfileId(null);
    setActiveNav('feed');

    if (auth.currentUser && auth.currentUser.emailVerified) {
      void upsertOwnProfileInCloud(newUser, auth.currentUser).catch(() => {});
    }
    void refreshPublicUsersFromSupabase();

    showToast(
      supabaseSynced
        ? `Conta @${cleanHandle} criada e gravada no Supabase!`
        : supabaseNeedsEmailConfirm
        ? `Conta @${cleanHandle} criada! Confirme o e-mail ou atualize o SQL do Supabase para listá-la.`
        : `Bem-vindo(a), @${cleanHandle}! Conta real criada.`
    );
    return { ok: true };
  };

  const upsertLocalCredentialCache = async (params: {
    userId: string;
    username: string;
    email?: string;
    password: string;
  }) => {
    try {
      const salt = generateSaltHex();
      const hash = await derivePasswordHash(params.password, salt);
      const next = loadLocalCredentials().filter(
        (c) =>
          c.userId !== params.userId &&
          c.username.toLowerCase() !== params.username.toLowerCase()
      );
      next.unshift({
        userId: params.userId,
        username: params.username.toLowerCase(),
        email: params.email?.toLowerCase(),
        salt,
        hash,
        createdAt: Date.now(),
      });
      saveLocalCredentials(next);
      setCredentialsVersion((v) => v + 1);
    } catch {
      // Ignore local credential cache errors
    }
  };

  const loginWithCredentials = async (
    identifier: string,
    password: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const rawId = identifier.trim().toLowerCase();
    const cleanHandle = rawId.replace(/^@/, '');
    if (!cleanHandle || !password) {
      return { ok: false, error: 'Informe seu @usuário (ou e-mail) e senha de acesso.' };
    }

    const creds = loadLocalCredentials();
    const localCred = creds.find(
      (c) =>
        c.username.toLowerCase() === cleanHandle ||
        (c.email && c.email.toLowerCase() === rawId)
    );

    const isAdminLocalCred = Boolean(
      localCred &&
        (localCred.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase() ||
          localCred.username.toLowerCase() === 'dadaniel14hiphop')
    );

    if (localCred && (!isAdminLocalCred || !serverSyncAvailable)) {
      const candidateHash = await derivePasswordHash(password, localCred.salt);
      if (constantTimeEqual(candidateHash, localCred.hash)) {
        const targetUser =
          state.users.find((u) => u.id === localCred.userId) ||
          state.users.find((u) => u.username.toLowerCase() === localCred.username.toLowerCase());
        if (targetUser) {
          const resolvedEmail = targetUser.email || localCred.email;
          setState((prev) => ({
            ...prev,
            users: resolvedEmail
              ? prev.users.map((u) =>
                  u.id === targetUser.id ? { ...u, email: resolvedEmail } : u
                )
              : prev.users,
            currentUserId: targetUser.id,
            isAuthenticated: true,
          }));
          if (isAdminLocalCred) {
            setAdminMemoryToken(`static_admin_${targetUser.id}`);
          }
          if (serverSyncAvailable) {
            void fetch('/api/auth/login', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ identifier: rawId, password }),
            })
              .then((r) => (r.ok ? r.json() : null))
              .then((d: { userToken?: string; adminToken?: string } | null) => {
                if (d?.userToken) userSessionTokenRef.current = d.userToken;
                if (d?.adminToken) setAdminMemoryToken(d.adminToken);
              })
              .catch(() => {});
          }
          setGuestBrowsing(false);
          setViewingProfileId(null);
          setIsInviteModalOpen(false);
          showToast(`Conectado como @${targetUser.username}`);
          return { ok: true };
        }
      }
      // Do not abort here: password may have been changed or registered on another browser/device.
    }

    // Fallback to Node backend verification when available
    let usedBackendApi = false;
    let backendError = '';
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: rawId, password }),
      });
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        usedBackendApi = true;
        const data = (await res.json()) as {
          ok?: boolean;
          userId?: string;
          username?: string;
          displayName?: string;
          email?: string;
          user?: UserProfile;
          userToken?: string;
          isAdmin?: boolean;
          adminToken?: string;
          error?: string;
        };
        if (res.ok && data.ok) {
          if (data.userToken) {
            userSessionTokenRef.current = data.userToken;
          }
          if (data.isAdmin && data.adminToken) {
            activateAdminProfileSession(data.adminToken, {
              ...(data.user || {}),
              ...(data.userId ? { id: data.userId } : {}),
              ...(data.username ? { username: data.username } : {}),
              ...(data.displayName ? { displayName: data.displayName } : {}),
              email: data.email || data.user?.email || configuredAdminEmail,
            });
            showToast(`Administrador conectado: @${data.username || data.user?.username || 'admin'}`);
            return { ok: true };
          }
          const incomingProfile: UserProfile | null =
            data.user && data.user.id
              ? {
                  ...data.user,
                  email: data.email || data.user.email,
                  isOnline: true,
                  isDemoSeed: false,
                  followers: Array.isArray(data.user.followers) ? data.user.followers : [],
                  following: Array.isArray(data.user.following) ? data.user.following : [],
                }
              : data.userId && data.username
              ? {
                  id: data.userId,
                  username: data.username,
                  displayName: data.displayName || data.username,
                  avatarUrl: SEED_USERS[0].avatarUrl,
                  coverUrl: SEED_USERS[0].coverUrl,
                  bio: 'Usuário conectado na Lumina.',
                  email: data.email,
                  verified: false,
                  isOnline: true,
                  isDemoSeed: false,
                  followers: [],
                  following: [],
                }
              : null;

          const targetUser =
            state.users.find(
              (u) =>
                u.id === data.userId ||
                (data.username && u.username.toLowerCase() === data.username.toLowerCase())
            ) || incomingProfile;

          if (targetUser) {
            await upsertLocalCredentialCache({
              userId: targetUser.id,
              username: targetUser.username,
              email: data.email || targetUser.email,
              password,
            });
            const resolvedEmail = data.email || targetUser.email || localCred?.email;
            setState((prev) => ({
              ...prev,
              users: (incomingProfile
                ? mergeUsersSmart(prev.users, [incomingProfile])
                : prev.users
              ).map((u) =>
                u.id === targetUser.id && resolvedEmail ? { ...u, email: resolvedEmail } : u
              ),
              currentUserId: targetUser.id,
              isAuthenticated: true,
            }));
            setGuestBrowsing(false);
            setAdminMemoryToken(null);
            setViewingProfileId(null);
            setIsInviteModalOpen(false);
            showToast(`Conectado como @${targetUser.username}`);
            void refreshPublicUsersFromSupabase();
            return { ok: true };
          }
        }
        backendError = data.error || '';
      }
    } catch {
      // Static hosting without backend auth endpoint
    }

    // Ensure runtime public Supabase config is hydrated if /api/site/meta is available
    let sbConfig = getBrowserSupabaseConfig();
    if (!sbConfig.anonKey) {
      try {
        const metaRes = await fetch('/api/site/meta');
        if (metaRes.ok && metaRes.headers.get('content-type')?.includes('application/json')) {
          const metaData = (await metaRes.json()) as {
            supabase?: Partial<BrowserSupabaseConfig>;
          };
          if (metaData.supabase) {
            setRuntimePublicSupabaseConfig(metaData.supabase);
            sbConfig = getBrowserSupabaseConfig();
          }
        }
      } catch {
        // Ignore on static hosts
      }
    }

    // Direct Supabase Auth fallback for static hosting & cross-device login
    const knownUserEmail =
      state.users.find((u) => u.username.toLowerCase() === cleanHandle && u.email)?.email ||
      localCred?.email;
    const supabaseEmail = rawId.includes('@') ? rawId : knownUserEmail;
    let supabaseAuthError = '';

    if (supabaseEmail && sbConfig.anonKey) {
      const sbLogin = await loginSupabaseFromBrowser(sbConfig, supabaseEmail, password);
      if (sbLogin.ok && sbLogin.userId && sbLogin.username) {
        const fallbackProfile: UserProfile = sbLogin.userProfile || {
          id: sbLogin.userId,
          uid: sbLogin.authUid,
          username: sbLogin.username,
          displayName: sbLogin.displayName || sbLogin.username,
          avatarUrl: SEED_USERS[0].avatarUrl,
          coverUrl: SEED_USERS[0].coverUrl,
          bio: 'Usuário conectado via Supabase Auth.',
          email: sbLogin.email || supabaseEmail,
          verified: false,
          isOnline: true,
          isDemoSeed: false,
          followers: [],
          following: [],
        };
        const existingSbUser = state.users.find(
          (u) =>
            u.id === fallbackProfile.id ||
            u.username.toLowerCase() === fallbackProfile.username.toLowerCase()
        );
        const resolvedProfileId = existingSbUser ? existingSbUser.id : fallbackProfile.id;
        await upsertLocalCredentialCache({
          userId: resolvedProfileId,
          username: fallbackProfile.username,
          email: sbLogin.email || supabaseEmail,
          password,
        });
        const resolvedSbEmail = (sbLogin.email || supabaseEmail).trim().toLowerCase();
        const isSbAdmin = resolvedSbEmail === ADMIN_EMAIL.toLowerCase();
        const enrichedSbProfile: UserProfile = {
          ...fallbackProfile,
          email: resolvedSbEmail || fallbackProfile.email,
          verified: isSbAdmin ? true : fallbackProfile.verified,
        };
        setState((prev) => ({
          ...prev,
          users: mergeUsersSmart(prev.users, [enrichedSbProfile]),
          currentUserId: resolvedProfileId,
          isAuthenticated: true,
        }));
        if (isSbAdmin) {
          setAdminMemoryToken(`firebase_admin_sb_${resolvedProfileId}`);
        } else {
          setAdminMemoryToken(null);
        }
        setGuestBrowsing(false);
        setViewingProfileId(null);
        setIsInviteModalOpen(false);
        showToast(
          isSbAdmin
            ? `Administrador conectado: @${enrichedSbProfile.username}`
            : `Conectado como @${enrichedSbProfile.username}`
        );
        void refreshPublicUsersFromSupabase();
        return { ok: true };
      }
      if (sbLogin.emailNotConfirmed && sbLogin.error) {
        supabaseAuthError = sbLogin.error;
      }
    }

    // Firebase Email/Password fallback (works across all browsers/devices when enabled in Firebase Console)
    const firebaseCandidateEmail =
      supabaseEmail || (cleanHandle === 'dadaniel14hiphop' ? ADMIN_EMAIL.toLowerCase() : '');
    if (firebaseCandidateEmail && firebaseCandidateEmail.includes('@')) {
      try {
        const fbCred = await signInWithEmailAndPassword(auth, firebaseCandidateEmail, password);
        if (fbCred.user) {
          if (!fbCred.user.emailVerified) {
            await signOut(auth).catch(() => {});
            return {
              ok: false,
              error: 'Confirme seu e-mail no link enviado pelo Firebase antes de entrar.',
            };
          }
          const isExclusiveAdmin =
            fbCred.user.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase();
          if (isExclusiveAdmin) {
            await ensureAdminDocIfMatched(fbCred.user).catch(() => {});
            try {
              const idToken = await fbCred.user.getIdToken();
              const adminRes = await fetch('/api/admin/auth/firebase', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${idToken}`,
                },
              });
              if (adminRes.ok && adminRes.headers.get('content-type')?.includes('application/json')) {
                const adminData = (await adminRes.json()) as { token?: string };
                if (adminData.token) {
                  setAdminMemoryToken(adminData.token);
                }
              } else {
                setAdminMemoryToken(`firebase_admin_${fbCred.user.uid}`);
              }
            } catch {
              setAdminMemoryToken(`firebase_admin_${fbCred.user.uid}`);
            }
          } else {
            setAdminMemoryToken(null);
          }
          const profile = await hydrateGoogleProfileSession(fbCred.user, {
            openAdminIfEligible: false,
          });
          await upsertLocalCredentialCache({
            userId: profile.id,
            username: profile.username,
            email: fbCred.user.email || firebaseCandidateEmail,
            password,
          });
          return { ok: true };
        }
      } catch (err) {
        const code =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as { code?: unknown }).code || '')
            : '';
        if (code === 'auth/too-many-requests') {
          return {
            ok: false,
            error: 'Muitas tentativas seguidas. Aguarde alguns instantes e tente novamente.',
          };
        }
      }
    }

    // Static hosting fallback for exclusive admin passcode (PBKDF2 in browser storage)
    const staticRec = readStaticAdminRecord();
    if (
      rawId === ADMIN_EMAIL.toLowerCase() ||
      rawId === normalizedConfiguredAdmin ||
      (staticRec?.email && rawId === staticRec.email.toLowerCase()) ||
      (staticRec?.username && cleanHandle === staticRec.username.toLowerCase()) ||
      cleanHandle === 'dadaniel14hiphop'
    ) {
      const okStatic = await verifyStaticAdminPasscode(password);
      if (okStatic) {
        activateAdminProfileSession('static_admin_local', {
          email: staticRec?.email || normalizedConfiguredAdmin,
          ...(staticRec?.username ? { username: staticRec.username } : {}),
        });
        showToast(`Administrador conectado: @${staticRec?.username || 'admin'}`);
        return { ok: true };
      }
    }

    if (supabaseAuthError) {
      return { ok: false, error: supabaseAuthError };
    }
    if (backendError) {
      return { ok: false, error: backendError };
    }
    if (!usedBackendApi && !sbConfig.anonKey && rawId.includes('@')) {
      return {
        ok: false,
        error:
          'Este navegador não possui a chave pública do Supabase (VITE_SUPABASE_ANON_KEY) configurada para validar e-mail e senha remotamente. Entre com Google ou publique o site com o .env estático do Painel Admin.',
      };
    }
    if (!rawId.includes('@') && !knownUserEmail && !usedBackendApi) {
      return {
        ok: false,
        error:
          'Em outro navegador ou dispositivo, informe seu e-mail cadastrado e senha (em vez de apenas @usuário).',
      };
    }

    return { ok: false, error: 'Usuário/e-mail ou senha incorretos.' };
  };

  const changePassword = async (payload: {
    currentPassword?: string;
    newPassword: string;
  }): Promise<{ ok: boolean; error?: string }> => {
    const nextPass = payload.newPassword || '';
    if (nextPass.length < 6) {
      return { ok: false, error: 'A nova senha deve ter pelo menos 6 caracteres.' };
    }

    const creds = loadLocalCredentials();
    const existingCred = creds.find(
      (c) =>
        c.userId === currentUser.id ||
        c.username.toLowerCase() === currentUser.username.toLowerCase()
    );

    if (existingCred) {
      const currentAttempt = payload.currentPassword || '';
      if (!currentAttempt) {
        return { ok: false, error: 'Informe sua senha atual para alterá-la.' };
      }
      const candidateHash = await derivePasswordHash(currentAttempt, existingCred.salt);
      if (!constantTimeEqual(candidateHash, existingCred.hash)) {
        return { ok: false, error: 'A senha atual está incorreta.' };
      }
    }

    // Sync with Node backend if available
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: currentUser.id,
          username: currentUser.username,
          email: currentUser.email,
          currentPassword: payload.currentPassword || '',
          newPassword: nextPass,
        }),
      });
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const data = (await res.json()) as { ok?: boolean; error?: string };
        if (!res.ok || !data.ok) {
          return { ok: false, error: data.error || 'Não foi possível alterar a senha.' };
        }
      }
    } catch {
      // Static hosting without backend — local salted PBKDF2 store still updates
    }

    const newSalt = generateSaltHex();
    const newHash = await derivePasswordHash(nextPass, newSalt);
    const updatedCreds = creds.filter(
      (c) =>
        c.userId !== currentUser.id &&
        c.username.toLowerCase() !== currentUser.username.toLowerCase()
    );
    updatedCreds.unshift({
      userId: currentUser.id,
      username: currentUser.username.toLowerCase(),
      email: currentUser.email?.toLowerCase(),
      salt: newSalt,
      hash: newHash,
      createdAt: existingCred?.createdAt || Date.now(),
    });
    saveLocalCredentials(updatedCreds);
    setCredentialsVersion((v) => v + 1);
    showToast('Senha de acesso atualizada com sucesso');
    return { ok: true };
  };

  const purgeDemoUsers = () => {
    setState((prev) => {
      const realUsers = prev.users.filter((u) => !u.isDemoSeed);
      const keptUsers =
        realUsers.length > 0
          ? realUsers
          : prev.users.filter((u) => u.id === prev.currentUserId);
      const keptIds = new Set(keptUsers.map((u) => u.id));
      const nextCurrentId = keptIds.has(prev.currentUserId)
        ? prev.currentUserId
        : keptUsers[0]?.id || prev.currentUserId;

      return {
        ...prev,
        currentUserId: nextCurrentId,
        users: keptUsers.map((u) => ({
          ...u,
          followers: u.followers.filter((id) => keptIds.has(id)),
          following: u.following.filter((id) => keptIds.has(id)),
        })),
        posts: prev.posts.filter((p) => keptIds.has(p.authorId)),
        stories: prev.stories.filter((s) => keptIds.has(s.authorId)),
        threads: prev.threads.filter((t) => t.participantIds.every((id) => keptIds.has(id))),
        notifications: prev.notifications.filter(
          (n) => keptIds.has(n.recipientId) && keptIds.has(n.actorId)
        ),
      };
    });
    showToast('Contas fictícias removidas. Rede apontada para usuários reais.');
  };

  // Cross-device persistence helpers (Express server + Supabase direct fallback)
  const persistUserPatchRemote = (
    userId: string,
    patch: Partial<
      Pick<
        UserProfile,
        'displayName' | 'username' | 'bio' | 'website' | 'birthDate' | 'avatarUrl' | 'coverUrl' | 'followers' | 'following'
      >
    >
  ) => {
    void (async () => {
      let serverOk = false;
      try {
        const res = await fetch(`/api/social/users/${encodeURIComponent(userId)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        });
        const ct = res.headers.get('content-type') || '';
        if (res.ok && ct.includes('application/json')) {
          const data = (await res.json()) as { supabaseSynced?: boolean };
          serverOk = Boolean(data.supabaseSynced);
        }
      } catch {
        // Static hosting fallback
      }
      if (!serverOk) {
        const sbConfig = getBrowserSupabaseConfig();
        if (sbConfig.anonKey) {
          await updateUserProfileInSupabaseBrowser(sbConfig, userId, patch);
        }
      }
    })();
  };

  const persistPostRemote = async (post: Post): Promise<boolean> => {
    let nodeSaved = false;
    let serverSbHandled = false;
    let nodeRejected = false;
    try {
      const res = await fetch('/api/social/posts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ post }),
      });
      const ct = res.headers.get('content-type') || '';
      if (!res.ok) {
        nodeRejected = res.status >= 400 && ct.includes('application/json');
      } else if (ct.includes('application/json')) {
        nodeSaved = true;
        const data = (await res.json()) as {
          supabaseHandled?: boolean;
          supabaseSynced?: boolean;
        };
        serverSbHandled = Boolean(data.supabaseHandled || data.supabaseSynced);
      }
    } catch {
      // Static hosting or offline fallback
    }
    if (nodeRejected) return false;

    const sbConfig = getBrowserSupabaseConfig();
    if (!serverSbHandled && sbConfig.anonKey) {
      let ok = await upsertPostToSupabaseBrowser(sbConfig, post);
      if (!ok) {
        const author = usersRef.current.find(
          (u) => !u.isDemoSeed && (u.id === post.authorId || (post.authorUid && u.uid === post.authorUid))
        );
        if (author) {
          await syncUsersToSupabaseFromBrowser(sbConfig, [author]);
          ok = await upsertPostToSupabaseBrowser(sbConfig, post);
        }
      }
      if (!ok && !nodeSaved) return false;
      return true;
    }

    if (serverSyncAvailable && !nodeSaved) return false;
    return true;
  };

  const persistDeletePostRemote = (postId: string) => {
    void (async () => {
      try {
        await fetch(`/api/social/posts/${encodeURIComponent(postId)}`, {
          method: 'DELETE',
        });
      } catch {
        // Ignore
      }
      const sbConfig = getBrowserSupabaseConfig();
      if (sbConfig.anonKey) {
        await deletePostFromSupabaseBrowser(sbConfig, postId);
      }
    })();
  };

  const persistStoryRemote = (story: StoryItem) => {
    void (async () => {
      let serverOk = false;
      try {
        const res = await fetch('/api/social/stories', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ story }),
        });
        const ct = res.headers.get('content-type') || '';
        if (res.ok && ct.includes('application/json')) {
          const data = (await res.json()) as {
            supabaseHandled?: boolean;
            supabaseSynced?: boolean;
          };
          serverOk = Boolean(data.supabaseHandled || data.supabaseSynced);
        }
      } catch {
        // Static hosting fallback
      }
      if (!serverOk) {
        const sbConfig = getBrowserSupabaseConfig();
        if (sbConfig.anonKey) {
          const ok = await upsertStoryToSupabaseBrowser(sbConfig, story);
          if (!ok) {
            const author = usersRef.current.find(
              (u) => !u.isDemoSeed && (u.id === story.authorId || (story.authorUid && u.uid === story.authorUid))
            );
            if (author) {
              await syncUsersToSupabaseFromBrowser(sbConfig, [author]);
              await upsertStoryToSupabaseBrowser(sbConfig, story);
            }
          }
        }
      }
    })();
  };

  const persistNotificationsRemote = (
    items: Array<NotificationItem & { recipientUid?: string }>
  ) => {
    if (items.length === 0) return;
    void fetch('/api/social/notifications', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ notifications: items }),
    }).catch(() => {});
  };

  const stripTransientMessageFields = (
    msg: DirectThread['messages'][number]
  ): DirectThread['messages'][number] => {
    const clean = { ...msg };
    delete clean.deliveryStatus;
    return clean;
  };

  const persistMessageRemote = async (
    thread: DirectThread,
    senderId: string,
    recipientId: string,
    message: DirectThread['messages'][number]
  ): Promise<{ ok: boolean; error?: string }> => {
    const cleanMessage = stripTransientMessageFields(message);
    const cleanThread: DirectThread = {
      ...thread,
      messages: thread.messages.map((m) =>
        m.id === cleanMessage.id ? cleanMessage : stripTransientMessageFields(m)
      ),
    };
    let nodeOk = false;
    let serverSbHandled = false;
    let serverError: string | undefined;
    try {
      const res = await fetch('/api/social/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          threadId: cleanThread.id,
          senderId,
          recipientId,
          message: cleanMessage,
          thread: cleanThread,
        }),
      });
      const ct = res.headers.get('content-type') || '';
      if (!res.ok) {
        if (ct.includes('application/json')) {
          const errData = (await res.json().catch(() => ({}))) as { error?: string };
          serverError = errData.error || 'Falha ao enviar mensagem.';
          return { ok: false, error: serverError };
        }
      } else if (ct.includes('application/json')) {
        nodeOk = true;
        const data = (await res.json()) as {
          supabaseHandled?: boolean;
          supabaseSynced?: boolean;
        };
        serverSbHandled = Boolean(data.supabaseHandled || data.supabaseSynced);
      }
    } catch {
      // Network error or static hosting fallback
    }

    const sbConfig = getBrowserSupabaseConfig();
    if (!serverSbHandled && sbConfig.anonKey) {
      const msgPayload = {
        threadId: cleanThread.id,
        senderId,
        recipientId,
        message: cleanMessage,
      };
      let sbOk = await upsertDirectMessageToSupabaseBrowser(sbConfig, msgPayload);
      if (!sbOk) {
        const participants = [senderId, recipientId]
          .map((pid) =>
            usersRef.current.find((u) => !u.isDemoSeed && (u.id === pid || u.uid === pid))
          )
          .filter((u): u is UserProfile => Boolean(u));
        if (participants.length > 0) {
          await syncUsersToSupabaseFromBrowser(sbConfig, participants);
          sbOk = await upsertDirectMessageToSupabaseBrowser(sbConfig, msgPayload);
        }
      }
      if (nodeOk || sbOk) {
        return { ok: true };
      }
      return {
        ok: false,
        error: serverError || 'Não foi possível salvar a mensagem no servidor.',
      };
    }

    if (nodeOk || (!serverSyncAvailable && auth.currentUser?.emailVerified)) {
      return { ok: true };
    }
    return {
      ok: false,
      error: serverError || 'Sem conexão com o servidor. Toque para reenviar.',
    };
  };

  const updateProfile = (
    updates: Partial<
      Pick<
        UserProfile,
        | 'displayName'
        | 'username'
        | 'bio'
        | 'website'
        | 'birthDate'
        | 'location'
        | 'latitude'
        | 'longitude'
        | 'avatarUrl'
        | 'coverUrl'
        | 'email'
      >
    >
  ) => {
    if (!requireAuthForAction()) return;
    const normalizedUpdates = { ...updates };
    if ('birthDate' in normalizedUpdates) {
      normalizedUpdates.birthDate = sanitizeBirthDate(normalizedUpdates.birthDate);
    }
    const updatedUser: UserProfile = { ...currentUser, ...normalizedUpdates };
    setState((prev) => ({
      ...prev,
      users: prev.users.map((u) =>
        u.id === prev.currentUserId ? updatedUser : u
      ),
    }));
    if (auth.currentUser && auth.currentUser.emailVerified) {
      void upsertOwnProfileInCloud(updatedUser, auth.currentUser).catch(() => {});
    }
    if (!updatedUser.isDemoSeed) {
      void upsertCachedProfiles([updatedUser]);
      persistUserPatchRemote(updatedUser.id, normalizedUpdates);
    }
    showToast('Perfil atualizado');
  };

  const syncNotificationToCloud = (notif: NotificationItem, recipientUser?: UserProfile) => {
    if (auth.currentUser && auth.currentUser.emailVerified && recipientUser?.uid) {
      void createNotificationInCloud(notif, recipientUser.uid, auth.currentUser).catch(() => {});
    }
  };

  const toggleFollow = (targetUserId: string) => {
    if (!requireAuthForAction()) return;
    if (targetUserId === currentUser.id) return;
    const isFollowing = currentUser.following.includes(targetUserId);
    const targetUser = getUserById(targetUserId);
    const canonicalTargetId = targetUser?.id || targetUserId;
    const nextMeFollowing = isFollowing
      ? currentUser.following.filter((id) => id !== canonicalTargetId)
      : [...currentUser.following, canonicalTargetId];
    const nextTargetFollowers = targetUser
      ? isFollowing
        ? targetUser.followers.filter((id) => id !== currentUser.id)
        : [...targetUser.followers, currentUser.id]
      : [];

    const followNotif: NotificationItem | null =
      !isFollowing && canonicalTargetId !== currentUser.id
        ? {
            id: `notif_follow_${currentUser.id}_${canonicalTargetId}_${Date.now()}`,
            recipientId: canonicalTargetId,
            actorId: currentUser.id,
            type: 'follow',
            createdAt: Date.now(),
            read: false,
          }
        : null;

    setState((prev) => {
      const me = prev.users.find((u) => u.id === prev.currentUserId);
      if (!me) return prev;

      const updatedUsers = prev.users.map((u) => {
        if (u.id === prev.currentUserId) {
          return { ...u, following: nextMeFollowing };
        }
        if (u.id === canonicalTargetId) {
          return { ...u, followers: nextTargetFollowers };
        }
        return u;
      });

      const newNotifs = followNotif
        ? [followNotif, ...prev.notifications]
        : prev.notifications;

      return { ...prev, users: updatedUsers, notifications: newNotifs };
    });

    if (auth.currentUser && auth.currentUser.emailVerified) {
      void upsertOwnProfileInCloud({ ...currentUser, following: nextMeFollowing }, auth.currentUser).catch(() => {});
      if (targetUser) {
        void updateProfileFollowersInCloud(targetUser.id, nextTargetFollowers).catch(() => {});
      }
    }
    if (!currentUser.isDemoSeed) {
      persistUserPatchRemote(currentUser.id, { following: nextMeFollowing });
    }
    if (targetUser && !targetUser.isDemoSeed) {
      persistUserPatchRemote(targetUser.id, { followers: nextTargetFollowers });
    }
    if (followNotif) {
      syncNotificationToCloud(followNotif, targetUser);
      persistNotificationsRemote([{ ...followNotif, recipientUid: targetUser?.uid }]);
      void triggerServerWebPush({
        recipientId: canonicalTargetId,
        recipientUid: targetUser?.uid,
        recipientUsername: targetUser?.username,
        actorId: currentUser.id,
        actorUid: currentUser.uid,
        actorUsername: currentUser.username,
        actorDisplayName: currentUser.displayName,
        type: 'follow',
        eventId: followNotif.id,
        userSessionToken: userSessionTokenRef.current || adminMemoryToken,
      });
    }
  };

  const toggleLikePost = (postId: string) => {
    if (!requireAuthForAction()) return;
    const targetPost = state.posts.find((p) => p.id === postId);
    if (!targetPost) return;
    const actorId = currentUser.id;
    const alreadyLiked = targetPost.likes.includes(actorId);
    const nextLikes = alreadyLiked
      ? targetPost.likes.filter((id) => id !== actorId)
      : [...targetPost.likes, actorId];

    const postAuthor = getUserById(targetPost.authorId);
    const canonicalRecipientId = postAuthor?.id || targetPost.authorId || '';
    const isSelfPost =
      !canonicalRecipientId ||
      canonicalRecipientId === actorId ||
      (Boolean(currentUser.uid) && canonicalRecipientId === currentUser.uid);

    const likeNotif: NotificationItem | null =
      !alreadyLiked && !isSelfPost
        ? {
            id: `notif_like_${postId}_${actorId}_${Date.now()}`,
            recipientId: canonicalRecipientId,
            actorId,
            type: 'like',
            postId,
            createdAt: Date.now(),
            read: false,
          }
        : null;

    setPendingLikePostIds((prev) => (prev.includes(postId) ? prev : [...prev, postId]));
    setState((prev) => {
      const posts = prev.posts.map((p) =>
        p.id === postId ? { ...p, likes: nextLikes } : p
      );

      let notifications = prev.notifications;
      if (likeNotif) {
        const recentDuplicate = prev.notifications.some(
          (n) =>
            n.type === 'like' &&
            n.postId === postId &&
            n.actorId === prev.currentUserId &&
            n.recipientId === likeNotif.recipientId &&
            Date.now() - n.createdAt < 60_000
        );
        if (!recentDuplicate) {
          notifications = [likeNotif, ...prev.notifications];
        }
      }

      return { ...prev, posts, notifications };
    });

    if (likeNotif) {
      syncNotificationToCloud(likeNotif, postAuthor);
      persistNotificationsRemote([{ ...likeNotif, recipientUid: postAuthor?.uid }]);
      void triggerServerWebPush({
        recipientId: likeNotif.recipientId,
        recipientUid: postAuthor?.uid,
        recipientUsername: postAuthor?.username,
        actorId,
        actorUid: currentUser.uid,
        actorUsername: currentUser.username,
        actorDisplayName: currentUser.displayName,
        type: 'like',
        postId,
        eventId: likeNotif.id,
        userSessionToken: userSessionTokenRef.current || adminMemoryToken,
      });
    }

    const updatedPost = { ...targetPost, likes: nextLikes };
    void (async () => {
      try {
        const [cloudOk, remoteOk] = await Promise.all([
          auth.currentUser && auth.currentUser.emailVerified
            ? updatePostInteractionInCloud(updatedPost)
                .then(() => true)
                .catch(() => false)
            : Promise.resolve(true),
          persistPostRemote(updatedPost),
        ]);
        if (!remoteOk && (!auth.currentUser?.emailVerified || !cloudOk)) {
          setState((prev) => ({
            ...prev,
            posts: prev.posts.map((p) => {
              if (p.id !== postId) return p;
              const rolledLikes = alreadyLiked
                ? Array.from(new Set([...p.likes, actorId]))
                : p.likes.filter((id) => id !== actorId);
              return { ...p, likes: rolledLikes };
            }),
            notifications: likeNotif
              ? prev.notifications.filter((n) => n.id !== likeNotif.id)
              : prev.notifications,
          }));
          showToast('Não foi possível salvar a curtida no servidor.');
        }
      } finally {
        setPendingLikePostIds((prev) => prev.filter((id) => id !== postId));
      }
    })();
  };

  const toggleSavePost = (postId: string) => {
    if (!requireAuthForAction()) return;
    const targetPost = state.posts.find((p) => p.id === postId);
    const saved = targetPost?.savedBy.includes(currentUser.id);
    const nextSavedBy = targetPost
      ? saved
        ? targetPost.savedBy.filter((id) => id !== currentUser.id)
        : [...targetPost.savedBy, currentUser.id]
      : [];

    setState((prev) => ({
      ...prev,
      posts: prev.posts.map((p) =>
        p.id === postId ? { ...p, savedBy: nextSavedBy } : p
      ),
    }));

    if (targetPost) {
      const updatedPost = { ...targetPost, savedBy: nextSavedBy };
      if (auth.currentUser && auth.currentUser.emailVerified) {
        void updatePostInteractionInCloud(updatedPost).catch(() => {});
      }
      persistPostRemote(updatedPost);
    }
  };

  const addComment = (
    postId: string,
    text: string,
    parentCommentId?: string,
    replyTarget?: { userId?: string; username?: string }
  ): boolean => {
    if (!requireAuthForAction()) return false;
    const trimmed = text.trim();
    if (!trimmed) return false;

    const modCheck = moderateSubmission({
      kind: 'comment',
      text: trimmed,
      config: siteMetaRef.current.contentModeration,
    });
    if (!modCheck.allowed) {
      showToast(modCheck.reason || 'Comentário bloqueado pelas regras de moderação.');
      return false;
    }

    const targetPost = state.posts.find((p) => p.id === postId);
    const now = Date.now();
    const replyTargetUser = replyTarget?.userId
      ? getUserById(replyTarget.userId)
      : replyTarget?.username
      ? getUserById(replyTarget.username)
      : undefined;
    const resolvedReplyTargetHandle =
      replyTarget?.username?.trim().replace(/^@/, '') || replyTargetUser?.username;
    const resolvedReplyTargetId = replyTargetUser?.id || replyTarget?.userId;

    const nextComments = targetPost
      ? parentCommentId
        ? targetPost.comments.map((c) =>
            c.id === parentCommentId
              ? {
                  ...c,
                  replies: [
                    ...c.replies,
                    {
                      id: `rep_${now}`,
                      userId: currentUser.id,
                      text: trimmed,
                      createdAt: now,
                      likes: [],
                      ...(resolvedReplyTargetId
                        ? { replyToUserId: resolvedReplyTargetId }
                        : {}),
                      ...(resolvedReplyTargetHandle
                        ? { replyToUsername: resolvedReplyTargetHandle }
                        : {}),
                    },
                  ],
                }
              : c
          )
        : [
            ...targetPost.comments,
            {
              id: `com_${now}`,
              userId: currentUser.id,
              text: trimmed,
              createdAt: now,
              likes: [],
              replies: [],
            },
          ]
      : [];

    const newNotifications: Array<{ notif: NotificationItem; user?: UserProfile }> = [];
    const postAuthor = targetPost ? getUserById(targetPost.authorId) : undefined;
    const postAuthorId = postAuthor?.id || targetPost?.authorId || '';
    const isSelfPost =
      !postAuthorId ||
      postAuthorId === currentUser.id ||
      (Boolean(currentUser.uid) && postAuthorId === currentUser.uid);

    if (targetPost && !isSelfPost) {
      newNotifications.push({
        notif: {
          id: `notif_com_${now}_${Math.random().toString(36).slice(2, 6)}`,
          recipientId: postAuthorId,
          actorId: currentUser.id,
          type: 'comment',
          postId,
          text: trimmed.slice(0, 200),
          createdAt: now,
          read: false,
        },
        user: postAuthor,
      });
    }

    let parentAuthorIdNotified = '';
    if (targetPost && parentCommentId) {
      const parentComment = targetPost.comments.find((c) => c.id === parentCommentId);
      if (parentComment) {
        const parentAuthor = getUserById(parentComment.userId);
        const parentAuthorId = parentAuthor?.id || parentComment.userId;
        const isSelfParent =
          parentAuthorId === currentUser.id ||
          (Boolean(currentUser.uid) && parentAuthorId === currentUser.uid);
        if (!isSelfParent && parentAuthorId !== postAuthorId) {
          parentAuthorIdNotified = parentAuthorId;
          newNotifications.push({
            notif: {
              id: `notif_rep_${now}_${Math.random().toString(36).slice(2, 6)}`,
              recipientId: parentAuthorId,
              actorId: currentUser.id,
              type: 'comment',
              postId,
              text: trimmed.slice(0, 200),
              createdAt: now,
              read: false,
            },
            user: parentAuthor,
          });
        }
      }
    }

    if (
      targetPost &&
      parentCommentId &&
      resolvedReplyTargetId &&
      resolvedReplyTargetId !== currentUser.id &&
      resolvedReplyTargetId !== currentUser.uid &&
      resolvedReplyTargetId !== postAuthorId &&
      resolvedReplyTargetId !== parentAuthorIdNotified
    ) {
      newNotifications.push({
        notif: {
          id: `notif_repto_${now}_${Math.random().toString(36).slice(2, 6)}`,
          recipientId: resolvedReplyTargetId,
          actorId: currentUser.id,
          type: 'comment',
          postId,
          text: trimmed.slice(0, 200),
          createdAt: now,
          read: false,
        },
        user: replyTargetUser,
      });
    }

    const mentionedUsers = extractMentionedUsers(trimmed, state.users, [
      currentUser.id,
      currentUser.uid || '',
    ]);
    for (const mentioned of mentionedUsers) {
      newNotifications.push({
        notif: {
          id: `notif_men_${now}_${mentioned.id}_${Math.random().toString(36).slice(2, 5)}`,
          recipientId: mentioned.id,
          actorId: currentUser.id,
          type: 'mention',
          postId,
          text: trimmed.slice(0, 200),
          createdAt: now,
          read: false,
        },
        user: mentioned,
      });
    }

    setState((prev) => {
      const posts = prev.posts.map((p) =>
        p.id === postId ? { ...p, comments: nextComments } : p
      );

      const notifications =
        newNotifications.length > 0
          ? [...newNotifications.map((entry) => entry.notif), ...prev.notifications]
          : prev.notifications;

      return { ...prev, posts, notifications };
    });

    if (newNotifications.length > 0) {
      persistNotificationsRemote(
        newNotifications.map((entry) => ({
          ...entry.notif,
          recipientUid: entry.user?.uid,
        }))
      );
    }

    for (const entry of newNotifications) {
      syncNotificationToCloud(entry.notif, entry.user);
      void triggerServerWebPush({
        recipientId: entry.notif.recipientId,
        recipientUid: entry.user?.uid,
        recipientUsername: entry.user?.username,
        actorId: currentUser.id,
        actorUid: currentUser.uid,
        actorUsername: currentUser.username,
        actorDisplayName: currentUser.displayName,
        type: entry.notif.type === 'mention' ? 'mention' : 'comment',
        postId,
        text: entry.notif.text,
        eventId: entry.notif.id,
        userSessionToken: userSessionTokenRef.current || adminMemoryToken,
      });
    }

    if (targetPost) {
      const updatedPost = { ...targetPost, comments: nextComments };
      if (auth.currentUser && auth.currentUser.emailVerified) {
        void updatePostInteractionInCloud(updatedPost).catch(() => {});
      }
      persistPostRemote(updatedPost);
    }
    return true;
  };

  const editComment = (postId: string, commentId: string, text: string): boolean => {
    if (!requireAuthForAction()) return false;
    const trimmed = text.trim();
    if (!trimmed) return false;

    const modCheck = moderateSubmission({
      kind: 'comment',
      text: trimmed,
      config: siteMetaRef.current.contentModeration,
    });
    if (!modCheck.allowed) {
      showToast(modCheck.reason || 'Comentário bloqueado pelas regras de moderação.');
      return false;
    }

    const targetPost = state.posts.find((p) => p.id === postId);
    const targetComment = targetPost?.comments.find((c) => c.id === commentId);
    if (!targetPost || !targetComment) return false;
    const isAuthor =
      targetComment.userId === currentUser.id ||
      (Boolean(currentUser.uid) && targetComment.userId === currentUser.uid);
    if (!isAuthor) return false;

    const now = Date.now();
    const nextComments = targetPost.comments.map((c) =>
      c.id === commentId ? { ...c, text: trimmed, editedAt: now } : c
    );
    const updatedPost = { ...targetPost, comments: nextComments };

    setState((prev) => ({
      ...prev,
      posts: prev.posts.map((p) => (p.id === postId ? updatedPost : p)),
    }));
    if (auth.currentUser && auth.currentUser.emailVerified) {
      void updatePostInteractionInCloud(updatedPost).catch(() => {});
    }
    void persistPostRemote(updatedPost);
    showToast('Comentário atualizado');
    return true;
  };

  const deleteComment = (postId: string, commentId: string) => {
    if (!requireAuthForAction()) return;
    const targetPost = state.posts.find((p) => p.id === postId);
    const targetComment = targetPost?.comments.find((c) => c.id === commentId);
    if (!targetPost || !targetComment) return;

    const myIds = new Set([currentUser.id, currentUser.uid || ''].filter(Boolean));
    const isAdminActor =
      isExclusiveAdminUser(auth.currentUser) ||
      (currentUser.email || '').trim().toLowerCase() === ADMIN_EMAIL.toLowerCase();
    const canDelete =
      myIds.has(targetComment.userId) || myIds.has(targetPost.authorId) || isAdminActor;
    if (!canDelete) return;

    const nextComments = targetPost.comments.filter((c) => c.id !== commentId);
    const updatedPost = { ...targetPost, comments: nextComments };

    setState((prev) => ({
      ...prev,
      posts: prev.posts.map((p) => (p.id === postId ? updatedPost : p)),
    }));
    if (auth.currentUser && auth.currentUser.emailVerified) {
      void updatePostInteractionInCloud(updatedPost).catch(() => {});
    }
    void persistPostRemote(updatedPost);
    showToast('Comentário excluído');
  };

  const editReply = (
    postId: string,
    commentId: string,
    replyId: string,
    text: string
  ): boolean => {
    if (!requireAuthForAction()) return false;
    const trimmed = text.trim();
    if (!trimmed) return false;

    const modCheck = moderateSubmission({
      kind: 'comment',
      text: trimmed,
      config: siteMetaRef.current.contentModeration,
    });
    if (!modCheck.allowed) {
      showToast(modCheck.reason || 'Resposta bloqueada pelas regras de moderação.');
      return false;
    }

    const targetPost = state.posts.find((p) => p.id === postId);
    const parentComment = targetPost?.comments.find((c) => c.id === commentId);
    const targetReply = parentComment?.replies.find((r) => r.id === replyId);
    if (!targetPost || !parentComment || !targetReply) return false;

    const isAuthor =
      targetReply.userId === currentUser.id ||
      (Boolean(currentUser.uid) && targetReply.userId === currentUser.uid);
    if (!isAuthor) return false;

    const now = Date.now();
    const nextComments = targetPost.comments.map((c) =>
      c.id === commentId
        ? {
            ...c,
            replies: c.replies.map((r) =>
              r.id === replyId ? { ...r, text: trimmed, editedAt: now } : r
            ),
          }
        : c
    );
    const updatedPost = { ...targetPost, comments: nextComments };

    setState((prev) => ({
      ...prev,
      posts: prev.posts.map((p) => (p.id === postId ? updatedPost : p)),
    }));
    if (auth.currentUser && auth.currentUser.emailVerified) {
      void updatePostInteractionInCloud(updatedPost).catch(() => {});
    }
    void persistPostRemote(updatedPost);
    showToast('Resposta atualizada');
    return true;
  };

  const deleteReply = (postId: string, commentId: string, replyId: string) => {
    if (!requireAuthForAction()) return;
    const targetPost = state.posts.find((p) => p.id === postId);
    const parentComment = targetPost?.comments.find((c) => c.id === commentId);
    const targetReply = parentComment?.replies.find((r) => r.id === replyId);
    if (!targetPost || !parentComment || !targetReply) return;

    const myIds = new Set([currentUser.id, currentUser.uid || ''].filter(Boolean));
    const isAdminActor =
      isExclusiveAdminUser(auth.currentUser) ||
      (currentUser.email || '').trim().toLowerCase() === ADMIN_EMAIL.toLowerCase();
    const canDelete =
      myIds.has(targetReply.userId) || myIds.has(targetPost.authorId) || isAdminActor;
    if (!canDelete) return;

    const nextComments = targetPost.comments.map((c) =>
      c.id === commentId
        ? { ...c, replies: c.replies.filter((r) => r.id !== replyId) }
        : c
    );
    const updatedPost = { ...targetPost, comments: nextComments };

    setState((prev) => ({
      ...prev,
      posts: prev.posts.map((p) => (p.id === postId ? updatedPost : p)),
    }));
    if (auth.currentUser && auth.currentUser.emailVerified) {
      void updatePostInteractionInCloud(updatedPost).catch(() => {});
    }
    void persistPostRemote(updatedPost);
    showToast('Resposta excluída');
  };

  const toggleLikeComment = (postId: string, commentId: string) => {
    if (!requireAuthForAction()) return;
    const targetPost = state.posts.find((p) => p.id === postId);
    const nextComments = targetPost
      ? targetPost.comments.map((c) => {
          if (c.id !== commentId) return c;
          const liked = c.likes.includes(currentUser.id);
          return {
            ...c,
            likes: liked
              ? c.likes.filter((id) => id !== currentUser.id)
              : [...c.likes, currentUser.id],
          };
        })
      : [];

    setState((prev) => ({
      ...prev,
      posts: prev.posts.map((p) =>
        p.id === postId ? { ...p, comments: nextComments } : p
      ),
    }));

    if (targetPost) {
      persistPostRemote({ ...targetPost, comments: nextComments });
    }
  };

  const deletePost = (postId: string) => {
    if (!requireAuthForAction()) return;
    setState((prev) => ({
      ...prev,
      posts: prev.posts.filter((p) => p.id !== postId),
    }));
    if (selectedPostId === postId) setSelectedPostId(null);
    if (auth.currentUser && auth.currentUser.emailVerified) {
      void deletePostInCloud(postId).catch(() => {});
    }
    persistDeletePostRemote(postId);
    showToast('Publicação removida');
  };

  const recordReelView = (postId: string) => {
    const targetPost = state.posts.find((p) => p.id === postId);
    if (!targetPost) return;
    const viewerId =
      state.isAuthenticated && !currentUser.isDemoSeed
        ? currentUser.id
        : getOrCreateViewerDeviceId();
    const dedupeKey = `${postId}:${viewerId}`;
    if (recordedReelViewsRef.current.has(dedupeKey)) return;
    recordedReelViewsRef.current.add(dedupeKey);

    const prevViews = Array.isArray(targetPost.views) ? targetPost.views : [];
    if (prevViews.includes(viewerId)) return;

    const nextViews = [...prevViews, viewerId].slice(0, 5000);
    const updatedPost: Post = { ...targetPost, views: nextViews };

    skipNextServerPushRef.current = true;
    setState((prev) => ({
      ...prev,
      posts: prev.posts.map((p) => (p.id === postId ? updatedPost : p)),
    }));

    if (auth.currentUser && auth.currentUser.emailVerified) {
      void updatePostInteractionInCloud(updatedPost).catch(() => {});
    }
    void fetch(`/api/social/posts/${encodeURIComponent(postId)}/view`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ viewerId }),
    }).catch(() => {});
  };

  const publishPost = (payload: {
    mediaUrls: string[];
    mediaAssets?: {
      url: string;
      mediaType?: 'image' | 'video';
      durationSec?: number;
      filterCss?: string;
    }[];
    postType?: 'media' | 'text';
    textStyle?: TextPostStyle;
    caption: string;
    location?: string;
    latitude?: number;
    longitude?: number;
    category: PostCategory;
    aspectRatio: '1:1' | '4:5' | '16:9' | '9:16';
    isReel?: boolean;
    audioTrack?: string;
    sensitiveContent?: boolean;
  }): boolean => {
    if (!requireAuthForAction()) return false;
    if (currentUser.restricted) {
      showToast('Conta restrita pela administração — publicação bloqueada');
      return false;
    }
    const isTextPost = payload.postType === 'text';
    if (isTextPost && !payload.caption.trim()) {
      showToast('Escreva um texto antes de publicar no feed.');
      return false;
    }
    const modCheck = moderateSubmission({
      kind: payload.isReel ? 'reel' : 'post',
      text: [payload.caption, payload.location, payload.audioTrack].filter(Boolean).join(' '),
      mediaHints: payload.mediaUrls,
      manualSensitive: payload.sensitiveContent,
      config: siteMetaRef.current.contentModeration,
    });
    if (!modCheck.allowed) {
      showToast(modCheck.reason || 'Publicação bloqueada pela política de moderação da Lumina.');
      return false;
    }

    const assets: {
      url: string;
      mediaType?: 'image' | 'video';
      durationSec?: number;
      filterCss?: string;
    }[] = isTextPost
      ? []
      : payload.mediaAssets && payload.mediaAssets.length > 0
      ? payload.mediaAssets
      : payload.mediaUrls.map((url) => ({ url, mediaType: 'image' as const }));

    const now = Date.now();
    const isCovered = Boolean(modCheck.covered || payload.sensitiveContent);
    const newPost: Post = {
      id: `post_${now}_${Math.random().toString(36).slice(2, 6)}`,
      authorId: currentUser.id,
      authorUid: currentUser.uid || auth.currentUser?.uid,
      postType: isTextPost ? 'text' : 'media',
      textStyle: isTextPost ? payload.textStyle || 'clean' : undefined,
      media: assets.map((asset, idx) => ({
        id: `m_${now}_${idx}`,
        url: asset.url,
        alt: payload.caption.slice(0, 80) || 'Publicação na Lumina',
        mediaType: asset.mediaType || 'image',
        durationSec: asset.durationSec,
        filterCss: asset.filterCss,
      })),
      caption: payload.caption.trim(),
      location: payload.location?.trim() || undefined,
      latitude:
        typeof payload.latitude === 'number' && Number.isFinite(payload.latitude)
          ? payload.latitude
          : undefined,
      longitude:
        typeof payload.longitude === 'number' && Number.isFinite(payload.longitude)
          ? payload.longitude
          : undefined,
      category: payload.category,
      aspectRatio: isTextPost ? '1:1' : payload.aspectRatio,
      isReel: isTextPost ? false : payload.isReel,
      audioTrack: payload.audioTrack,
      ...(isCovered
        ? {
            sensitiveContent: true,
            sensitiveReason: modCheck.matchedCategory === 'violence' ? 'violence' : 'manual',
          }
        : {}),
      likes: [],
      savedBy: [],
      comments: [],
      views: [],
      createdAt: now,
    };

    const captionMentions = extractMentionedUsers(newPost.caption, state.users, [
      currentUser.id,
      currentUser.uid || '',
    ]).map((mentioned) => ({
      user: mentioned,
      notif: {
        id: `notif_postmen_${now}_${mentioned.id}_${Math.random().toString(36).slice(2, 5)}`,
        recipientId: mentioned.id,
        actorId: currentUser.id,
        type: 'mention' as const,
        postId: newPost.id,
        text: newPost.caption.slice(0, 200),
        createdAt: now,
        read: false,
      },
    }));

    setState((prev) => ({
      ...prev,
      posts: [newPost, ...prev.posts],
      notifications:
        captionMentions.length > 0
          ? [...captionMentions.map((m) => m.notif), ...prev.notifications]
          : prev.notifications,
    }));
    if (captionMentions.length > 0) {
      persistNotificationsRemote(
        captionMentions.map((entry) => ({
          ...entry.notif,
          recipientUid: entry.user.uid,
        }))
      );
    }

    for (const entry of captionMentions) {
      syncNotificationToCloud(entry.notif, entry.user);
      void triggerServerWebPush({
        recipientId: entry.notif.recipientId,
        recipientUid: entry.user.uid,
        recipientUsername: entry.user.username,
        actorId: currentUser.id,
        actorUid: currentUser.uid,
        actorUsername: currentUser.username,
        actorDisplayName: currentUser.displayName,
        type: 'mention',
        postId: newPost.id,
        text: entry.notif.text,
        eventId: entry.notif.id,
        userSessionToken: userSessionTokenRef.current || adminMemoryToken,
      });
    }
    if (auth.currentUser && auth.currentUser.emailVerified) {
      void createPostInCloud(newPost, currentUser, auth.currentUser).catch(() => {});
    }
    if (!currentUser.isDemoSeed) {
      void persistPostRemote(newPost);
    }
    setActiveNav(!isTextPost && payload.isReel ? 'reels' : 'feed');
    showToast(
      isCovered
        ? 'Publicação enviada com cobertura de conteúdo sensível'
        : isTextPost
        ? 'Texto publicado no feed'
        : payload.isReel
        ? 'Reel publicado no feed'
        : 'Publicação compartilhada'
    );
    return true;
  };

  const publishStory = (payload: {
    mediaUrl: string;
    mediaType?: 'image' | 'video';
    durationSec?: number;
    caption?: string;
    location?: string;
    storyType?: 'media' | 'text';
    templateId?: string;
    templateBg?: string;
    templateTextColor?: string;
    musicUrl?: string;
    musicTitle?: string;
    sensitiveContent?: boolean;
  }): boolean => {
    if (!requireAuthForAction()) return false;
    if (currentUser.restricted) {
      showToast('Conta restrita pela administração — Story bloqueado');
      return false;
    }
    const isTextStory = payload.storyType === 'text' || !payload.mediaUrl;
    const isVideoStory = !isTextStory && payload.mediaType === 'video';
    if (isVideoStory) {
      const rules = normalizeStoryVideoRules(siteMetaRef.current.storyVideoRules);
      if (!rules.allowVideoStories) {
        showToast('Vídeos nos Stories estão desativados pelo Administrador.');
        return false;
      }
      if (
        typeof payload.durationSec === 'number' &&
        payload.durationSec > rules.maxStoryVideoDurationSec
      ) {
        showToast(
          `O vídeo do Story excede o máximo de ${rules.maxStoryVideoDurationSec}s definido no Painel ADM.`
        );
        return false;
      }
    }
    const modCheck = moderateSubmission({
      kind: 'story',
      text: [payload.caption, payload.location, payload.musicTitle].filter(Boolean).join(' '),
      mediaHints: payload.mediaUrl ? [payload.mediaUrl] : [],
      manualSensitive: payload.sensitiveContent,
      config: siteMetaRef.current.contentModeration,
    });
    if (!modCheck.allowed) {
      showToast(modCheck.reason || 'Story bloqueado pela política de moderação da Lumina.');
      return false;
    }

    const isCovered = Boolean(modCheck.covered || payload.sensitiveContent);
    const newStory: StoryItem = {
      id: `story_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      authorId: currentUser.id,
      authorUid: currentUser.uid || auth.currentUser?.uid,
      storyType: isTextStory ? 'text' : 'media',
      ...(!isTextStory
        ? {
            mediaType: payload.mediaType === 'video' ? 'video' : 'image',
            ...(typeof payload.durationSec === 'number' && Number.isFinite(payload.durationSec)
              ? { durationSec: Math.round(payload.durationSec) }
              : {}),
          }
        : {}),
      templateId: payload.templateId,
      templateBg: payload.templateBg,
      templateTextColor: payload.templateTextColor,
      musicUrl: payload.musicUrl?.trim() || undefined,
      musicTitle: payload.musicTitle?.trim() || undefined,
      mediaUrl: isTextStory ? '' : payload.mediaUrl,
      caption: payload.caption?.trim() || undefined,
      location: payload.location?.trim() || undefined,
      ...(isCovered
        ? {
            sensitiveContent: true,
            sensitiveReason: modCheck.matchedCategory === 'violence' ? 'violence' : 'manual',
          }
        : {}),
      createdAt: Date.now(),
      viewedBy: [],
      reactions: [],
    };
    setState((prev) => ({
      ...prev,
      stories: [newStory, ...prev.stories],
    }));
    if (auth.currentUser && auth.currentUser.emailVerified) {
      void createStoryInCloud(newStory, currentUser, auth.currentUser).catch(() => {});
    }
    if (!currentUser.isDemoSeed) {
      persistStoryRemote(newStory);
    }
    setActiveNav('feed');
    showToast(
      isCovered
        ? 'Story publicado com cobertura de conteúdo sensível'
        : 'Story publicado por 24 horas'
    );
    return true;
  };

  const markStoryViewed = (storyId: string) => {
    const story = state.stories.find((s) => s.id === storyId);
    if (!story || story.viewedBy.includes(currentUser.id)) return;
    const nextViewed = [...story.viewedBy, currentUser.id];
    const updatedStory = { ...story, viewedBy: nextViewed };
    setState((prev) => ({
      ...prev,
      stories: prev.stories.map((s) =>
        s.id === storyId ? updatedStory : s
      ),
    }));
    if (auth.currentUser && auth.currentUser.emailVerified) {
      void updateStoryInteractionInCloud(updatedStory).catch(() => {});
    }
    persistStoryRemote(updatedStory);
  };

  const reactToStory = (storyId: string, emoji: string) => {
    if (!requireAuthForAction()) return;
    const story = state.stories.find((s) => s.id === storyId);
    const nextReactions = story
      ? [...story.reactions, { userId: currentUser.id, emoji }]
      : [];
    const updatedStory = story ? { ...story, reactions: nextReactions } : null;
    setState((prev) => ({
      ...prev,
      stories: prev.stories.map((s) =>
        s.id === storyId ? { ...s, reactions: nextReactions } : s
      ),
    }));
    if (updatedStory) {
      if (auth.currentUser && auth.currentUser.emailVerified) {
        void updateStoryInteractionInCloud(updatedStory).catch(() => {});
      }
      persistStoryRemote(updatedStory);
    }
    showToast(`Reação ${emoji} enviada`);
  };

  // Direct messages for real users (cross-device via Node server + Supabase + Firestore)
  const blockedUserIds = useMemo(() => {
    const raw = chatPrefs.blockedByUser[currentUser.id] || [];
    const uidRaw = currentUser.uid ? chatPrefs.blockedByUser[currentUser.uid] || [] : [];
    return Array.from(new Set([...raw, ...uidRaw]));
  }, [chatPrefs.blockedByUser, currentUser.id, currentUser.uid]);

  const mutedThreadIds = useMemo(() => {
    const raw = chatPrefs.mutedByUser[currentUser.id] || [];
    const uidRaw = currentUser.uid ? chatPrefs.mutedByUser[currentUser.uid] || [] : [];
    return Array.from(new Set([...raw, ...uidRaw]));
  }, [chatPrefs.mutedByUser, currentUser.id, currentUser.uid]);

  const pinnedThreadIds = useMemo(() => {
    const raw = chatPrefs.pinnedByUser[currentUser.id] || [];
    const uidRaw = currentUser.uid ? chatPrefs.pinnedByUser[currentUser.uid] || [] : [];
    return Array.from(new Set([...raw, ...uidRaw]));
  }, [chatPrefs.pinnedByUser, currentUser.id, currentUser.uid]);

  const isUserBlocked = (userId: string): boolean => {
    if (!userId) return false;
    const target = getUserById(userId);
    const candidates = [userId, target?.id || '', target?.uid || ''].filter(Boolean);
    return candidates.some((id) => blockedUserIds.includes(id));
  };

  const blockUser = (userId: string) => {
    if (!requireAuthForAction()) return;
    const target = getUserById(userId);
    const canonicalId = target?.id || userId;
    if (!canonicalId || canonicalId === currentUser.id) return;

    let nextBlockedForMe: string[] = [];
    setChatPrefs((prev) => {
      const existing = prev.blockedByUser[currentUser.id] || [];
      nextBlockedForMe = Array.from(new Set([...existing, canonicalId]));
      const nextStore: ChatPrefsStore = {
        ...prev,
        blockedByUser: {
          ...prev.blockedByUser,
          [currentUser.id]: nextBlockedForMe,
        },
      };
      saveChatPrefs(nextStore);
      return nextStore;
    });

    // Clear unread badge for conversations with blocked user
    setState((prev) => ({
      ...prev,
      threads: prev.threads.map((t) => {
        if (!t.participantIds.includes(canonicalId) && !(target?.uid && t.participantIds.includes(target.uid))) {
          return t;
        }
        return {
          ...t,
          unreadBy: t.unreadBy.filter(
            (id) => id !== currentUser.id && id !== currentUser.uid
          ),
        };
      }),
    }));

    if (activeCallRef.current && (activeCallRef.current.peerId === canonicalId || activeCallRef.current.peerId === target?.uid)) {
      endActiveCall('rejected');
    }

    if (serverSyncAvailable && !currentUser.isDemoSeed) {
      void fetch('/api/social/blocks', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: currentUser.id,
          blockedIds: nextBlockedForMe,
        }),
      }).catch(() => {});
    }
    showToast(
      target ? `@${target.username} bloqueado(a)` : 'Usuário bloqueado'
    );
  };

  const unblockUser = (userId: string) => {
    if (!requireAuthForAction()) return;
    const target = getUserById(userId);
    const removeSet = new Set([userId, target?.id || '', target?.uid || ''].filter(Boolean));
    let nextBlockedForMe: string[] = [];

    setChatPrefs((prev) => {
      const existing = prev.blockedByUser[currentUser.id] || [];
      nextBlockedForMe = existing.filter((id) => !removeSet.has(id));
      const nextStore: ChatPrefsStore = {
        ...prev,
        blockedByUser: {
          ...prev.blockedByUser,
          [currentUser.id]: nextBlockedForMe,
        },
      };
      saveChatPrefs(nextStore);
      return nextStore;
    });

    if (serverSyncAvailable && !currentUser.isDemoSeed) {
      void fetch('/api/social/blocks', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: currentUser.id,
          blockedIds: nextBlockedForMe,
        }),
      }).catch(() => {});
    }
    showToast(
      target ? `@${target.username} desbloqueado(a)` : 'Usuário desbloqueado'
    );
  };

  const toggleMuteThread = (threadId: string) => {
    if (!threadId) return;
    const willMute = !mutedThreadIds.includes(threadId);
    setChatPrefs((prev) => {
      const existing = prev.mutedByUser[currentUser.id] || [];
      const nextList = willMute
        ? Array.from(new Set([...existing, threadId]))
        : existing.filter((id) => id !== threadId);
      const nextStore: ChatPrefsStore = {
        ...prev,
        mutedByUser: {
          ...prev.mutedByUser,
          [currentUser.id]: nextList,
        },
      };
      saveChatPrefs(nextStore);
      return nextStore;
    });
    showToast(willMute ? 'Conversa silenciada' : 'Notificações da conversa reativadas');
  };

  const togglePinThread = (threadId: string) => {
    if (!threadId) return;
    const willPin = !pinnedThreadIds.includes(threadId);
    setChatPrefs((prev) => {
      const existing = prev.pinnedByUser[currentUser.id] || [];
      const nextList = willPin
        ? Array.from(new Set([threadId, ...existing]))
        : existing.filter((id) => id !== threadId);
      const nextStore: ChatPrefsStore = {
        ...prev,
        pinnedByUser: {
          ...prev.pinnedByUser,
          [currentUser.id]: nextList,
        },
      };
      saveChatPrefs(nextStore);
      return nextStore;
    });
    showToast(willPin ? 'Conversa fixada no topo' : 'Conversa desafixada');
  };

  const clearThreadMessages = (threadId: string) => {
    if (!threadId) return;
    const now = Date.now();
    threadReadWatermarkRef.current = {
      ...threadReadWatermarkRef.current,
      [threadId]: now,
    };
    saveThreadReadWatermarks(threadReadWatermarkRef.current);
    setState((prev) => ({
      ...prev,
      threads: prev.threads.map((t) =>
        t.id === threadId ? { ...t, messages: [], unreadBy: [], updatedAt: now } : t
      ),
    }));
    showToast('Histórico da conversa limpo neste dispositivo');
  };

  const deleteThread = (threadId: string) => {
    if (!threadId) return;
    const now = Date.now();
    threadReadWatermarkRef.current = {
      ...threadReadWatermarkRef.current,
      [threadId]: now,
    };
    saveThreadReadWatermarks(threadReadWatermarkRef.current);
    setState((prev) => ({
      ...prev,
      threads: prev.threads.filter((t) => t.id !== threadId),
    }));
    showToast('Conversa removida da lista');
  };

  const sendMessage = (
    recipientId: string,
    text: string,
    options?: {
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
      isCallLog?: boolean;
      callType?: CallType;
      callStatus?: 'completed' | 'missed' | 'rejected';
      callDurationSec?: number;
    }
  ) => {
    if (!requireAuthForAction()) return;
    const resolvedRecipient = getUserById(recipientId);
    const canonicalRecipientId = resolvedRecipient?.id || recipientId;
    if (!options?.isCallLog && isUserBlocked(canonicalRecipientId)) {
      showToast('Desbloqueie este usuário para enviar mensagens.');
      return;
    }

    const trimmed = text.trim();
    if (
      !trimmed &&
      !options?.sharedPostId &&
      !options?.audioUrl &&
      !options?.videoUrl &&
      !options?.fileUrl &&
      !options?.isCallLog
    ) {
      return;
    }

    const now = Date.now();
    const msgId = `dm_${now}_${Math.random().toString(36).slice(2, 6)}`;
    const fallbackLabel = options?.isCallLog
      ? options.callType === 'video'
        ? 'Chamada de vídeo'
        : 'Chamada de áudio'
      : options?.audioUrl
      ? 'Mensagem de voz'
      : options?.videoUrl
      ? 'Vídeo'
      : options?.fileUrl
      ? `Arquivo: ${options.fileName || 'anexo'}`
      : options?.sharedPostId
      ? 'Compartilhou uma publicação'
      : '';

    const initialDeliveryStatus: 'sending' | 'sent' =
      currentUser.isDemoSeed || options?.isCallLog ? 'sent' : 'sending';

    const newMsg: DirectThread['messages'][number] = {
      id: msgId,
      senderId: currentUser.id,
      text: trimmed || fallbackLabel,
      sharedPostId: options?.sharedPostId,
      storyReplyUrl: options?.storyReplyUrl,
      audioUrl: options?.audioUrl,
      audioDurationSec: options?.audioDurationSec,
      videoUrl: options?.videoUrl,
      videoName: options?.videoName,
      fileUrl: options?.fileUrl,
      fileName: options?.fileName,
      fileMime: options?.fileMime,
      fileSize: options?.fileSize,
      replyToId: options?.replyToId,
      replyToSenderId: options?.replyToSenderId,
      replyToText: options?.replyToText,
      isCallLog: options?.isCallLog,
      callType: options?.callType,
      callStatus: options?.callStatus,
      callDurationSec: options?.callDurationSec,
      readBy: [currentUser.id],
      deliveryStatus: initialDeliveryStatus,
      createdAt: now,
    };

    const existingThread = state.threads.find(
      (t) =>
        t.participantIds.includes(currentUser.id) &&
        (t.participantIds.includes(canonicalRecipientId) ||
          (resolvedRecipient?.uid ? t.participantIds.includes(resolvedRecipient.uid) : false))
    );

    const updatedThread: DirectThread = existingThread
      ? {
          ...existingThread,
          messages: [...existingThread.messages, newMsg],
          unreadBy:
            canonicalRecipientId !== currentUser.id ? [canonicalRecipientId] : [],
          lastReadBy: {
            ...(existingThread.lastReadBy || {}),
            [currentUser.id]: now,
          },
          updatedAt: now,
        }
      : {
          id: canonicalThreadIdForPair(currentUser.id, canonicalRecipientId),
          participantIds: [currentUser.id, canonicalRecipientId],
          messages: [newMsg],
          unreadBy:
            canonicalRecipientId !== currentUser.id ? [canonicalRecipientId] : [],
          lastReadBy: {
            [currentUser.id]: now,
          },
          updatedAt: now,
        };

    threadReadWatermarkRef.current = {
      ...threadReadWatermarkRef.current,
      [updatedThread.id]: now,
    };
    saveThreadReadWatermarks(threadReadWatermarkRef.current);

    setState((prev) => {
      const threadsList = existingThread
        ? prev.threads
            .map((t) => (t.id === existingThread.id ? updatedThread : t))
            .sort((a, b) => b.updatedAt - a.updatedAt)
        : [updatedThread, ...prev.threads];

      return {
        ...prev,
        threads: threadsList,
      };
    });

    const setMessageDeliveryStatus = (
      targetThreadId: string,
      targetMsgId: string,
      status: 'sending' | 'sent' | 'error'
    ) => {
      setState((prev) => ({
        ...prev,
        threads: prev.threads.map((t) =>
          t.id === targetThreadId
            ? {
                ...t,
                messages: t.messages.map((m) =>
                  m.id === targetMsgId ? { ...m, deliveryStatus: status } : m
                ),
              }
            : t
        ),
      }));
    };

    if (!currentUser.isDemoSeed && !options?.isCallLog) {
      void (async () => {
        const cleanThread: DirectThread = {
          ...updatedThread,
          messages: updatedThread.messages.map((m) => stripTransientMessageFields(m)),
        };
        const cloudPromise =
          auth.currentUser && auth.currentUser.emailVerified
            ? upsertThreadInCloud(
                cleanThread,
                [auth.currentUser.uid, resolvedRecipient?.uid || ''].filter(Boolean),
                auth.currentUser
              )
                .then(() => true)
                .catch(() => false)
            : Promise.resolve(false);
        const [cloudOk, remoteRes] = await Promise.all([
          cloudPromise,
          persistMessageRemote(updatedThread, currentUser.id, canonicalRecipientId, newMsg),
        ]);
        if (remoteRes.ok || (cloudOk && !remoteRes.error)) {
          setMessageDeliveryStatus(updatedThread.id, msgId, 'sent');
        } else {
          setMessageDeliveryStatus(updatedThread.id, msgId, 'error');
          showToast(remoteRes.error || 'Falha ao enviar mensagem. Toque para reenviar.');
        }
      })();
    } else if (auth.currentUser && auth.currentUser.emailVerified) {
      const cleanThread: DirectThread = {
        ...updatedThread,
        messages: updatedThread.messages.map((m) => stripTransientMessageFields(m)),
      };
      const participantUids = [auth.currentUser.uid, resolvedRecipient?.uid || ''].filter(Boolean);
      void upsertThreadInCloud(cleanThread, participantUids, auth.currentUser).catch(() => {});
    }

    if (!options?.isCallLog && canonicalRecipientId !== currentUser.id) {
      void triggerServerWebPush({
        recipientId: canonicalRecipientId,
        recipientUid: resolvedRecipient?.uid,
        recipientUsername: resolvedRecipient?.username,
        actorId: currentUser.id,
        actorUid: currentUser.uid,
        actorUsername: currentUser.username,
        actorDisplayName: currentUser.displayName,
        type: 'message',
        text: trimmed || fallbackLabel,
        eventId: msgId,
        userSessionToken: userSessionTokenRef.current || adminMemoryToken,
      });
    }
  };

  const retrySendMessage = (threadId: string, messageId: string) => {
    const thread = state.threads.find((t) => t.id === threadId);
    const targetMsg = thread?.messages.find((m) => m.id === messageId);
    if (!thread || !targetMsg || targetMsg.senderId !== currentUser.id) return;

    const peerId =
      thread.participantIds.find((id) => id !== currentUser.id) || currentUser.id;
    const resolvedPeer = getUserById(peerId);
    const canonicalRecipientId = resolvedPeer?.id || peerId;

    setState((prev) => ({
      ...prev,
      threads: prev.threads.map((t) =>
        t.id === threadId
          ? {
              ...t,
              messages: t.messages.map((m) =>
                m.id === messageId ? { ...m, deliveryStatus: 'sending' } : m
              ),
            }
          : t
      ),
    }));

    void (async () => {
      const cleanThread: DirectThread = {
        ...thread,
        messages: thread.messages.map((m) => stripTransientMessageFields(m)),
      };
      const cloudPromise =
        auth.currentUser && auth.currentUser.emailVerified
          ? upsertThreadInCloud(
              cleanThread,
              [auth.currentUser.uid, resolvedPeer?.uid || ''].filter(Boolean),
              auth.currentUser
            )
              .then(() => true)
              .catch(() => false)
          : Promise.resolve(false);
      const [cloudOk, remoteRes] = await Promise.all([
        cloudPromise,
        persistMessageRemote(thread, currentUser.id, canonicalRecipientId, targetMsg),
      ]);
      const finalStatus = remoteRes.ok || (cloudOk && !remoteRes.error) ? 'sent' : 'error';
      setState((prev) => ({
        ...prev,
        threads: prev.threads.map((t) =>
          t.id === threadId
            ? {
                ...t,
                messages: t.messages.map((m) =>
                  m.id === messageId ? { ...m, deliveryStatus: finalStatus } : m
                ),
              }
            : t
        ),
      }));
      if (finalStatus === 'error') {
        showToast(remoteRes.error || 'Falha ao reenviar mensagem.');
      }
    })();
  };

  const markThreadRead = (threadId: string) => {
    const targetThread = state.threads.find((t) => t.id === threadId);
    const myIds = Array.from(new Set([currentUser.id, currentUser.uid || ''].filter(Boolean)));
    const myIdSet = new Set(myIds);
    const now = Date.now();

    threadReadWatermarkRef.current = {
      ...threadReadWatermarkRef.current,
      [threadId]: now,
    };
    saveThreadReadWatermarks(threadReadWatermarkRef.current);

    const hasUnread =
      targetThread &&
      (targetThread.unreadBy.some((id) => myIdSet.has(id)) ||
        targetThread.messages.some(
          (m) =>
            !myIdSet.has(m.senderId) &&
            !(m.readBy || []).some((rId) => myIdSet.has(rId))
        ));

    const partnerIds = targetThread
      ? targetThread.participantIds.filter((id) => !myIdSet.has(id))
      : [];

    const hasUnreadDmNotifs = state.notifications.some(
      (n) =>
        !n.read &&
        n.type === 'mention' &&
        !n.postId &&
        myIdSet.has(n.recipientId) &&
        partnerIds.includes(n.actorId)
    );

    if (!hasUnread && !hasUnreadDmNotifs) return;

    let nextUpdatedThread: DirectThread | null = null;
    setState((prev) => {
      const prevThreads = prev.threads.map((t) => {
        if (t.id !== threadId) return t;
        const nextLastRead = { ...(t.lastReadBy || {}) };
        for (const idVal of myIds) {
          nextLastRead[idVal] = Math.max(nextLastRead[idVal] || 0, now);
        }
        const nextMessages = t.messages.map((m) => {
          if (myIdSet.has(m.senderId)) return m;
          const existingRead = m.readBy || [];
          const hasAll = myIds.every((idVal) => existingRead.includes(idVal));
          if (hasAll && m.seenAt) return m;
          return {
            ...m,
            readBy: Array.from(new Set([...existingRead, ...myIds])),
            seenAt: m.seenAt || now,
          };
        });
        const nextThread: DirectThread = {
          ...t,
          unreadBy: t.unreadBy.filter((id) => !myIdSet.has(id)),
          lastReadBy: nextLastRead,
          messages: nextMessages,
        };
        nextUpdatedThread = nextThread;
        return nextThread;
      });

      const nextNotifications = prev.notifications.map((n) =>
        !n.read &&
        n.type === 'mention' &&
        !n.postId &&
        myIdSet.has(n.recipientId) &&
        partnerIds.includes(n.actorId)
          ? { ...n, read: true }
          : n
      );

      return {
        ...prev,
        threads: prevThreads,
        notifications: nextNotifications,
      };
    });

    if (!currentUser.isDemoSeed) {
      void (async () => {
        let serverSynced = false;
        try {
          const res = await fetch(`/api/social/threads/${encodeURIComponent(threadId)}/read`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ readerIds: myIds, readAt: now }),
          });
          if (res.ok && res.headers.get('content-type')?.includes('application/json')) {
            const data = (await res.json()) as {
              supabaseHandled?: boolean;
              supabaseSynced?: boolean;
            };
            serverSynced = Boolean(data.supabaseHandled || data.supabaseSynced);
          }
        } catch {
          // Ignore on static hosting
        }
        if (!serverSynced) {
          const sbConfig = getBrowserSupabaseConfig();
          if (sbConfig.anonKey) {
            await markThreadMessagesReadInSupabaseBrowser(sbConfig, threadId, myIds).catch(
              () => false
            );
          }
        }
      })();
    }

    if (auth.currentUser && auth.currentUser.emailVerified && nextUpdatedThread) {
      const participantUsers = (nextUpdatedThread as DirectThread).participantIds
        .map((pid) => getUserById(pid))
        .filter((u): u is UserProfile => Boolean(u));
      const participantUids = [
        auth.currentUser.uid,
        ...participantUsers.map((u) => u.uid || '').filter(Boolean),
      ];
      void upsertThreadInCloud(nextUpdatedThread, participantUids, auth.currentUser).catch(() => {});
    }
  };

  const reactToMessage = (threadId: string, messageId: string, emoji: string) => {
    const targetThread = state.threads.find((t) => t.id === threadId);
    const targetMsg = targetThread?.messages.find((m) => m.id === messageId);
    if (!targetThread || !targetMsg) return;

    const prevMap = { ...(targetMsg.reactions || {}) };
    if (prevMap[currentUser.id] === emoji || (!Object.keys(prevMap).length && targetMsg.reaction === emoji)) {
      delete prevMap[currentUser.id];
    } else {
      prevMap[currentUser.id] = emoji;
    }
    const vals = Object.values(prevMap);
    const nextReaction = vals.length > 0 ? vals[vals.length - 1] : undefined;

    const updatedThread: DirectThread = {
      ...targetThread,
      messages: targetThread.messages.map((m) =>
        m.id === messageId
          ? {
              ...m,
              reaction: nextReaction,
              reactions: Object.keys(prevMap).length > 0 ? prevMap : undefined,
            }
          : m
      ),
      updatedAt: Date.now(),
    };

    setState((prev) => ({
      ...prev,
      threads: prev.threads.map((t) => (t.id === threadId ? updatedThread : t)),
    }));

    void (async () => {
      let serverSynced = false;
      try {
        const res = await fetch(
          `/api/social/threads/${encodeURIComponent(threadId)}/messages/${encodeURIComponent(messageId)}/react`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId: currentUser.id, emoji }),
          }
        );
        if (res.ok && res.headers.get('content-type')?.includes('application/json')) {
          const data = (await res.json()) as {
            supabaseHandled?: boolean;
            supabaseSynced?: boolean;
          };
          serverSynced = Boolean(data.supabaseHandled || data.supabaseSynced);
        }
      } catch {
        // Static hosting fallback
      }
      if (!serverSynced) {
        const sbConfig = getBrowserSupabaseConfig();
        if (sbConfig.anonKey) {
          await reactToDirectMessageInSupabaseBrowser(
            sbConfig,
            messageId,
            nextReaction,
            prevMap
          ).catch(() => false);
        }
      }
    })();

    if (auth.currentUser && auth.currentUser.emailVerified) {
      const participantUids = updatedThread.participantIds
        .map((pid) => getUserById(pid)?.uid || '')
        .filter(Boolean);
      void upsertThreadInCloud(
        updatedThread,
        [auth.currentUser.uid, ...participantUids],
        auth.currentUser
      ).catch(() => {});
    }
  };

  const deleteMessage = (threadId: string, messageId: string, scope: 'me' | 'everyone') => {
    if (!requireAuthForAction()) return;
    const targetThread = state.threads.find((t) => t.id === threadId);
    const targetMsg = targetThread?.messages.find((m) => m.id === messageId);
    if (!targetThread || !targetMsg) return;

    const myIds = Array.from(new Set([currentUser.id, currentUser.uid || ''].filter(Boolean)));
    const myIdSet = new Set(myIds);
    const isSender = myIdSet.has(targetMsg.senderId);
    const isAdminActor =
      isExclusiveAdminUser(auth.currentUser) ||
      (currentUser.email || '').trim().toLowerCase() === ADMIN_EMAIL.toLowerCase();

    if (scope === 'everyone' && !isSender && !isAdminActor) {
      showToast('Apenas o autor ou o Administrador pode excluir para todos.');
      return;
    }

    const now = Date.now();
    let updatedDeletedFor: string[] = [];

    const updatedMessages = targetThread.messages.map((m) => {
      if (m.id !== messageId) return m;
      if (scope === 'everyone') {
        return {
          id: m.id,
          senderId: m.senderId,
          text: '',
          readBy: m.readBy,
          seenAt: m.seenAt,
          deletedFor: m.deletedFor,
          deletedForAll: true,
          deletedAt: now,
          deletedBy: currentUser.id,
          createdAt: m.createdAt,
        };
      }
      updatedDeletedFor = Array.from(new Set([...(m.deletedFor || []), ...myIds]));
      return {
        ...m,
        deletedFor: updatedDeletedFor,
      };
    });

    const nextUnread = (targetThread.unreadBy || []).filter((uid) => {
      const readTs = targetThread.lastReadBy?.[uid] || 0;
      const matchIds = myIdSet.has(uid) ? myIdSet : new Set([uid]);
      return updatedMessages.some((m) => {
        if (m.deletedForAll) return false;
        if ((m.deletedFor || []).some((dId) => matchIds.has(dId))) return false;
        if (matchIds.has(m.senderId)) return false;
        const isReadInMsg = (m.readBy || []).some((rId) => matchIds.has(rId));
        if (isReadInMsg) return false;
        return m.createdAt > readTs;
      });
    });

    const updatedThread: DirectThread = {
      ...targetThread,
      messages: updatedMessages,
      unreadBy: nextUnread,
      updatedAt: scope === 'everyone' ? now : targetThread.updatedAt,
    };

    setState((prev) => ({
      ...prev,
      threads: prev.threads.map((t) => (t.id === threadId ? updatedThread : t)),
    }));

    showToast(
      scope === 'everyone' ? 'Mensagem excluída para todos' : 'Mensagem excluída para você'
    );

    if (!currentUser.isDemoSeed) {
      void (async () => {
        let serverSbSynced = false;
        try {
          const res = await fetch('/api/social/messages/delete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              threadId,
              messageId,
              scope,
              userId: currentUser.id,
              uid: currentUser.uid,
              userEmail: currentUser.email,
            }),
          });
          if (res.ok && res.headers.get('content-type')?.includes('application/json')) {
            const data = (await res.json()) as { supabaseSynced?: boolean };
            serverSbSynced = Boolean(data.supabaseSynced);
          }
        } catch {
          // Static hosting fallback
        }
        if (!serverSbSynced) {
          const sbConfig = getBrowserSupabaseConfig();
          if (sbConfig.anonKey) {
            await updateDirectMessageDeletionInSupabaseBrowser(sbConfig, {
              messageId,
              scope,
              deletedFor: updatedDeletedFor,
              deletedBy: currentUser.id,
              deletedAt: now,
            }).catch(() => false);
          }
        }
      })();
    }

    if (auth.currentUser && auth.currentUser.emailVerified) {
      const cleanThread: DirectThread = {
        ...updatedThread,
        messages: updatedThread.messages.map((m) => stripTransientMessageFields(m)),
      };
      const participantUids = updatedThread.participantIds
        .map((pid) => getUserById(pid)?.uid || '')
        .filter(Boolean);
      void upsertThreadInCloud(
        cleanThread,
        [auth.currentUser.uid, ...participantUids],
        auth.currentUser
      ).catch(() => {});
    }
  };

  const setTypingStatus = (recipientId: string, isTyping: boolean, threadId?: string) => {
    if (!state.isAuthenticated || !recipientId || currentUser.isDemoSeed) return;
    const resolved = getUserById(recipientId);
    const canonicalRecipientId = resolved?.id || recipientId;
    const recipientUid = resolved?.uid;
    if (isUserBlocked(canonicalRecipientId) || (recipientUid && isUserBlocked(recipientUid))) return;

    const now = Date.now();
    const activeKey = `${canonicalRecipientId}:1`;
    if (isTyping) {
      if (now - (lastTypingEmitRef.current[activeKey] || 0) < 1600) {
        return;
      }
      lastTypingEmitRef.current[activeKey] = now;
    } else {
      delete lastTypingEmitRef.current[activeKey];
    }

    channelRef.current?.postMessage({
      senderTabId: tabIdRef.current,
      type: 'typing_sync',
      fromUserId: currentUser.id,
      fromUid: currentUser.uid,
      toUserId: canonicalRecipientId,
      toUid: recipientUid,
      isTyping,
    });

    const sentViaWs = wsHandleRef.current?.send({
      type: 'chat_typing',
      fromUserId: currentUser.id,
      fromUid: currentUser.uid,
      toUserId: canonicalRecipientId,
      toUid: recipientUid,
      threadId,
      isTyping,
    });

    if (!sentViaWs && serverSyncAvailable) {
      void fetch('/api/social/typing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fromUserId: currentUser.id,
          fromUid: currentUser.uid,
          toUserId: canonicalRecipientId,
          toUid: recipientUid,
          threadId,
          isTyping,
        }),
      }).catch(() => {});
    }
  };

  // --- Real-Time Audio & Video Calls (WebRTC + WebSocket/REST/BroadcastChannel + Firestore) ---
  const sendCallSignal = (signal: CallSignalPayload) => {
    const peerUser = getUserById(signal.toUserId);
    const resolvedToUid = signal.toUid || peerUser?.uid;
    const enrichedSignal: CallSignalPayload = {
      ...signal,
      ...(resolvedToUid ? { toUid: resolvedToUid } : {}),
    };

    channelRef.current?.postMessage({
      senderTabId: tabIdRef.current,
      type: 'call_signal',
      signal: enrichedSignal,
    });
    const sentViaWs = wsHandleRef.current?.send({
      type: 'call_signal',
      signal: enrichedSignal,
    });
    const isCriticalSignal =
      enrichedSignal.type === 'call:invite' ||
      enrichedSignal.type === 'call:answer' ||
      enrichedSignal.type === 'call:reject' ||
      enrichedSignal.type === 'call:end' ||
      enrichedSignal.type === 'call:busy';
    if (isCriticalSignal || !sentViaWs) {
      void fetch('/api/social/calls/signal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ signal: enrichedSignal }),
      }).catch(() => {});
    }
    if (auth.currentUser && auth.currentUser.emailVerified) {
      const participantUids = [auth.currentUser.uid, resolvedToUid || ''].filter(Boolean);
      void sendCallSignalInCloud(enrichedSignal, participantUids, auth.currentUser).catch(() => {});
    }
  };

  const cleanupCallResources = () => {
    stopCallRingtone();
    if (adaptiveStopRef.current) {
      try {
        adaptiveStopRef.current();
      } catch {
        // Ignore adaptive stop error
      }
      adaptiveStopRef.current = null;
    }
    iceRestartInFlightRef.current = false;
    if (callRingTimeoutRef.current !== null) {
      window.clearTimeout(callRingTimeoutRef.current);
      callRingTimeoutRef.current = null;
    }
    if (pcRef.current) {
      try {
        pcRef.current.onicecandidate = null;
        pcRef.current.ontrack = null;
        pcRef.current.onconnectionstatechange = null;
        pcRef.current.oniceconnectionstatechange = null;
        pcRef.current.close();
      } catch {
        // Ignore close error
      }
      pcRef.current = null;
    }
    if (localCallStreamRef.current) {
      localCallStreamRef.current.getTracks().forEach((t) => t.stop());
      localCallStreamRef.current = null;
    }
    pendingIncomingOfferRef.current = null;
    pendingIceCandidatesRef.current.clear();
    activeCallRef.current = null;
    setLocalCallStream(null);
    setRemoteCallStream(null);
    setCallNetworkStats(null);
    setIsCallMicMuted(false);
    setIsCallCameraOff(false);
    setActiveCall(null);
  };

  const isHardwareMissingError = (err: unknown): boolean => {
    const name = err instanceof Error ? err.name : '';
    return (
      name === 'NotFoundError' ||
      name === 'DevicesNotFoundError' ||
      name === 'OverconstrainedError'
    );
  };

  const isPermissionDeniedError = (err: unknown): boolean => {
    const name = err instanceof Error ? err.name : '';
    return name === 'NotAllowedError' || name === 'PermissionDeniedError';
  };

  const applyOptimizedLocalDescription = async (
    pc: RTCPeerConnection,
    rawDesc: RTCSessionDescriptionInit,
    qualityMode: CallQualityMode
  ): Promise<RTCSessionDescriptionInit> => {
    const optimized = optimizeSdpForLowLatency(rawDesc, qualityMode);
    try {
      await pc.setLocalDescription(optimized);
      return pc.localDescription
        ? { type: pc.localDescription.type, sdp: pc.localDescription.sdp }
        : optimized;
    } catch {
      await pc.setLocalDescription(rawDesc);
      return pc.localDescription
        ? { type: pc.localDescription.type, sdp: pc.localDescription.sdp }
        : rawDesc;
    }
  };

  const ensureCallAdaptiveLoop = (pc: RTCPeerConnection) => {
    if (adaptiveStopRef.current) return;
    adaptiveStopRef.current = startCallAdaptiveController({
      pc,
      getQualityMode: () => callQualityModeRef.current,
      onStats: (stats) => {
        setCallNetworkStats(stats);
      },
    });
  };

  const renegotiateActiveCall = async (
    callId: string,
    reason: 'ice-restart' | 'renegotiate'
  ): Promise<void> => {
    const pc = pcRef.current;
    const session = activeCallRef.current;
    if (!pc || !session || session.callId !== callId) return;
    if (reason === 'ice-restart' && iceRestartInFlightRef.current) return;
    if (pc.signalingState !== 'stable') return;

    if (reason === 'ice-restart') {
      iceRestartInFlightRef.current = true;
    }
    try {
      preferLowLatencyVideoCodecs(pc);
      const rawOffer = await pc.createOffer(
        reason === 'ice-restart' ? { iceRestart: true } : undefined
      );
      const finalOffer = await applyOptimizedLocalDescription(
        pc,
        rawOffer,
        callQualityModeRef.current
      );
      const peer = getUserById(session.peerId);
      sendCallSignal({
        callId: session.callId,
        type: 'call:invite',
        fromUserId: currentUser.id,
        fromUid: currentUser.uid,
        toUserId: session.peerId,
        toUid: session.peerUid || peer?.uid,
        callType: session.callType,
        threadId: session.threadId,
        reason,
        sdp: finalOffer,
        createdAt: Date.now(),
      });
    } catch {
      // Ignore transient renegotiation failures
    } finally {
      if (reason === 'ice-restart') {
        window.setTimeout(() => {
          iceRestartInFlightRef.current = false;
        }, 4500);
      }
    }
  };

  const acquireCallMedia = async (
    callType: CallType,
    facing: 'user' | 'environment',
    qualityMode: CallQualityMode = callQualityModeRef.current
  ): Promise<{ stream: MediaStream; cameraUnavailable: boolean; micUnavailable: boolean }> => {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Navegador sem suporte a chamadas de áudio/vídeo.');
    }
    const lowLatencyConstraints = getLowLatencyMediaConstraints(callType, facing, qualityMode);
    const lowLatencyAudioOnly = getLowLatencyMediaConstraints('audio', facing, qualityMode);

    if (callType === 'video') {
      try {
        const stream = await navigator.mediaDevices.getUserMedia(lowLatencyConstraints);
        tagMediaStreamLowLatencyHints(stream);
        return { stream, cameraUnavailable: false, micUnavailable: false };
      } catch (err) {
        if (isPermissionDeniedError(err)) throw err;
        try {
          const fallbackStream = await navigator.mediaDevices.getUserMedia({
            audio: lowLatencyAudioOnly.audio,
            video: { facingMode: facing },
          });
          tagMediaStreamLowLatencyHints(fallbackStream);
          return { stream: fallbackStream, cameraUnavailable: false, micUnavailable: false };
        } catch (fallbackErr) {
          if (isPermissionDeniedError(fallbackErr)) throw fallbackErr;
        }
        try {
          const audioOnly = await navigator.mediaDevices.getUserMedia(lowLatencyAudioOnly);
          tagMediaStreamLowLatencyHints(audioOnly);
          return { stream: audioOnly, cameraUnavailable: true, micUnavailable: false };
        } catch (audioErr) {
          if (isPermissionDeniedError(audioErr)) throw audioErr;
          if (isHardwareMissingError(audioErr)) {
            return {
              stream: new MediaStream(),
              cameraUnavailable: true,
              micUnavailable: true,
            };
          }
          throw audioErr;
        }
      }
    }
    try {
      const audioStream = await navigator.mediaDevices.getUserMedia(lowLatencyAudioOnly);
      tagMediaStreamLowLatencyHints(audioStream);
      return { stream: audioStream, cameraUnavailable: false, micUnavailable: false };
    } catch (err) {
      if (isHardwareMissingError(err)) {
        return {
          stream: new MediaStream(),
          cameraUnavailable: true,
          micUnavailable: true,
        };
      }
      throw err;
    }
  };

  const logCallInChat = (
    peerId: string,
    callType: CallType,
    callStatus: 'completed' | 'missed' | 'rejected',
    durationSec?: number
  ) => {
    const label =
      callStatus === 'completed'
        ? `${callType === 'video' ? 'Chamada de vídeo' : 'Chamada de áudio'} encerrada`
        : callStatus === 'rejected'
        ? `${callType === 'video' ? 'Chamada de vídeo' : 'Chamada de áudio'} recusada`
        : `${callType === 'video' ? 'Chamada de vídeo' : 'Chamada de áudio'} perdida`;
    sendMessage(peerId, label, {
      isCallLog: true,
      callType,
      callStatus,
      callDurationSec: durationSec,
    });
  };

  const endActiveCall = (reasonStatus?: 'completed' | 'missed' | 'rejected') => {
    const session = activeCallRef.current;
    if (!session) {
      cleanupCallResources();
      return;
    }
    const peer = getUserById(session.peerId);
    const durationSec =
      session.startedAt && session.status === 'connected'
        ? Math.max(1, Math.round((Date.now() - session.startedAt) / 1000))
        : undefined;

    if (session.direction === 'incoming' && session.status === 'ringing') {
      sendCallSignal({
        callId: session.callId,
        type: 'call:reject',
        fromUserId: currentUser.id,
        fromUid: currentUser.uid,
        toUserId: session.peerId,
        toUid: session.peerUid || peer?.uid,
        reason: 'rejected',
        createdAt: Date.now(),
      });
    } else {
      sendCallSignal({
        callId: session.callId,
        type: 'call:end',
        fromUserId: currentUser.id,
        fromUid: currentUser.uid,
        toUserId: session.peerId,
        toUid: session.peerUid || peer?.uid,
        reason: reasonStatus || 'completed',
        createdAt: Date.now(),
      });

      const resolvedStatus: 'completed' | 'missed' | 'rejected' =
        reasonStatus || (session.status === 'connected' ? 'completed' : 'missed');
      if (session.direction === 'outgoing' || session.status === 'connected') {
        logCallInChat(session.peerId, session.callType, resolvedStatus, durationSec);
      }
    }

    cleanupCallResources();
  };

  const startCall = async (peerId: string, callType: CallType) => {
    if (!requireAuthForAction()) return;
    if (activeCallRef.current) {
      showToast('Você já está em uma chamada ativa.');
      return;
    }
    const target = getUserById(peerId);
    const canonicalPeerId = target?.id || peerId;
    if (!canonicalPeerId || canonicalPeerId === currentUser.id) return;
    if (isUserBlocked(canonicalPeerId)) {
      showToast('Desbloqueie este usuário antes de iniciar uma chamada.');
      return;
    }

    try {
      await preloadCallIceServers().catch(() => {});
      const qualityMode = callQualityModeRef.current;
      const { stream, cameraUnavailable, micUnavailable } = await acquireCallMedia(
        callType,
        callFacingMode,
        qualityMode
      );
      if (micUnavailable) {
        showToast('Microfone não encontrado — chamada iniciada em modo escuta');
        setIsCallMicMuted(true);
        setIsCallCameraOff(true);
      } else {
        setIsCallMicMuted(false);
        if (cameraUnavailable) {
          showToast('Câmera indisponível — chamada iniciada apenas com áudio');
          setIsCallCameraOff(true);
        } else {
          setIsCallCameraOff(callType === 'audio');
        }
      }
      localCallStreamRef.current = stream;
      setLocalCallStream(stream);

      const callId = `call_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const threadId = canonicalThreadIdForPair(currentUser.id, canonicalPeerId);

      const pc = createCallPeerConnection({
        qualityMode,
        onIceCandidate: (candidate) => {
          sendCallSignal({
            callId,
            type: 'call:ice',
            fromUserId: currentUser.id,
            fromUid: currentUser.uid,
            toUserId: canonicalPeerId,
            toUid: target?.uid,
            candidate,
            createdAt: Date.now(),
          });
        },
        onRemoteTrack: (remoteStream) => {
          setRemoteCallStream(remoteStream);
        },
        onIceDisconnectedTimeout: () => {
          void renegotiateActiveCall(callId, 'ice-restart');
        },
        onConnectionStateChange: (connState) => {
          if (connState === 'connected') {
            iceRestartInFlightRef.current = false;
            stopCallRingtone();
            if (callRingTimeoutRef.current !== null) {
              window.clearTimeout(callRingTimeoutRef.current);
              callRingTimeoutRef.current = null;
            }
            if (pcRef.current) {
              ensureCallAdaptiveLoop(pcRef.current);
            }
            setActiveCall((prev) =>
              prev && prev.callId === callId
                ? { ...prev, status: 'connected', startedAt: prev.startedAt || Date.now() }
                : prev
            );
          } else if (connState === 'failed') {
            showToast('Falha de conexão na chamada');
            endActiveCall('missed');
          }
        },
      });
      pcRef.current = pc;
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      if (stream.getAudioTracks().length === 0) {
        pc.addTransceiver('audio', { direction: 'recvonly' });
      }
      if (callType === 'video' && stream.getVideoTracks().length === 0) {
        pc.addTransceiver('video', { direction: 'recvonly' });
      }

      preferLowLatencyVideoCodecs(pc);
      void applyLowLatencyCallTuning(pc, qualityMode);

      const rawOffer = await pc.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: callType === 'video',
      });
      const optimizedOffer = await applyOptimizedLocalDescription(pc, rawOffer, qualityMode);

      const outgoingSession: ActiveCallSession = {
        callId,
        threadId,
        peerId: canonicalPeerId,
        peerUid: target?.uid,
        direction: 'outgoing',
        callType,
        status: 'ringing',
        minimized: false,
      };
      activeCallRef.current = outgoingSession;
      setActiveCall(outgoingSession);

      startCallRingtone('outgoing');
      sendCallSignal({
        callId,
        type: 'call:invite',
        fromUserId: currentUser.id,
        fromUid: currentUser.uid,
        fromUsername: currentUser.username,
        fromDisplayName: currentUser.displayName,
        fromAvatarUrl:
          currentUser.avatarUrl && currentUser.avatarUrl.length <= 4096
            ? currentUser.avatarUrl
            : undefined,
        toUserId: canonicalPeerId,
        toUid: target?.uid,
        callType,
        threadId,
        sdp: optimizedOffer,
        createdAt: Date.now(),
      });

      callRingTimeoutRef.current = window.setTimeout(() => {
        if (activeCallRef.current?.callId === callId && activeCallRef.current.status === 'ringing') {
          showToast('Chamada não atendida');
          endActiveCall('missed');
        }
      }, 45_000);
    } catch (err) {
      cleanupCallResources();
      showToast(
        isPermissionDeniedError(err)
          ? 'Permita acesso ao microfone/câmera para iniciar chamadas.'
          : 'Não foi possível acessar o dispositivo de áudio para iniciar a chamada.'
      );
    }
  };

  const acceptIncomingCall = async () => {
    const session = activeCallRef.current;
    const offerSignal = pendingIncomingOfferRef.current;
    if (!session || session.direction !== 'incoming' || !offerSignal?.sdp) return;

    stopCallRingtone();
    if (callRingTimeoutRef.current !== null) {
      window.clearTimeout(callRingTimeoutRef.current);
      callRingTimeoutRef.current = null;
    }

    try {
      const qualityMode = callQualityModeRef.current;
      // Start camera/mic hardware warmup concurrently with ICE config + remote SDP setup
      const mediaPromise = acquireCallMedia(session.callType, callFacingMode, qualityMode);
      await preloadCallIceServers().catch(() => {});

      const peer = getUserById(session.peerId);
      const pc = createCallPeerConnection({
        qualityMode,
        onIceCandidate: (candidate) => {
          sendCallSignal({
            callId: session.callId,
            type: 'call:ice',
            fromUserId: currentUser.id,
            fromUid: currentUser.uid,
            toUserId: session.peerId,
            toUid: session.peerUid || peer?.uid,
            candidate,
            createdAt: Date.now(),
          });
        },
        onRemoteTrack: (remoteStream) => {
          setRemoteCallStream(remoteStream);
        },
        onIceDisconnectedTimeout: () => {
          void renegotiateActiveCall(session.callId, 'ice-restart');
        },
        onConnectionStateChange: (connState) => {
          if (connState === 'connected') {
            iceRestartInFlightRef.current = false;
            if (pcRef.current) {
              ensureCallAdaptiveLoop(pcRef.current);
            }
            setActiveCall((prev) =>
              prev && prev.callId === session.callId
                ? { ...prev, status: 'connected', startedAt: prev.startedAt || Date.now() }
                : prev
            );
          } else if (connState === 'failed') {
            showToast('Conexão de chamada interrompida');
            endActiveCall('completed');
          }
        },
      });
      pcRef.current = pc;

      await pc.setRemoteDescription(new RTCSessionDescription(offerSignal.sdp));
      const queuedIce = pendingIceCandidatesRef.current.get(session.callId) || [];
      for (const ice of queuedIce) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(ice));
        } catch {
          // Ignore stale ICE
        }
      }
      pendingIceCandidatesRef.current.delete(session.callId);

      const { stream, cameraUnavailable, micUnavailable } = await mediaPromise;
      if (pc.signalingState === 'closed' || activeCallRef.current?.callId !== session.callId) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      if (micUnavailable) {
        showToast('Microfone não encontrado — atendendo em modo escuta');
        setIsCallMicMuted(true);
        setIsCallCameraOff(true);
      } else {
        setIsCallMicMuted(false);
        if (cameraUnavailable && session.callType === 'video') {
          showToast('Câmera indisponível — atendendo com áudio');
          setIsCallCameraOff(true);
        } else {
          setIsCallCameraOff(session.callType === 'audio');
        }
      }
      localCallStreamRef.current = stream;
      setLocalCallStream(stream);

      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      preferLowLatencyVideoCodecs(pc);
      void applyLowLatencyCallTuning(pc, qualityMode);

      const rawAnswer = await pc.createAnswer();
      const optimizedAnswer = await applyOptimizedLocalDescription(pc, rawAnswer, qualityMode);

      setActiveCall((prev) =>
        prev && prev.callId === session.callId
          ? { ...prev, status: 'connecting', startedAt: Date.now() }
          : prev
      );

      sendCallSignal({
        callId: session.callId,
        type: 'call:answer',
        fromUserId: currentUser.id,
        fromUid: currentUser.uid,
        toUserId: session.peerId,
        toUid: session.peerUid || peer?.uid,
        callType: session.callType,
        sdp: optimizedAnswer,
        createdAt: Date.now(),
      });
    } catch (err) {
      rejectIncomingCall();
      showToast(
        isPermissionDeniedError(err)
          ? 'Permita acesso ao microfone/câmera para atender.'
          : 'Não foi possível acessar microfone/câmera para atender.'
      );
    }
  };

  const rejectIncomingCall = () => {
    endActiveCall('rejected');
  };

  const toggleCallMic = () => {
    const stream = localCallStreamRef.current;
    const nextMuted = !isCallMicMuted;
    if (stream) {
      stream.getAudioTracks().forEach((t) => {
        t.enabled = !nextMuted;
      });
    }
    setIsCallMicMuted(nextMuted);
    const session = activeCallRef.current;
    if (session) {
      sendCallSignal({
        callId: session.callId,
        type: 'call:media-state',
        fromUserId: currentUser.id,
        fromUid: currentUser.uid,
        toUserId: session.peerId,
        toUid: session.peerUid,
        micMuted: nextMuted,
        camOff: isCallCameraOff,
        createdAt: Date.now(),
      });
    }
  };

  const toggleCallCamera = async () => {
    const stream = localCallStreamRef.current;
    const session = activeCallRef.current;
    if (!stream || !session) return;
    const nextOff = !isCallCameraOff;
    const videoTracks = stream.getVideoTracks();
    if (videoTracks.length > 0) {
      videoTracks.forEach((t) => {
        t.enabled = !nextOff;
      });
      setIsCallCameraOff(nextOff);
    } else if (!nextOff) {
      try {
        const preferred = getLowLatencyMediaConstraints(
          'video',
          callFacingMode,
          callQualityModeRef.current
        );
        let camStream: MediaStream;
        try {
          camStream = await navigator.mediaDevices.getUserMedia({ video: preferred.video });
        } catch {
          camStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: callFacingMode },
          });
        }
        tagMediaStreamLowLatencyHints(camStream);
        const newTrack = camStream.getVideoTracks()[0];
        if (newTrack) {
          stream.addTrack(newTrack);
          const pc = pcRef.current;
          const sender = pc?.getSenders().find((s) => s.track?.kind === 'video');
          if (sender) {
            await sender.replaceTrack(newTrack);
          } else if (pc) {
            pc.addTrack(newTrack, stream);
            preferLowLatencyVideoCodecs(pc);
            void renegotiateActiveCall(session.callId, 'renegotiate');
          }
          if (pc) {
            void applyLowLatencyCallTuning(pc, callQualityModeRef.current);
          }
          setLocalCallStream(new MediaStream(stream.getTracks()));
          setIsCallCameraOff(false);
        }
      } catch {
        showToast('Câmera indisponível neste dispositivo');
        return;
      }
    }
    sendCallSignal({
      callId: session.callId,
      type: 'call:media-state',
      fromUserId: currentUser.id,
      fromUid: currentUser.uid,
      toUserId: session.peerId,
      toUid: session.peerUid,
      micMuted: isCallMicMuted,
      camOff: nextOff,
      createdAt: Date.now(),
    });
  };

  const switchCallCamera = async () => {
    const stream = localCallStreamRef.current;
    const session = activeCallRef.current;
    if (!stream || !session) return;
    const nextFacing = callFacingMode === 'user' ? 'environment' : 'user';
    try {
      const preferred = getLowLatencyMediaConstraints(
        'video',
        nextFacing,
        callQualityModeRef.current
      );
      let nextCam: MediaStream;
      try {
        nextCam = await navigator.mediaDevices.getUserMedia({ video: preferred.video });
      } catch {
        nextCam = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: nextFacing },
        });
      }
      tagMediaStreamLowLatencyHints(nextCam);
      const newTrack = nextCam.getVideoTracks()[0];
      if (!newTrack) return;
      const oldTrack = stream.getVideoTracks()[0];
      const sender = pcRef.current?.getSenders().find((s) => s.track?.kind === 'video');
      if (sender) {
        await sender.replaceTrack(newTrack);
      }
      if (oldTrack) {
        stream.removeTrack(oldTrack);
        oldTrack.stop();
      }
      stream.addTrack(newTrack);
      if (pcRef.current) {
        void applyLowLatencyCallTuning(pcRef.current, callQualityModeRef.current);
      }
      setLocalCallStream(new MediaStream(stream.getTracks()));
      setCallFacingMode(nextFacing);
      setIsCallCameraOff(false);
    } catch {
      showToast('Não foi possível alternar a câmera neste dispositivo');
    }
  };

  const setCallQualityMode = async (mode: CallQualityMode) => {
    callQualityModeRef.current = mode;
    setCallQualityModeState(mode);
    const stream = localCallStreamRef.current;
    if (stream) {
      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack && videoTrack.readyState === 'live') {
        const videoConstraints = getLowLatencyMediaConstraints('video', callFacingMode, mode)
          .video as MediaTrackConstraints | undefined;
        if (videoConstraints) {
          await videoTrack.applyConstraints(videoConstraints).catch(() => {});
        }
      }
    }
    if (pcRef.current) {
      await applyLowLatencyCallTuning(pcRef.current, mode);
    }
  };

  const toggleMinimizeCall = () => {
    setActiveCall((prev) => (prev ? { ...prev, minimized: !prev.minimized } : null));
  };

  // Keep incoming WebRTC signal handler always pointing to latest closures
  handleCallSignalRef.current = (sig: CallSignalPayload) => {
    if (!sig?.callId || !sig?.type) return;
    const iceDedupePart = sig.candidate
      ? `${sig.candidate.candidate || ''}:${sig.candidate.sdpMid ?? ''}:${sig.candidate.sdpMLineIndex ?? ''}`
      : '';
    const dedupeKey = `${sig.callId}:${sig.type}:${sig.reason || ''}:${sig.candidate ? iceDedupePart : sig.createdAt}`;
    if (seenCallSignalsRef.current.has(dedupeKey)) return;
    seenCallSignalsRef.current.add(dedupeKey);
    if (seenCallSignalsRef.current.size > 200) {
      const first = seenCallSignalsRef.current.values().next().value;
      if (first) seenCallSignalsRef.current.delete(first);
    }

    const myIds = new Set([currentUser.id, currentUser.uid || ''].filter(Boolean));
    if (myIds.has(sig.fromUserId) || (sig.fromUid && myIds.has(sig.fromUid))) return;
    const resolvedToIds = (sig as CallSignalPayload & { resolvedToIds?: string[] }).resolvedToIds;
    const matchesRecipient =
      myIds.has(sig.toUserId) ||
      Boolean(sig.toUid && myIds.has(sig.toUid)) ||
      Boolean(Array.isArray(resolvedToIds) && resolvedToIds.some((id) => myIds.has(id)));
    if (!matchesRecipient) return;

    // Ignore calls from blocked users
    if (isUserBlocked(sig.fromUserId) || (sig.fromUid && isUserBlocked(sig.fromUid))) {
      if (sig.type === 'call:invite') {
        sendCallSignal({
          callId: sig.callId,
          type: 'call:busy',
          fromUserId: currentUser.id,
          fromUid: currentUser.uid,
          toUserId: sig.fromUserId,
          toUid: sig.fromUid,
          reason: 'blocked',
          createdAt: Date.now(),
        });
      }
      return;
    }

    if (sig.type === 'call:invite') {
      // Handle seamless in-call ICE restart / renegotiation without breaking Firestore rules
      if (
        activeCallRef.current?.callId === sig.callId &&
        (sig.reason === 'ice-restart' || sig.reason === 'renegotiate') &&
        sig.sdp &&
        pcRef.current
      ) {
        const pc = pcRef.current;
        void (async () => {
          try {
            if (pc.signalingState !== 'stable') {
              await pc.setLocalDescription({ type: 'rollback' }).catch(() => {});
            }
            await pc.setRemoteDescription(new RTCSessionDescription(sig.sdp!));
            const queuedIce = pendingIceCandidatesRef.current.get(sig.callId) || [];
            for (const ice of queuedIce) {
              try {
                await pc.addIceCandidate(new RTCIceCandidate(ice));
              } catch {
                // Ignore stale ICE
              }
            }
            pendingIceCandidatesRef.current.delete(sig.callId);
            preferLowLatencyVideoCodecs(pc);
            const rawAnswer = await pc.createAnswer();
            const optimizedAnswer = await applyOptimizedLocalDescription(
              pc,
              rawAnswer,
              callQualityModeRef.current
            );
            void applyLowLatencyCallTuning(pc, callQualityModeRef.current);
            const peer = getUserById(sig.fromUserId);
            sendCallSignal({
              callId: sig.callId,
              type: 'call:answer',
              fromUserId: currentUser.id,
              fromUid: currentUser.uid,
              toUserId: sig.fromUserId,
              toUid: sig.fromUid || peer?.uid,
              callType: activeCallRef.current?.callType || sig.callType,
              reason: sig.reason,
              sdp: optimizedAnswer,
              createdAt: Date.now(),
            });
          } catch {
            // Keep existing media path if renegotiation fails
          }
        })();
        return;
      }

      if (activeCallRef.current && activeCallRef.current.callId === sig.callId) {
        return;
      }

      if (activeCallRef.current && activeCallRef.current.callId !== sig.callId) {
        sendCallSignal({
          callId: sig.callId,
          type: 'call:busy',
          fromUserId: currentUser.id,
          fromUid: currentUser.uid,
          toUserId: sig.fromUserId,
          toUid: sig.fromUid,
          reason: 'busy',
          createdAt: Date.now(),
        });
        return;
      }

      // Ensure caller profile exists locally so UI renders their name/avatar
      if (!getUserById(sig.fromUserId) && sig.fromUsername) {
        mergeExternalUsers([
          {
            id: sig.fromUserId,
            uid: sig.fromUid,
            username: sig.fromUsername,
            displayName: sig.fromDisplayName || sig.fromUsername,
            avatarUrl: sig.fromAvatarUrl || '/og-preview.jpg',
            bio: '',
            followers: [],
            following: [],
            isOnline: true,
            isDemoSeed: false,
          },
        ]);
      }

      pendingIncomingOfferRef.current = sig;
      const threadId = sig.threadId || canonicalThreadIdForPair(currentUser.id, sig.fromUserId);
      const incomingSession: ActiveCallSession = {
        callId: sig.callId,
        threadId,
        peerId: sig.fromUserId,
        peerUid: sig.fromUid,
        direction: 'incoming',
        callType: sig.callType || 'audio',
        status: 'ringing',
        minimized: false,
      };
      activeCallRef.current = incomingSession;
      setActiveCall(incomingSession);

      const mutedList = chatPrefsRef.current.mutedByUser[currentUser.id] || [];
      if (!mutedList.includes(threadId)) {
        startCallRingtone('incoming');
      }

      if (callRingTimeoutRef.current !== null) {
        window.clearTimeout(callRingTimeoutRef.current);
      }
      callRingTimeoutRef.current = window.setTimeout(() => {
        if (activeCallRef.current?.callId === sig.callId && activeCallRef.current.status === 'ringing') {
          cleanupCallResources();
        }
      }, 45_000);
      return;
    }

    // Buffer early ICE candidates per callId even before activeCall state finishes mounting
    if (sig.type === 'call:ice' && sig.candidate) {
      const currentSession = activeCallRef.current;
      if (
        currentSession &&
        currentSession.callId === sig.callId &&
        pcRef.current &&
        pcRef.current.remoteDescription
      ) {
        void pcRef.current.addIceCandidate(new RTCIceCandidate(sig.candidate)).catch(() => {});
      } else {
        const list = pendingIceCandidatesRef.current.get(sig.callId) || [];
        list.push(sig.candidate);
        pendingIceCandidatesRef.current.set(sig.callId, list);
      }
      return;
    }

    const currentSession = activeCallRef.current;
    if (!currentSession || currentSession.callId !== sig.callId) return;

    if (sig.type === 'call:answer' && sig.sdp && pcRef.current) {
      const isInCallRenegotiation =
        sig.reason === 'ice-restart' || sig.reason === 'renegotiate';
      if (!isInCallRenegotiation) {
        stopCallRingtone();
        if (callRingTimeoutRef.current !== null) {
          window.clearTimeout(callRingTimeoutRef.current);
          callRingTimeoutRef.current = null;
        }
      }
      void (async () => {
        try {
          await pcRef.current?.setRemoteDescription(new RTCSessionDescription(sig.sdp!));
          const queuedIce = pendingIceCandidatesRef.current.get(sig.callId) || [];
          for (const ice of queuedIce) {
            try {
              await pcRef.current?.addIceCandidate(new RTCIceCandidate(ice));
            } catch {
              // Ignore stale ICE
            }
          }
          pendingIceCandidatesRef.current.delete(sig.callId);
          if (pcRef.current) {
            void applyLowLatencyCallTuning(pcRef.current, callQualityModeRef.current);
          }
          if (!isInCallRenegotiation) {
            setActiveCall((prev) =>
              prev && prev.callId === sig.callId
                ? { ...prev, status: 'connecting', startedAt: prev.startedAt || Date.now() }
                : prev
            );
          }
        } catch {
          if (!isInCallRenegotiation) {
            endActiveCall('missed');
          }
        }
      })();
      return;
    }

    if (sig.type === 'call:media-state') {
      setActiveCall((prev) =>
        prev && prev.callId === sig.callId
          ? {
              ...prev,
              remoteMicMuted: sig.micMuted,
              remoteCamOff: sig.camOff,
            }
          : prev
      );
      return;
    }

    if (sig.type === 'call:reject') {
      showToast('Chamada recusada');
      if (currentSession.direction === 'outgoing') {
        logCallInChat(currentSession.peerId, currentSession.callType, 'rejected');
      }
      cleanupCallResources();
      return;
    }

    if (sig.type === 'call:busy') {
      showToast(
        sig.reason === 'blocked'
          ? 'Não foi possível completar a chamada.'
          : 'Usuário ocupado em outra chamada.'
      );
      if (currentSession.direction === 'outgoing') {
        logCallInChat(currentSession.peerId, currentSession.callType, 'missed');
      }
      cleanupCallResources();
      return;
    }

    if (sig.type === 'call:end') {
      showToast('Chamada encerrada');
      cleanupCallResources();
    }
  };

  useEffect(() => {
    if (!state.isAuthenticated && activeCallRef.current) {
      cleanupCallResources();
    }
  }, [state.isAuthenticated, state.currentUserId]);

  useEffect(() => {
    return () => {
      cleanupCallResources();
    };
  }, []);

  const markNotificationsRead = () => {
    const myIdSet = new Set([currentUser.id, currentUser.uid || ''].filter(Boolean));
    const unreadIds = state.notifications
      .filter((n) => myIdSet.has(n.recipientId) && !n.read)
      .map((n) => n.id);
    if (unreadIds.length === 0) return;

    for (const id of unreadIds) {
      readNotifIdsRef.current.add(id);
      unreadOverrideNotifIdsRef.current.delete(id);
    }
    saveReadNotifIds(readNotifIdsRef.current);
    saveUnreadOverrideNotifIds(unreadOverrideNotifIdsRef.current);

    setState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) =>
        myIdSet.has(n.recipientId) ? { ...n, read: true } : n
      ),
    }));

    if (auth.currentUser && auth.currentUser.emailVerified) {
      void markNotificationsReadInCloud(unreadIds, auth.currentUser).catch(() => {});
    }
    void fetch('/api/social/notifications/read', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: unreadIds, read: true }),
    }).catch(() => {});
  };

  const toggleNotificationRead = (notifId: string, forceRead?: boolean) => {
    const target = state.notifications.find((n) => n.id === notifId);
    if (!target) return;
    const nextRead = typeof forceRead === 'boolean' ? forceRead : !target.read;

    if (nextRead) {
      readNotifIdsRef.current.add(notifId);
      unreadOverrideNotifIdsRef.current.delete(notifId);
    } else {
      readNotifIdsRef.current.delete(notifId);
      unreadOverrideNotifIdsRef.current.add(notifId);
    }
    saveReadNotifIds(readNotifIdsRef.current);
    saveUnreadOverrideNotifIds(unreadOverrideNotifIdsRef.current);

    setState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) =>
        n.id === notifId ? { ...n, read: nextRead } : n
      ),
    }));

    if (auth.currentUser && auth.currentUser.emailVerified) {
      void toggleNotificationReadInCloud(notifId, nextRead, auth.currentUser).catch(() => {});
    }
    void fetch('/api/social/notifications/read', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: [notifId], read: nextRead }),
    }).catch(() => {});
  };

  const clearNotifications = () => {
    const myIds = Array.from(new Set([currentUser.id, currentUser.uid || ''].filter(Boolean)));
    const myIdSet = new Set(myIds);
    const toRemove = state.notifications.filter((n) => myIdSet.has(n.recipientId));
    const removedIds = toRemove.map((n) => n.id);
    const now = Date.now();

    for (const id of removedIds) {
      clearedNotifIdsRef.current.add(id);
      readNotifIdsRef.current.delete(id);
      unreadOverrideNotifIdsRef.current.delete(id);
    }
    for (const uidVal of myIds) {
      clearedNotifBeforeRef.current[uidVal] = now;
    }
    saveClearedNotifIds(clearedNotifIdsRef.current);
    saveClearedNotifBefore(clearedNotifBeforeRef.current);
    saveReadNotifIds(readNotifIdsRef.current);
    saveUnreadOverrideNotifIds(unreadOverrideNotifIdsRef.current);

    setState((prev) => ({
      ...prev,
      notifications: prev.notifications.filter((n) => !myIdSet.has(n.recipientId)),
    }));

    if (auth.currentUser && auth.currentUser.emailVerified) {
      void clearNotificationsInCloud(removedIds, auth.currentUser).catch(() => {});
    }
    void fetch('/api/social/notifications/clear', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: removedIds, recipientIds: myIds }),
    }).catch(() => {});

    showToast('Notificações limpas');
  };

  const toggleNotificationSound = () => {
    unlockNotificationAudio();
    setNotificationSoundEnabledState((prev) => {
      const next = !prev;
      persistNotificationSoundEnabled(next);
      notificationSoundEnabledRef.current = next;
      if (next) {
        playNotificationSound('mention');
      }
      showToast(
        next ? 'Sons de notificação ativados' : 'Sons de notificação silenciados'
      );
      return next;
    });
  };

  const testNotificationSound = () => {
    unlockNotificationAudio();
    playNotificationSound('mention');
  };

  const addRecentSearch = (term: string) => {
    const clean = term.trim();
    if (!clean) return;
    setState((prev) => ({
      ...prev,
      recentSearches: [
        clean,
        ...prev.recentSearches.filter((t) => t.toLowerCase() !== clean.toLowerCase()),
      ].slice(0, 6),
    }));
  };

  const clearRecentSearches = () => {
    setState((prev) => ({ ...prev, recentSearches: [] }));
  };

  const resetDemoData = () => {
    localStorage.removeItem(STORAGE_KEY);
    const preservedRealUsers = readCachedProfilesSync();
    setState({
      currentUserId: 'user_daniel',
      isAuthenticated: true,
      users:
        preservedRealUsers.length > 0
          ? mergeUsersSmart(SEED_USERS, preservedRealUsers)
          : SEED_USERS,
      posts: SEED_POSTS,
      stories: SEED_STORIES,
      threads: SEED_THREADS,
      notifications: SEED_NOTIFICATIONS,
      recentSearches: ['arquitetura', 'clara.lentes', '35mm'],
      theme: state.theme,
    });
    showToast('Feed restaurado para os dados originais');
  };

  const persistAdminFlagUpdate = (
    userId: string,
    target: UserProfile | undefined,
    patch: Partial<{ verified: boolean; boosted: boolean; restricted: boolean }>,
    tokenOverride?: string | null
  ) => {
    const now = Date.now();
    const cleanHandle = target?.username
      ? target.username.trim().toLowerCase().replace(/^@/, '')
      : '';
    const keysToMark = [userId, target?.uid || '', cleanHandle ? `handle:${cleanHandle}` : ''].filter(
      Boolean
    );

    const localMap = loadLocalAdminUserFlags();
    const prevMerged =
      pendingAdminFlagsRef.current[userId] ||
      serverAdminFlagsRef.current[userId] ||
      localMap[userId] ||
      (cleanHandle
        ? pendingAdminFlagsRef.current[`handle:${cleanHandle}`] ||
          serverAdminFlagsRef.current[`handle:${cleanHandle}`] ||
          localMap[`handle:${cleanHandle}`]
        : undefined);

    const entry: AdminUserFlagOverride = {
      ...(prevMerged || {}),
      id: userId,
      ...(cleanHandle ? { username: cleanHandle } : {}),
      ...patch,
      updatedAt: now,
      expiresAt: now + 90_000,
    };

    const persistentEntry: AdminUserFlagOverride = {
      id: entry.id,
      username: entry.username,
      verified: entry.verified,
      boosted: entry.boosted,
      restricted: entry.restricted,
      updatedAt: now,
    };

    for (const k of keysToMark) {
      pendingAdminFlagsRef.current[k] = entry;
      serverAdminFlagsRef.current[k] = persistentEntry;
      localMap[k] = persistentEntry;
    }
    saveLocalAdminUserFlags(localMap);

    if (target && !target.isDemoSeed) {
      void upsertCachedProfiles([{ ...target, ...patch }]);
    }

    if (target && isExclusiveAdminUser(auth.currentUser)) {
      void adminUpdateProfileFlagsInCloud(
        {
          ...target,
          verified:
            typeof patch.verified === 'boolean' ? patch.verified : Boolean(target.verified),
          boosted:
            typeof patch.boosted === 'boolean' ? patch.boosted : Boolean(target.boosted),
          restricted:
            typeof patch.restricted === 'boolean'
              ? patch.restricted
              : Boolean(target.restricted),
        },
        auth.currentUser!
      ).catch(() => {
        showToast(
          'Alterado localmente, mas não foi possível gravar no Firestore. Verifique sua conexão.'
        );
      });
    }

    const sbConfig = getBrowserSupabaseConfig();
    if (sbConfig.anonKey) {
      void updateUserFlagsInSupabaseBrowser(sbConfig, {
        userId,
        username: cleanHandle || undefined,
        ...patch,
      }).catch(() => {});
    }

    if (serverSyncAvailable) {
      void (async () => {
        const exchangeFirebaseAdminToken = async (): Promise<string | null> => {
          if (!isExclusiveAdminUser(auth.currentUser)) return null;
          try {
            const idToken = await auth.currentUser!.getIdToken();
            const exRes = await fetch('/api/admin/auth/firebase', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${idToken}`,
              },
            });
            if (exRes.ok && exRes.headers.get('content-type')?.includes('application/json')) {
              const exData = (await exRes.json()) as { token?: string };
              if (exData.token) {
                setAdminMemoryToken(exData.token);
                return exData.token;
              }
            }
          } catch {
            // Keep existing token
          }
          return null;
        };

        let token = tokenOverride || adminMemoryToken;
        if (!token || token.startsWith('firebase_admin_') || token === 'static_admin_local') {
          const exchanged = await exchangeFirebaseAdminToken();
          if (exchanged) token = exchanged;
        }
        if (!token || token.startsWith('firebase_admin_') || token === 'static_admin_local') {
          return;
        }
        const sendFlagPatch = (bearer: string) =>
          fetch(`/api/admin/users/${encodeURIComponent(userId)}/flags`, {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${bearer}`,
            },
            body: JSON.stringify({
              ...patch,
              username: cleanHandle || undefined,
              uid: target?.uid || undefined,
            }),
          });
        try {
          let res = await sendFlagPatch(token);
          if (res.status === 401 && isExclusiveAdminUser(auth.currentUser)) {
            const refreshed = await exchangeFirebaseAdminToken();
            if (refreshed) {
              res = await sendFlagPatch(refreshed);
            }
          }
          if (res.ok && res.headers.get('content-type')?.includes('application/json')) {
            const data = (await res.json()) as {
              updatedAt?: number;
              userFlags?: AdminUserFlagOverrideMap;
            };
            if (data.userFlags) {
              serverAdminFlagsRef.current = data.userFlags;
              const mergedLocal = { ...loadLocalAdminUserFlags(), ...data.userFlags };
              saveLocalAdminUserFlags(mergedLocal);
            }
            if (data.updatedAt) {
              lastServerUpdatedAtRef.current = Math.max(
                lastServerUpdatedAtRef.current,
                data.updatedAt
              );
            }
          }
        } catch {
          // Non-fatal: localMap + pendingAdminFlagsRef keep UI consistent
        }
      })();
    }
  };

  const applyFlagPatchToMatchingUsers = (
    usersList: UserProfile[],
    userId: string,
    target: UserProfile | undefined,
    patch: Partial<{ verified: boolean; boosted: boolean; restricted: boolean }>
  ): UserProfile[] => {
    const cleanHandle = target?.username
      ? target.username.trim().toLowerCase().replace(/^@/, '')
      : '';
    return usersList.map((u) => {
      const uHandle = u.username.trim().toLowerCase().replace(/^@/, '');
      const matches =
        u.id === userId ||
        (target?.uid && (u.uid === target.uid || u.id === target.uid)) ||
        (!target?.isDemoSeed && !u.isDemoSeed && cleanHandle && uHandle === cleanHandle);
      return matches ? { ...u, ...patch } : u;
    });
  };

  const toggleRestrictUser = (userId: string, tokenOverride?: string | null) => {
    const target = state.users.find((u) => u.id === userId || u.uid === userId);
    const nextVal = !target?.restricted;
    if (target) {
      showToast(
        nextVal
          ? `@${target.username} foi restringido`
          : `Restrição removida de @${target.username}`
      );
    }
    persistAdminFlagUpdate(target?.id || userId, target, { restricted: nextVal }, tokenOverride);
    setState((prev) => ({
      ...prev,
      users: applyFlagPatchToMatchingUsers(prev.users, target?.id || userId, target, {
        restricted: nextVal,
      }),
    }));
  };

  const toggleBoostUser = (userId: string, tokenOverride?: string | null) => {
    const target = state.users.find((u) => u.id === userId || u.uid === userId);
    const nextVal = !target?.boosted;
    if (target) {
      showToast(
        nextVal
          ? `Perfil @${target.username} impulsionado no feed`
          : `Impulsionamento desativado para @${target.username}`
      );
    }
    persistAdminFlagUpdate(target?.id || userId, target, { boosted: nextVal }, tokenOverride);
    setState((prev) => ({
      ...prev,
      users: applyFlagPatchToMatchingUsers(prev.users, target?.id || userId, target, {
        boosted: nextVal,
      }),
    }));
  };

  const toggleVerifyUser = (userId: string, tokenOverride?: string | null) => {
    const target = state.users.find((u) => u.id === userId || u.uid === userId);
    const nextVal = !target?.verified;
    if (target) {
      showToast(
        nextVal
          ? `Selo de verificação concedido a @${target.username}`
          : `Selo de verificação removido de @${target.username}`
      );
    }
    persistAdminFlagUpdate(target?.id || userId, target, { verified: nextVal }, tokenOverride);
    setState((prev) => ({
      ...prev,
      users: applyFlagPatchToMatchingUsers(prev.users, target?.id || userId, target, {
        verified: nextVal,
      }),
    }));
  };

  const deleteUserByAdmin = async (
    userId: string,
    tokenOverride?: string | null
  ): Promise<boolean> => {
    const target = state.users.find((u) => u.id === userId || u.uid === userId);
    const canonicalId = target?.id || userId;
    const targetEmail = (target?.email || '').trim().toLowerCase();
    const targetHandle = (target?.username || '').trim().toLowerCase().replace(/^@/, '');
    const effectiveAdminEmail = (configuredAdminEmail || ADMIN_EMAIL).trim().toLowerCase();
    const staticRecord = readStaticAdminRecord();
    const effectiveAdminHandle = (staticRecord?.username || 'dadaniel14hiphop')
      .trim()
      .toLowerCase()
      .replace(/^@/, '');

    if (
      !canonicalId ||
      canonicalId === currentUser.id ||
      canonicalId === 'admin_daniel' ||
      (target?.uid && target.uid === currentUser.uid) ||
      targetEmail === ADMIN_EMAIL.toLowerCase() ||
      (effectiveAdminEmail && targetEmail === effectiveAdminEmail) ||
      targetHandle === 'dadaniel14hiphop' ||
      (effectiveAdminHandle && targetHandle === effectiveAdminHandle)
    ) {
      showToast('A conta de Administrador principal não pode ser excluída.');
      return false;
    }

    const idsToRemove = new Set<string>([userId, canonicalId]);
    if (target?.uid) idsToRemove.add(target.uid);

    recordDeletedUserTombstones(
      Array.from(idsToRemove),
      targetHandle ? [targetHandle] : []
    );

    setState((prev) => {
      const nextUsers = prev.users
        .filter(
          (u) =>
            !idsToRemove.has(u.id) &&
            !(u.uid && idsToRemove.has(u.uid)) &&
            !(
              targetHandle &&
              !target?.isDemoSeed &&
              !u.isDemoSeed &&
              u.username.toLowerCase() === targetHandle
            )
        )
        .map((u) => ({
          ...u,
          followers: u.followers.filter((fid) => !idsToRemove.has(fid)),
          following: u.following.filter((fid) => !idsToRemove.has(fid)),
        }));
      const nextPosts = prev.posts.filter(
        (p) => !idsToRemove.has(p.authorId) && !(p.authorUid && idsToRemove.has(p.authorUid))
      );
      const nextStories = prev.stories.filter(
        (s) => !idsToRemove.has(s.authorId) && !(s.authorUid && idsToRemove.has(s.authorUid))
      );
      const nextNotifications = prev.notifications.filter(
        (n) => !idsToRemove.has(n.actorId) && !idsToRemove.has(n.recipientId)
      );
      return {
        ...prev,
        users: nextUsers,
        posts: nextPosts,
        stories: nextStories,
        notifications: nextNotifications,
      };
    });

    if (viewingProfileId && idsToRemove.has(viewingProfileId)) {
      setViewingProfileId(null);
      if (activeNav === 'profile') {
        setActiveNav('feed');
      }
    }

    const localMap = loadLocalAdminUserFlags();
    for (const id of idsToRemove) {
      delete localMap[id];
      delete pendingAdminFlagsRef.current[id];
      delete serverAdminFlagsRef.current[id];
    }
    if (targetHandle) {
      delete localMap[`handle:${targetHandle}`];
      delete pendingAdminFlagsRef.current[`handle:${targetHandle}`];
      delete serverAdminFlagsRef.current[`handle:${targetHandle}`];
    }
    saveLocalAdminUserFlags(localMap);

    await removeCachedProfile(canonicalId, target?.uid, targetHandle || undefined).catch(() => {});

    const cloudDeletePromise = isExclusiveAdminUser(auth.currentUser)
      ? adminDeleteUserInCloud(
          { id: canonicalId, uid: target?.uid, username: targetHandle || '' },
          auth.currentUser!
        ).catch(() => {})
      : Promise.resolve();

    const sbConfig = getBrowserSupabaseConfig();
    const supabaseDeletePromise = sbConfig.anonKey
      ? deleteUserFromSupabaseBrowser(sbConfig, {
          userId: canonicalId,
          uid: target?.uid,
          username: targetHandle || undefined,
        }).catch(() => {})
      : Promise.resolve();

    let serverError: string | null = null;
    if (serverSyncAvailable) {
      const exchangeFirebaseAdminToken = async (): Promise<string | null> => {
        if (!isExclusiveAdminUser(auth.currentUser)) return null;
        try {
          const idToken = await auth.currentUser!.getIdToken();
          const exRes = await fetch('/api/admin/auth/firebase', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
          });
          if (exRes.ok && exRes.headers.get('content-type')?.includes('application/json')) {
            const exData = (await exRes.json()) as { token?: string };
            if (exData.token) {
              setAdminMemoryToken(exData.token);
              return exData.token;
            }
          }
        } catch {
          // Keep fallback
        }
        return null;
      };

      let token = tokenOverride || adminMemoryToken;
      if (!token || token.startsWith('firebase_admin_') || token === 'static_admin_local') {
        const exchanged = await exchangeFirebaseAdminToken();
        if (exchanged) token = exchanged;
      }

      if (token && !token.startsWith('firebase_admin_') && token !== 'static_admin_local') {
        const sendDelete = (bearer: string) =>
          fetch(`/api/admin/users/${encodeURIComponent(canonicalId)}`, {
            method: 'DELETE',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${bearer}`,
            },
            body: JSON.stringify({
              username: targetHandle || undefined,
              uid: target?.uid || undefined,
            }),
          });
        try {
          let res = await sendDelete(token);
          if (res.status === 401 && isExclusiveAdminUser(auth.currentUser)) {
            const refreshed = await exchangeFirebaseAdminToken();
            if (refreshed) res = await sendDelete(refreshed);
          }
          const ct = res.headers.get('content-type') || '';
          if (!res.ok && ct.includes('application/json')) {
            const errData = (await res.json().catch(() => ({}))) as { error?: string };
            serverError = errData.error || 'Não foi possível concluir a exclusão no servidor.';
          }
        } catch {
          serverError = 'Excluído localmente; falha de rede ao remover no servidor.';
        }
      }
    }

    await Promise.allSettled([cloudDeletePromise, supabaseDeletePromise]);

    if (serverError) {
      showToast(serverError);
      return false;
    }

    showToast(`Perfil ${target ? `@${target.username}` : canonicalId} excluído permanentemente`);
    return true;
  };

  const handleSetSiteMeta = (nextMeta: SiteMeta) => {
    const normalized = mergeSiteMetaPreservingFields(siteMetaRef.current, {
      ...nextMeta,
      updatedAt: nextMeta.updatedAt || Date.now(),
    });
    siteMetaRef.current = normalized;
    setSiteMeta(normalized);
    if (normalized.fcmVapidKey?.trim()) {
      setWebPushState((prev) => ({ ...prev, vapidConfigured: true }));
    }
    if (auth.currentUser && auth.currentUser.emailVerified && isExclusiveAdminUser(auth.currentUser)) {
      void syncSiteMetaToCloud(normalized, auth.currentUser).catch(() => {});
    }
    channelRef.current?.postMessage({
      senderTabId: tabIdRef.current,
      type: 'sitemeta_sync',
      siteMeta: normalized,
    });
  };

  useEffect(() => {
    let active = true;
    const syncPushStatus = async () => {
      const [supported, serverCfg] = await Promise.all([
        isFcmMessagingSupported(),
        fetchServerPushConfig(),
      ]);
      if (!active) return;
      const perm = getWebPushPermission();
      const storedMeta = loadStoredWebPushMeta();
      const hasVapid = Boolean(
        serverCfg.vapidKey ||
          (siteMeta.fcmVapidKey && siteMeta.fcmVapidKey.trim())
      );
      setWebPushState((prev) => ({
        ...prev,
        supported,
        permission: perm,
        enabled: Boolean(supported && storedMeta?.enabled && perm === 'granted'),
        vapidConfigured: hasVapid,
        serverSenderReady: serverCfg.serverSenderReady,
        preferences: storedMeta?.preferences || loadWebPushPreferences(),
      }));
    };
    void syncPushStatus();
    return () => {
      active = false;
    };
  }, [siteMeta.fcmVapidKey]);

  useEffect(() => {
    if (!isAuthenticated || currentUser.isDemoSeed) return;
    let active = true;
    let unsubForeground: (() => void) | null = null;

    void subscribeForegroundFcmMessages((payload) => {
      if (!active) return;
      if (notificationSoundEnabledRef.current) {
        const rawType = payload.type;
        const soundType =
          rawType === 'like' ||
          rawType === 'comment' ||
          rawType === 'mention' ||
          rawType === 'follow'
            ? rawType
            : 'mention';
        playNotificationSound(soundType);
      }
      const label = [payload.title, payload.body].filter(Boolean).join(': ');
      if (label) {
        showToast(label);
      }
      void pullMessagesNowRef.current?.();
      void pullServerStateNowRef.current?.();
    }).then((unsub) => {
      if (!active) {
        unsub();
      } else {
        unsubForeground = unsub;
      }
    });

    const stored = loadStoredWebPushMeta();
    if (stored?.enabled && getWebPushPermission() === 'granted') {
      void registerFcmWebPush({
        userId: currentUser.id,
        uid: currentUser.uid || auth.currentUser?.uid,
        username: currentUser.username,
        vapidKey: siteMeta.fcmVapidKey,
        preferences: stored.preferences || loadWebPushPreferences(),
        userSessionToken: userSessionTokenRef.current || adminMemoryToken,
        fbUser: auth.currentUser,
        requestPermission: false,
      }).then((res) => {
        if (!active) return;
        setWebPushState((prev) => ({
          ...prev,
          enabled: res.ok,
          permission: res.permission,
          error: res.ok ? null : res.error || prev.error,
          diagnosticCode: res.ok ? null : res.diagnosticCode || prev.diagnosticCode,
          diagnosticDetails: res.ok ? null : res.diagnosticDetails || prev.diagnosticDetails,
        }));
      });
    }

    return () => {
      active = false;
      if (unsubForeground) unsubForeground();
    };
  }, [
    isAuthenticated,
    currentUser.id,
    currentUser.uid,
    currentUser.username,
    currentUser.isDemoSeed,
    siteMeta.fcmVapidKey,
    adminMemoryToken,
  ]);

  const enableWebPush = async (): Promise<{ ok: boolean; error?: string }> => {
    if (!isAuthenticated || currentUser.isDemoSeed) {
      const msg = 'Entre em sua conta real para ativar notificações Web Push.';
      setWebPushState((prev) => ({
        ...prev,
        error: msg,
        diagnosticCode: null,
        diagnosticDetails: null,
      }));
      return { ok: false, error: msg };
    }
    setWebPushState((prev) => ({
      ...prev,
      loading: true,
      error: null,
      diagnosticCode: null,
      diagnosticDetails: null,
    }));
    const result = await registerFcmWebPush({
      userId: currentUser.id,
      uid: currentUser.uid || auth.currentUser?.uid,
      username: currentUser.username,
      vapidKey: siteMeta.fcmVapidKey,
      preferences: webPushState.preferences,
      userSessionToken: userSessionTokenRef.current || adminMemoryToken,
      fbUser: auth.currentUser,
      requestPermission: true,
    });
    const serverCfg = await fetchServerPushConfig();
    setWebPushState((prev) => ({
      ...prev,
      loading: false,
      enabled: result.ok,
      permission: result.permission,
      vapidConfigured: prev.vapidConfigured || Boolean(serverCfg.vapidKey || siteMeta.fcmVapidKey),
      serverSenderReady: serverCfg.serverSenderReady,
      error: result.ok ? null : result.error || 'Não foi possível ativar as notificações.',
      diagnosticCode: result.ok ? null : result.diagnosticCode || null,
      diagnosticDetails: result.ok ? null : result.diagnosticDetails || null,
    }));
    if (result.ok) {
      showToast('Notificações Web Push ativadas com sucesso!');
    } else if (result.error) {
      showToast(result.error);
    }
    return { ok: result.ok, error: result.error };
  };

  const disableWebPush = async (): Promise<void> => {
    setWebPushState((prev) => ({
      ...prev,
      loading: true,
      error: null,
      diagnosticCode: null,
      diagnosticDetails: null,
    }));
    await unregisterFcmWebPush({
      userId: currentUser.id,
      userSessionToken: userSessionTokenRef.current || adminMemoryToken,
      fbUser: auth.currentUser,
    });
    setWebPushState((prev) => ({
      ...prev,
      loading: false,
      enabled: false,
      permission: getWebPushPermission(),
      error: null,
      diagnosticCode: null,
      diagnosticDetails: null,
    }));
    showToast('Notificações Web Push desativadas neste navegador.');
  };

  const updateWebPushPreferences = async (
    patch: Partial<WebPushPreferences>
  ): Promise<void> => {
    const nextPrefs: WebPushPreferences = {
      ...DEFAULT_WEB_PUSH_PREFERENCES,
      ...webPushState.preferences,
      ...patch,
    };
    saveWebPushPreferences(nextPrefs);
    setWebPushState((prev) => ({ ...prev, preferences: nextPrefs }));

    if (webPushState.enabled && isAuthenticated && !currentUser.isDemoSeed) {
      await registerFcmWebPush({
        userId: currentUser.id,
        uid: currentUser.uid || auth.currentUser?.uid,
        username: currentUser.username,
        vapidKey: siteMeta.fcmVapidKey,
        preferences: nextPrefs,
        userSessionToken: userSessionTokenRef.current || adminMemoryToken,
        fbUser: auth.currentUser,
        requestPermission: false,
      });
    }
  };

  const sendTestWebPush = async (): Promise<{ ok: boolean; error?: string }> => {
    if (!isAuthenticated || currentUser.isDemoSeed) {
      return { ok: false, error: 'Entre em uma conta para testar Web Push.' };
    }
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      const fbUser = auth.currentUser;
      if (fbUser) {
        const idToken = await fbUser.getIdToken().catch(() => '');
        if (idToken) headers.Authorization = `Bearer ${idToken}`;
      }
      if (!headers.Authorization && adminMemoryToken) {
        headers.Authorization = `Bearer ${adminMemoryToken}`;
      }
      const sessionTok = userSessionTokenRef.current || adminMemoryToken;
      if (sessionTok) {
        headers['X-Lumina-User-Token'] = sessionTok;
      }

      const res = await fetch('/api/push/test', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          userId: currentUser.id,
          uid: currentUser.uid || auth.currentUser?.uid,
        }),
      });
      const ct = res.headers.get('content-type') || '';
      if (!ct.includes('application/json')) {
        const msg = 'Endpoint de envio Web Push não encontrado neste servidor estático.';
        showToast(msg);
        return { ok: false, error: msg };
      }
      const data = (await res.json()) as { ok?: boolean; sent?: number; error?: string };
      if (!res.ok || !data.ok) {
        const msg = data.error || 'Não foi possível enviar a notificação de teste.';
        showToast(msg);
        return { ok: false, error: msg };
      }
      showToast(`Notificação de teste enviada para ${data.sent || 1} dispositivo(s)!`);
      return { ok: true };
    } catch {
      const msg = 'Falha de rede ao enviar notificação de teste.';
      showToast(msg);
      return { ok: false, error: msg };
    }
  };

  const handlePushNavigationUrl = (rawUrl: string) => {
    if (!rawUrl) return;
    try {
      const parsed = new URL(rawUrl, typeof window !== 'undefined' ? window.location.origin : 'https://lumina.app');
      const perfil = parsed.searchParams.get('perfil')?.trim();
      const post = parsed.searchParams.get('post')?.trim();
      const nav = parsed.searchParams.get('nav')?.trim();
      if (perfil) {
        openProfile(perfil);
        return;
      }
      if (post) {
        setSelectedPostId(post);
        setActiveNav('feed');
        return;
      }
      if (
        nav === 'notifications' ||
        nav === 'messages' ||
        nav === 'explore' ||
        nav === 'reels' ||
        nav === 'feed' ||
        nav === 'profile'
      ) {
        setActiveNav(nav);
      }
    } catch {
      // Ignore malformed notification URL
    }
  };

  return (
    <SocialContext.Provider
      value={{
        currentUser,
        users: visibleUsers,
        allUsers: state.users,
        posts: visiblePosts,
        allPosts: state.posts,
        stories: visibleStories,
        threads: state.threads,
        notifications: state.notifications,
        recentSearches: state.recentSearches,
        theme: state.theme,
        activeNav,
        viewingProfileId,
        pendingProfileSlug,
        setPendingProfileSlug,
        profileLookupLoading,
        profileMediaLoading,
        exploreQuery,
        selectedPostId,
        activeStoryAuthorId,
        isCreateOpen,
        sharePostId,
        toastMessage,
        siteMeta,
        setSiteMeta: handleSetSiteMeta,
        refreshSiteMeta,
        availableSiteUpdate,
        setAvailableSiteUpdate,
        siteUpdateDismissedVersion,
        dismissSiteUpdateNotice,
        adminRequestedTab,
        setAdminRequestedTab,
        refreshPublicUsersFromSupabase,
        mergeExternalUsers,
        demoMigrationStatus,
        migrateDemoToFirestore,
        invites,
        setInvites,
        pendingInviteCode,
        setPendingInviteCode,
        pendingInviteMeta,
        isInviteModalOpen,
        setIsInviteModalOpen,
        inviteModalMode,
        openAuthModal,
        isAuthenticated,
        guestBrowsing,
        setGuestBrowsing: (guest) => {
          setGuestBrowsing(guest);
          if (guest) {
            void refreshPublicUsersFromSupabase();
          }
        },
        firebaseUser,
        cloudConnected,
        isExclusiveAdmin,
        configuredAdminEmail,
        setupState,
        refreshSetupStatus,
        completeInitialSetup,
        adminMemoryToken,
        setAdminMemoryToken,
        activateAdminProfileSession,
        loginWithGoogle,
        loginWithGoogleRedirect,
        logout,
        hasPasswordForCurrentUser,
        hasPasswordForUser,
        changePassword,
        createInvite,
        revokeInvite,
        registerWithInvite,
        registerRealUser,
        loginWithCredentials,
        purgeDemoUsers,
        pendingChatUserId,
        setPendingChatUserId,
        openChatWithUser,
        setActiveNav: (nav) => {
          setPendingProfileSlug(null);
          if (nav === 'profile') {
            setViewingProfileId(currentUser.id);
          } else {
            setViewingProfileId(null);
          }
          setActiveNav(nav);
        },
        openProfile,
        openHashtagInExplore,
        setExploreQuery,
        setSelectedPostId,
        setActiveStoryAuthorId,
        setIsCreateOpen,
        setSharePostId,
        toggleTheme,
        showToast,
        switchUser,
        createAccount,
        updateProfile,
        toggleFollow,
        toggleLikePost,
        pendingLikePostIds,
        toggleSavePost,
        addComment,
        editComment,
        deleteComment,
        editReply,
        deleteReply,
        toggleLikeComment,
        deletePost,
        recordReelView,
        publishPost,
        publishStory,
        markStoryViewed,
        reactToStory,
        sendMessage,
        retrySendMessage,
        markThreadRead,
        reactToMessage,
        deleteMessage,
        typingByUserId,
        setTypingStatus,
        blockedUserIds,
        mutedThreadIds,
        pinnedThreadIds,
        isUserBlocked,
        blockUser,
        unblockUser,
        toggleMuteThread,
        togglePinThread,
        clearThreadMessages,
        deleteThread,
        activeCall,
        localCallStream,
        remoteCallStream,
        isCallMicMuted,
        isCallCameraOff,
        callFacingMode,
        callQualityMode,
        callNetworkStats,
        startCall,
        acceptIncomingCall,
        rejectIncomingCall,
        endActiveCall,
        toggleCallMic,
        toggleCallCamera,
        switchCallCamera,
        toggleMinimizeCall,
        setCallQualityMode,
        markNotificationsRead,
        toggleNotificationRead,
        clearNotifications,
        notificationSoundEnabled,
        toggleNotificationSound,
        testNotificationSound,
        addRecentSearch,
        clearRecentSearches,
        resetDemoData,
        toggleRestrictUser,
        toggleBoostUser,
        toggleVerifyUser,
        deleteUserByAdmin,
        webPushState,
        enableWebPush,
        disableWebPush,
        updateWebPushPreferences,
        sendTestWebPush,
        handlePushNavigationUrl,
        getUserById,
      }}
    >
      {children}
    </SocialContext.Provider>
  );
}

export function useSocial() {
  const ctx = useContext(SocialContext);
  if (!ctx) throw new Error('useSocial must be used within SocialProvider');
  return ctx;
}
