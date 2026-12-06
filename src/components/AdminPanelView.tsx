import {
  AlertTriangle,
  Archive,
  ArrowDownToLine,
  BadgeCheck,
  Ban,
  CheckCircle2,
  Cloud,
  Copy,
  Database,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileCode2,
  Globe,
  HardDrive,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Server,
  Shield,
  Sparkles,
  Trash2,
  TrendingUp,
  Upload,
  UserPlus,
  Users,
  Video,
} from 'lucide-react';
import { signInWithEmailAndPassword } from 'firebase/auth';
import { doc, getDocFromServer } from 'firebase/firestore';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  DEFAULT_SITE_FEATURES,
  DEFAULT_VIDEO_RULES,
  encodeInviteMeta,
  isUserEffectivelyOnline,
  useSocial,
} from '../context/SocialContext';
import { ADMIN_EMAIL, auth, db, FIREBASE_PROJECT_ID, isExclusiveAdminUser } from '../lib/firebase';
import { syncSiteMetaToCloud } from '../lib/firestoreSync';
import {
  buildSiteUpdatePackagePayload,
  compareSemver,
  DEFAULT_STORY_VIDEO_RULES_CONST,
  LUMINA_260_ANNOUNCEMENT_BANNER,
  LUMINA_260_RELEASE_NOTES,
  LUMINA_CURRENT_RELEASE_VERSION,
  normalizeStoryVideoRules,
  suggestNextPatchVersion,
} from '../utils/siteVersion';
import {
  DEFAULT_SUPABASE_URL,
  type SupabaseCacheAuditResult,
  type SupabaseSyncLogEntry,
  auditRealUsersVsSupabaseCache,
  clearSupabaseSyncLogs,
  fetchPublicPostsFromSupabaseBrowser,
  fetchPublicStoriesFromSupabaseBrowser,
  fetchPublicUsersFromSupabaseBrowser,
  getBrowserSupabaseConfig,
  getSupabaseSyncLogs,
  isServiceRoleOrSecretKey,
  isSupabaseApiKeyLike,
  sanitizeSupabaseSchemaName,
  subscribeSupabaseSyncLogs,
  syncPostsToSupabaseFromBrowser,
  syncUsersToSupabaseFromBrowser,
  testSupabaseFromBrowser,
  upsertStoryToSupabaseBrowser,
} from '../lib/supabaseClient';
import {
  ContentModerationConfig,
  InviteRecord,
  SiteFeaturesConfig,
  StoryVideoRulesConfig,
  VideoRulesConfig,
  ViolentContentMode,
} from '../types';
import {
  DEFAULT_CONTENT_MODERATION,
  normalizeContentModeration,
} from '../utils/contentModeration';
import {
  fetchMediaDeliveryStatus,
  getConfiguredS3ApiBaseUrl,
  normalizeApiBaseUrl,
  setConfiguredS3ApiBaseUrl,
  type ShardCloudCdnStatusInfo,
} from '../utils/media';
import {
  claimOrUpdateStaticAdminPasscode,
  clearStaticAdminPasscode,
  hasStaticAdminPasscode,
  verifyStaticAdminPasscode,
} from '../utils/staticAdminAuth';
import { formatCompactCount, formatRelativeTime } from '../utils/time';
import {
  buildWordPressKitEntries,
  buildWordPressPluginEntries,
  createBrowserZipBlob,
} from '../utils/zipClient';
import {
  checkSiteUpdateChannel,
  DEFAULT_PUBLIC_CHANNEL_PATH,
  getConfiguredUpdateChannelUrl,
  getEnvUpdateChannelUrl,
  normalizeUpdateChannelUrl,
  setConfiguredUpdateChannelUrl,
  UpdateChannelCheckResult,
  UpdateChannelRelease,
} from '../utils/updateChannel';
import { AvatarRing } from './AvatarRing';

type AdminTab = 'users' | 'invites' | 'integrations' | 'updates' | 'wordpress';

interface ServerOverview {
  state: {
    aws: {
      region: string;
      bucket: string;
      endpoint?: string;
      cloudFrontDomain: string;
      sesSender: string;
      s3Enabled: boolean;
      cloudFrontEnabled: boolean;
      sesEnabled: boolean;
      rekognitionEnabled: boolean;
      lastVerifiedAt: number | null;
    };
    hostingCdn?: {
      enabled: boolean;
      fallbackOnS3Failure: boolean;
      cdnBaseUrl: string;
      maxStorageGB: number;
    };
    supabase: {
      projectUrl: string;
      schemaName: string;
      anonKey?: string;
      autoSyncUsers: boolean;
      autoSyncPosts: boolean;
      rlsEnforced: boolean;
      lastVerifiedAt: number | null;
      lastStatus: string | null;
    };
    wordpress: {
      siteUrl: string;
      siteTitle: string;
      dbEngine: 'mariadb-11' | 'mysql-8';
      dbName: string;
      tablePrefix: string;
      phpVersion: '8.3' | '8.2';
      permalinks: string;
      sslEnabled: boolean;
      redisCache: boolean;
      disableXmlRpc: boolean;
      maintenanceMode: boolean;
      lastSyncedAt: number | null;
    };
    gcp: {
      projectId: string;
      firestoreDatabaseId: string;
      region: string;
      hostingService: 'cloud-run' | 'firebase-hosting' | 'app-engine';
      hostingDomain: string;
      gcsBucket: string;
      firestoreEnabled: boolean;
      hostingEnabled: boolean;
      gcsMediaEnabled: boolean;
      cloudSqlNote?: string;
      lastVerifiedAt: number | null;
      lastStatus: string | null;
    };
    fcm?: {
      vapidKey: string;
      enabled: boolean;
    };
    cloudflare?: {
      enabled: boolean;
      deliveryMode: 'proxy-cdn' | 'r2-s3';
      siteDomain: string;
      cdnMediaDomain: string;
      pagesProjectName: string;
      accountId: string;
      zoneId: string;
      r2Bucket: string;
      r2PublicDomain: string;
      cacheTtlSeconds: number;
      edgeCacheEnabled: boolean;
      lastVerifiedAt: number | null;
      lastStatus: string | null;
    };
    site: {
      version: string;
      channel: 'stable' | 'beta';
      updateChannelUrl?: string;
      autoCheckUpdates?: boolean;
      announcementBanner: string;
      maintenanceMode: boolean;
      realUsersOnly: boolean;
      updatedAt?: number;
      videoRules: VideoRulesConfig;
      storyVideoRules?: StoryVideoRulesConfig;
      features?: SiteFeaturesConfig;
      contentModeration?: ContentModerationConfig;
      updateHistory: {
        id: string;
        version: string;
        source: 'upload' | 'remote' | 'zip';
        notes: string[];
        appliedAt: number;
      }[];
    };
    invites?: InviteRecord[];
  };
  hostingCdnStats?: Omit<ShardCloudCdnStatusInfo, 'enabled' | 'fallbackOnS3Failure' | 'cdnBaseUrl'>;
  envStatus: {
    awsCredentialsConfigured: boolean;
    awsRegionEnv: boolean;
    awsEndpointEnv?: boolean;
    awsBucketEnv?: boolean;
    shardCloudCdnUrlEnv?: boolean;
    cloudflareTokenConfigured?: boolean;
    cloudflareZoneEnv?: boolean;
    cloudflareAccountEnv?: boolean;
    cloudflareCdnEnv?: boolean;
    supabaseUrlEnv: boolean;
    supabaseKeysEnv: boolean;
    wordpressEnv: boolean;
    gcpCredentialsConfigured?: boolean;
    gcpCloudRunDetected?: boolean;
    gcpServiceName?: string | null;
    gcpFirestoreConfigured?: boolean;
    fcmVapidConfigured?: boolean;
    fcmSenderConfigured?: boolean;
  };
}

interface WordPressPostPreview {
  id: number;
  title: string;
  link: string;
  date: string;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeCdata(str: string): string {
  return str.replace(/\]\]>/g, ']]]]><![CDATA[>');
}

function toWpSlug(str: string, fallback: string): string {
  const cleaned = str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || fallback;
}

function formatWpDateTime(ts: number): string {
  const d = new Date(Number.isFinite(ts) ? ts : Date.now());
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(
    d.getUTCHours()
  )}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

const LOCAL_STATE_KEY = 'lumina_admin_local_state_v1';

const DEFAULT_LOCAL_STATE: ServerOverview['state'] = {
  aws: {
    region: 'us-east-2',
    bucket: 'lumina-media-prod',
    endpoint: 'https://jpllpvfunpsqexnvjgdt.storage.supabase.co/storage/v1/s3',
    cloudFrontDomain: 'cdn.lumina.social',
    sesSender: 'no-reply@lumina.social',
    s3Enabled: true,
    cloudFrontEnabled: false,
    sesEnabled: false,
    rekognitionEnabled: true,
    lastVerifiedAt: null,
  },
  hostingCdn: {
    enabled: true,
    fallbackOnS3Failure: true,
    cdnBaseUrl: '',
    maxStorageGB: 10,
  },
  supabase: {
    projectUrl: DEFAULT_SUPABASE_URL,
    schemaName: 'public',
    anonKey: '',
    autoSyncUsers: true,
    autoSyncPosts: true,
    rlsEnforced: true,
    lastVerifiedAt: null,
    lastStatus: null,
  },
  wordpress: {
    siteUrl: '',
    siteTitle: 'Lumina Editorial WP',
    dbEngine: 'mariadb-11',
    dbName: 'lumina_wp',
    tablePrefix: 'wp_lum_',
    phpVersion: '8.3',
    permalinks: '/%postname%/',
    sslEnabled: true,
    redisCache: true,
    disableXmlRpc: true,
    maintenanceMode: false,
    lastSyncedAt: null,
  },
  gcp: {
    projectId: firebaseConfig.projectId || 'gen-lang-client-0008718661',
    firestoreDatabaseId:
      firebaseConfig.firestoreDatabaseId || 'ai-studio-lumina-3b56ca74-7dae-48b1-8553-15277d2b38a1',
    region: 'us-east1',
    hostingService: 'cloud-run',
    hostingDomain: `${firebaseConfig.projectId || 'gen-lang-client-0008718661'}.web.app`,
    gcsBucket:
      firebaseConfig.storageBucket ||
      `${firebaseConfig.projectId || 'gen-lang-client-0008718661'}.firebasestorage.app`,
    firestoreEnabled: true,
    hostingEnabled: true,
    gcsMediaEnabled: false,
    cloudSqlNote: '',
    lastVerifiedAt: null,
    lastStatus: null,
  },
  fcm: {
    vapidKey:
      typeof import.meta !== 'undefined' &&
      typeof import.meta.env?.VITE_FIREBASE_VAPID_KEY === 'string'
        ? import.meta.env.VITE_FIREBASE_VAPID_KEY.trim()
        : '',
    enabled: true,
  },
  cloudflare: {
    enabled: false,
    deliveryMode: 'proxy-cdn',
    siteDomain: '',
    cdnMediaDomain: '',
    pagesProjectName: 'lumina-social',
    accountId: '',
    zoneId: '',
    r2Bucket: 'lumina-media',
    r2PublicDomain: '',
    cacheTtlSeconds: 86400,
    edgeCacheEnabled: true,
    lastVerifiedAt: null,
    lastStatus: null,
  },
  site: {
    version: LUMINA_CURRENT_RELEASE_VERSION,
    channel: 'stable',
    updateChannelUrl: '',
    autoCheckUpdates: true,
    announcementBanner: LUMINA_260_ANNOUNCEMENT_BANNER,
    maintenanceMode: false,
    realUsersOnly: true,
    updatedAt: 0,
    videoRules: DEFAULT_VIDEO_RULES,
    storyVideoRules: { ...DEFAULT_STORY_VIDEO_RULES_CONST },
    features: DEFAULT_SITE_FEATURES,
    contentModeration: { ...DEFAULT_CONTENT_MODERATION },
    updateHistory: [
      {
        id: 'upd_2_6_0',
        version: LUMINA_CURRENT_RELEASE_VERSION,
        source: 'remote',
        notes: LUMINA_260_RELEASE_NOTES,
        appliedAt: Date.now(),
      },
      {
        id: 'upd_init',
        version: '2.4.0',
        source: 'remote',
        notes: [
          'Seletor de tema claro/escuro na navegação',
          'Mensagens de voz e vídeo no bate-papo',
          'Indicador de status ativo nas miniaturas',
        ],
        appliedAt: Date.now() - 86_400_000,
      },
    ],
  },
};

function loadLocalAdminState(): ServerOverview['state'] {
  const browserCfg = getBrowserSupabaseConfig();
  try {
    const raw = localStorage.getItem(LOCAL_STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ServerOverview['state']>;
      return {
        aws: { ...DEFAULT_LOCAL_STATE.aws, ...(parsed.aws || {}) },
        hostingCdn: {
          enabled: parsed.hostingCdn?.enabled !== false,
          fallbackOnS3Failure: parsed.hostingCdn?.fallbackOnS3Failure !== false,
          cdnBaseUrl:
            typeof parsed.hostingCdn?.cdnBaseUrl === 'string'
              ? parsed.hostingCdn.cdnBaseUrl.trim().replace(/\/+$/, '')
              : '',
          maxStorageGB: Math.min(
            100,
            Math.max(1, Math.round(Number(parsed.hostingCdn?.maxStorageGB) || 10))
          ),
        },
        supabase: (() => {
          const rawSchema = (parsed.supabase?.schemaName || '').trim();
          const cleanSchema = sanitizeSupabaseSchemaName(rawSchema);
          const candidateAnon =
            parsed.supabase?.anonKey && !isServiceRoleOrSecretKey(parsed.supabase.anonKey)
              ? parsed.supabase.anonKey.trim()
              : isSupabaseApiKeyLike(rawSchema) && !isServiceRoleOrSecretKey(rawSchema)
              ? rawSchema
              : browserCfg.anonKey;
          return {
            ...DEFAULT_LOCAL_STATE.supabase,
            ...(parsed.supabase || {}),
            projectUrl:
              (parsed.supabase?.projectUrl || '').trim() ||
              DEFAULT_LOCAL_STATE.supabase.projectUrl,
            schemaName: cleanSchema,
            anonKey: candidateAnon,
          };
        })(),
        wordpress: { ...DEFAULT_LOCAL_STATE.wordpress, ...(parsed.wordpress || {}) },
        gcp: {
          ...DEFAULT_LOCAL_STATE.gcp,
          ...(parsed.gcp || {}),
          firestoreDatabaseId: DEFAULT_LOCAL_STATE.gcp.firestoreDatabaseId,
        },
        fcm: {
          vapidKey:
            typeof parsed.fcm?.vapidKey === 'string'
              ? parsed.fcm.vapidKey.trim()
              : DEFAULT_LOCAL_STATE.fcm?.vapidKey || '',
          enabled: parsed.fcm?.enabled !== false,
        },
        cloudflare: {
          ...DEFAULT_LOCAL_STATE.cloudflare!,
          ...(parsed.cloudflare || {}),
          deliveryMode:
            parsed.cloudflare?.deliveryMode === 'r2-s3' ? 'r2-s3' : 'proxy-cdn',
          cacheTtlSeconds: Math.min(
            31_536_000,
            Math.max(60, Math.round(Number(parsed.cloudflare?.cacheTtlSeconds) || 86400))
          ),
          edgeCacheEnabled: parsed.cloudflare?.edgeCacheEnabled !== false,
        },
        site: (() => {
          const parsedSite = parsed.site;
          const baseSite: ServerOverview['state']['site'] = {
            ...DEFAULT_LOCAL_STATE.site,
            ...(parsedSite || {}),
            realUsersOnly: Boolean(parsedSite?.realUsersOnly ?? DEFAULT_LOCAL_STATE.site.realUsersOnly),
            updatedAt:
              typeof parsedSite?.updatedAt === 'number'
                ? parsedSite.updatedAt
                : DEFAULT_LOCAL_STATE.site.updatedAt,
            videoRules: {
              ...DEFAULT_VIDEO_RULES,
              ...(parsedSite?.videoRules || {}),
            },
            storyVideoRules: normalizeStoryVideoRules(parsedSite?.storyVideoRules),
            features: {
              ...DEFAULT_SITE_FEATURES,
              ...(parsedSite?.features || {}),
            },
            contentModeration: normalizeContentModeration(parsedSite?.contentModeration),
          };
          const storedVersion =
            typeof parsedSite?.version === 'string' ? parsedSite.version.trim() : '';
          if (!storedVersion || compareSemver(storedVersion, LUMINA_CURRENT_RELEASE_VERSION) < 0) {
            const now = Date.now();
            const existingHistory = Array.isArray(parsedSite?.updateHistory)
              ? parsedSite.updateHistory
              : [];
            const hasCurrent = existingHistory.some(
              (item) => item?.version === LUMINA_CURRENT_RELEASE_VERSION
            );
            const nextBanner =
              !baseSite.announcementBanner ||
              /v?2\.[456]\.0|2\.6\.1-beta\.1/i.test(baseSite.announcementBanner)
                ? LUMINA_260_ANNOUNCEMENT_BANNER
                : baseSite.announcementBanner;
            return {
              ...baseSite,
              version: LUMINA_CURRENT_RELEASE_VERSION,
              announcementBanner: nextBanner,
              updatedAt: now,
              updateHistory: hasCurrent
                ? existingHistory
                : [
                    {
                      id: `upd_${now}`,
                      version: LUMINA_CURRENT_RELEASE_VERSION,
                      source: 'remote' as const,
                      notes: LUMINA_260_RELEASE_NOTES,
                      appliedAt: now,
                    },
                    ...existingHistory,
                  ].slice(0, 20),
            };
          }
          return baseSite;
        })(),
      };
    }
  } catch {
    // Ignore invalid local storage
  }
  const fallback = structuredClone(DEFAULT_LOCAL_STATE);
  fallback.supabase.anonKey = browserCfg.anonKey;
  return fallback;
}

function saveLocalAdminState(state: ServerOverview['state']) {
  try {
    localStorage.setItem(LOCAL_STATE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export function AdminPanelView() {
  const {
    allUsers,
    allPosts,
    stories,
    currentUser,
    toggleRestrictUser,
    toggleBoostUser,
    toggleVerifyUser,
    deleteUserByAdmin,
    openProfile,
    showToast,
    siteMeta,
    setSiteMeta,
    refreshSiteMeta,
    invites,
    setInvites,
    createInvite,
    revokeInvite,
    purgeDemoUsers,
    refreshPublicUsersFromSupabase,
    mergeExternalUsers,
    demoMigrationStatus,
    migrateDemoToFirestore,
    firebaseUser,
    isAuthenticated,
    isExclusiveAdmin,
    configuredAdminEmail,
    setActiveNav,
    adminMemoryToken,
    setAdminMemoryToken,
    activateAdminProfileSession,
    loginWithGoogle,
    loginWithGoogleRedirect,
    availableSiteUpdate,
    setAvailableSiteUpdate,
    adminRequestedTab,
    setAdminRequestedTab,
  } = useSocial();
  const effectiveAdminEmail = configuredAdminEmail || ADMIN_EMAIL;
  const envUpdateChannelUrl =
    normalizeUpdateChannelUrl(import.meta.env.VITE_UPDATE_CHANNEL_URL) ||
    getEnvUpdateChannelUrl();

  // Auth held strictly in React memory (never localStorage)
  const [adminToken, setAdminToken] = useState<string | null>(() => adminMemoryToken);
  const [manualLock, setManualLock] = useState(false);
  const [firebaseAdminLoading, setFirebaseAdminLoading] = useState(false);
  const [authStatus, setAuthStatus] = useState<{
    loading: boolean;
    claimed: boolean;
    envConfigured: boolean;
    serverAvailable: boolean;
  }>({ loading: true, claimed: false, envConfigured: false, serverAvailable: true });
  const [passcodeInput, setPasscodeInput] = useState('');
  const [confirmInput, setConfirmInput] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState(false);

  // In-panel admin password rotation state
  const [newAdminPasscode, setNewAdminPasscode] = useState('');
  const [showNewAdminPasscode, setShowNewAdminPasscode] = useState(false);
  const [updatingAdminPasscode, setUpdatingAdminPasscode] = useState(false);

  const generateStrongPasscode = () => {
    const charset = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*';
    const length = 14;
    const out: string[] = [];
    const buf = new Uint32Array(length);
    window.crypto.getRandomValues(buf);
    for (let i = 0; i < length; i++) {
      out.push(charset[buf[i] % charset.length]);
    }
    return `Adm-${out.join('')}`;
  };

  // Dashboard state
  const [activeTab, setActiveTab] = useState<AdminTab>('users');
  const [overview, setOverview] = useState<ServerOverview | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);

  // Users tab state
  const [userSearch, setUserSearch] = useState('');
  const [confirmDeleteUserId, setConfirmDeleteUserId] = useState<string | null>(null);
  const [deletingUserId, setDeletingUserId] = useState<string | null>(null);
  const [userFilter, setUserFilter] = useState<
    'all' | 'real' | 'demo' | 'verified' | 'boosted' | 'restricted'
  >('all');

  // Invites tab state
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteDays, setInviteDays] = useState(7);
  const [inviteVerified, setInviteVerified] = useState(false);
  const [sendingInvite, setSendingInvite] = useState(false);

  // Integrations test feedback
  const [awsTestStatus, setAwsTestStatus] = useState<string | null>(null);
  const [cloudflareTestStatus, setCloudflareTestStatus] = useState<string | null>(null);
  const [purgingCloudflareCache, setPurgingCloudflareCache] = useState(false);
  const [hostingCdnStatusMsg, setHostingCdnStatusMsg] = useState<string | null>(null);
  const [cleaningHostingCdn, setCleaningHostingCdn] = useState(false);
  const [refreshingHostingCdn, setRefreshingHostingCdn] = useState(false);
  const [gcpTestStatus, setGcpTestStatus] = useState<string | null>(null);
  const [s3ApiUrlInput, setS3ApiUrlInput] = useState<string>(() => getConfiguredS3ApiBaseUrl());
  const [supabaseTestStatus, setSupabaseTestStatus] = useState<string | null>(null);
  const [showSupabaseAnonKey, setShowSupabaseAnonKey] = useState(false);
  const [syncingSupabase, setSyncingSupabase] = useState(false);
  const [sbSyncLogs, setSbSyncLogs] = useState<SupabaseSyncLogEntry[]>(() => getSupabaseSyncLogs());
  const [sbAuditResult, setSbAuditResult] = useState<SupabaseCacheAuditResult | null>(null);
  const [runningSbAudit, setRunningSbAudit] = useState(false);
  const [wpTestStatus, setWpTestStatus] = useState<string | null>(null);
  const [wpSyncedPosts, setWpSyncedPosts] = useState<WordPressPostPreview[]>([]);
  const [testingKey, setTestingKey] = useState<string | null>(null);

  useEffect(() => {
    setSbSyncLogs(getSupabaseSyncLogs());
    return subscribeSupabaseSyncLogs(() => {
      setSbSyncLogs(getSupabaseSyncLogs());
    });
  }, []);

  // Updates tab state
  const [updateCheck, setUpdateCheck] = useState<UpdateChannelCheckResult | null>(null);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [applyingUpdate, setApplyingUpdate] = useState(false);
  const [downloadingCode, setDownloadingCode] = useState(false);
  const [customTermsDraft, setCustomTermsDraft] = useState<string | null>(null);
  const [updateChannelUrlInput, setUpdateChannelUrlInput] = useState<string>(() =>
    getConfiguredUpdateChannelUrl()
  );
  const [exportPackageVersion, setExportPackageVersion] = useState<string>(() =>
    suggestNextPatchVersion(LUMINA_CURRENT_RELEASE_VERSION)
  );
  const [exportPackageNote, setExportPackageNote] = useState<string>('');
  const [includeDistInDownload, setIncludeDistInDownload] = useState<boolean>(false);
  const [zipUpdateFile, setZipUpdateFile] = useState<File | null>(null);
  const [zipInspecting, setZipInspecting] = useState<boolean>(false);
  const [zipInspection, setZipInspection] = useState<{
    totalEntries: number;
    writableCount: number;
    skippedCount: number;
    detectedBuildBundleOnly?: boolean;
    detectedVersion: string | null;
    detectedNotes: string[];
    includesSrc: boolean;
    includesServer: boolean;
    includesPublic: boolean;
    includesDist: boolean;
    totalUncompressedBytes: number;
    categoryCounts: Record<'src' | 'server' | 'public' | 'dist' | 'config', number>;
    samplePaths: string[];
    skippedPaths: Array<{ relPath: string; reason: string }>;
  } | null>(null);
  const [zipTargetVersion, setZipTargetVersion] = useState<string>('');
  const [zipCustomNote, setZipCustomNote] = useState<string>('');
  const [zipCreateBackup, setZipCreateBackup] = useState<boolean>(true);
  const [zipAutoRebuild, setZipAutoRebuild] = useState<boolean>(true);
  const [zipPurgeCloudflare, setZipPurgeCloudflare] = useState<boolean>(true);
  const [zipApplyResult, setZipApplyResult] = useState<{
    filesWritten: number;
    filesSkipped: number;
    backendChanged: boolean;
    rebuildOk: boolean;
    rebuildStatus: string;
    cloudflarePurged: boolean;
    backupId: string | null;
    version: string;
  } | null>(null);
  const [hostingBackups, setHostingBackups] = useState<
    Array<{
      id: string;
      createdAt: number;
      versionBefore: string;
      versionAfter: string;
      overwrittenFiles: string[];
      createdFiles: string[];
    }>
  >([]);
  const [restoringBackupId, setRestoringBackupId] = useState<string | null>(null);
  const [restartingServer, setRestartingServer] = useState<boolean>(false);
  const updateFileRef = useRef<HTMLInputElement | null>(null);
  const zipFileInputRef = useRef<HTMLInputElement | null>(null);
  const lastAutoCheckKeyRef = useRef<string>('');
  const lastFocusCheckAtRef = useRef<number>(0);
  const envMountCheckStartedRef = useRef<boolean>(false);

  useEffect(() => {
    const currentVer = overview?.state?.site?.version || siteMeta.version;
    if (currentVer) {
      setExportPackageVersion(suggestNextPatchVersion(currentVer));
    }
  }, [overview?.state?.site?.version, siteMeta.version]);

  useEffect(() => {
    if (!adminRequestedTab) return;
    setActiveTab(adminRequestedTab);
    setAdminRequestedTab(null);
  }, [adminRequestedTab, setAdminRequestedTab]);

  const probeServerAuth = async (): Promise<{
    serverAvailable: boolean;
    claimed: boolean;
    envConfigured: boolean;
    diag?: string;
  }> => {
    try {
      const res = await fetch('/api/admin/auth/status', { cache: 'no-store' });
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (!res.ok || !contentType.includes('application/json')) {
        throw new Error(
          `HTTP ${res.status} (${contentType.split(';')[0] || 'sem content-type'})`
        );
      }
      const data = (await res.json()) as { claimed?: boolean; envConfigured?: boolean };
      if (typeof data.claimed !== 'boolean') {
        throw new Error('JSON sem campo claimed');
      }
      const next = {
        loading: false,
        claimed: data.claimed,
        envConfigured: Boolean(data.envConfigured),
        serverAvailable: true,
      };
      setAuthStatus(next);
      return next;
    } catch (err) {
      const diag =
        err instanceof Error && err.message
          ? err.message
          : 'sem resposta do servidor';
      const next = {
        loading: false,
        claimed: hasStaticAdminPasscode(),
        envConfigured: false,
        serverAvailable: false,
      };
      setAuthStatus(next);
      return { ...next, diag };
    }
  };

  useEffect(() => {
    let cancelled = false;
    const detectServerAuth = async () => {
      const status = await probeServerAuth();
      if (cancelled) return;
      setAuthStatus({
        loading: false,
        claimed: status.claimed,
        envConfigured: status.envConfigured,
        serverAvailable: status.serverAvailable,
      });
    };
    void detectServerAuth();
    return () => {
      cancelled = true;
    };
  }, []);

  const authFetch = async (
    url: string,
    init?: RequestInit,
    tokenOverride?: string | null
  ) => {
    const activeToken = tokenOverride ?? adminToken;
    const headers = new Headers(init?.headers || {});
    if (activeToken) {
      headers.set('Authorization', `Bearer ${activeToken}`);
    }
    if (init?.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    const res = await fetch(url, { ...init, headers });
    if (res.status === 401) {
      setAdminToken(null);
      setAdminMemoryToken(null);
      setAuthError('Sessão expirada ou apenas local. Entre novamente para conectar ao servidor.');
    }
    return res;
  };

  const purgeLuminaBrowserCaches = () => {
    if (typeof window === 'undefined') return;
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
  };

  const syncMetaFromSiteState = async (
    site: ServerOverview['state']['site'],
    options?: { purgeCaches?: boolean; syncCloud?: boolean; fcmVapidKey?: string }
  ) => {
    const nextMeta = {
      version: site.version,
      channel: site.channel || 'stable',
      announcementBanner: site.announcementBanner,
      maintenanceMode: Boolean(site.maintenanceMode),
      realUsersOnly: Boolean(site.realUsersOnly),
      updatedAt: site.updatedAt || site.updateHistory?.[0]?.appliedAt || Date.now(),
      releaseNotes: Array.isArray(site.updateHistory?.[0]?.notes)
        ? site.updateHistory[0].notes
        : LUMINA_260_RELEASE_NOTES,
      videoRules: site.videoRules || DEFAULT_VIDEO_RULES,
      storyVideoRules: normalizeStoryVideoRules(site.storyVideoRules),
      features: {
        ...DEFAULT_SITE_FEATURES,
        ...(site.features || {}),
      },
      contentModeration: normalizeContentModeration(site.contentModeration),
      fcmVapidKey: options?.fcmVapidKey ?? siteMeta.fcmVapidKey ?? '',
    };
    setSiteMeta(nextMeta);
    try {
      const currentLocal = loadLocalAdminState();
      saveLocalAdminState({
        ...currentLocal,
        site: {
          ...site,
          storyVideoRules: nextMeta.storyVideoRules,
          features: nextMeta.features,
          contentModeration: nextMeta.contentModeration,
          updatedAt: nextMeta.updatedAt,
        },
      });
    } catch {
      // Ignore storage quota error
    }
    if (options?.purgeCaches) {
      purgeLuminaBrowserCaches();
    }
    if (options?.syncCloud && auth.currentUser?.emailVerified) {
      try {
        await syncSiteMetaToCloud(nextMeta, auth.currentUser);
      } catch {
        // Ignore transient cloud sync error
      }
    }
  };

  const loadLocalOverview = () => {
    const localState = loadLocalAdminState();
    setOverview({
      state: localState,
      envStatus: {
        awsCredentialsConfigured: false,
        awsRegionEnv: false,
        supabaseUrlEnv: false,
        supabaseKeysEnv: Boolean(localState.supabase.anonKey?.trim()),
        wordpressEnv: false,
        gcpCredentialsConfigured: false,
        gcpCloudRunDetected: false,
        gcpServiceName: null,
        gcpFirestoreConfigured: Boolean(FIREBASE_PROJECT_ID),
      },
    });
    void syncMetaFromSiteState(localState.site, {
      syncCloud: isExclusiveAdminUser(auth.currentUser),
    });
  };

  const loadOverview = async (tokenOverride?: string, serverMode = authStatus.serverAvailable) => {
    void refreshPublicUsersFromSupabase();
    if (!serverMode) {
      loadLocalOverview();
      return;
    }
    setLoadingOverview(true);
    try {
      const res = await fetch('/api/admin/overview', {
        headers: {
          Authorization: `Bearer ${tokenOverride || adminToken || ''}`,
        },
      });
      if (res.ok && res.headers.get('content-type')?.includes('application/json')) {
        const data = (await res.json()) as ServerOverview;
        const localFallback = loadLocalAdminState();
        const serverSite = data.state.site;
        const resolvedSite =
          compareSemver(localFallback.site.version, serverSite.version) > 0
            ? localFallback.site
            : serverSite;
        const mergedAnonKey =
          (data.state.supabase.anonKey || '').trim() || localFallback.supabase.anonKey || '';
        const mergedState: ServerOverview['state'] = {
          ...data.state,
          site: resolvedSite,
          supabase: {
            ...data.state.supabase,
            anonKey: mergedAnonKey,
          },
        };
        saveLocalAdminState(mergedState);
        setOverview({
          ...data,
          state: mergedState,
          envStatus: {
            ...data.envStatus,
            supabaseKeysEnv: Boolean(data.envStatus.supabaseKeysEnv || mergedAnonKey),
          },
        });
        if (Array.isArray(data.state.invites)) {
          setInvites(data.state.invites);
        }
        void syncMetaFromSiteState(resolvedSite, {
          syncCloud: isExclusiveAdminUser(auth.currentUser),
        });
      }
    } finally {
      setLoadingOverview(false);
    }
  };

  const isLocalOnlyAdminToken = (token: string | null | undefined) =>
    !token || token === 'static_admin_local' || token.startsWith('firebase_admin_');

  const authenticateExclusiveAdminWithFirebase = async (
    userOverride = firebaseUser,
    forceServer = false
  ): Promise<string | null> => {
    if (!userOverride || !isExclusiveAdminUser(userOverride)) {
      return null;
    }
    setAuthError(null);
    setFirebaseAdminLoading(true);
    try {
      if (!forceServer && !authStatus.serverAvailable) {
        const staticFbToken = `firebase_admin_${userOverride.uid}`;
        setAdminToken(staticFbToken);
        setAdminMemoryToken(staticFbToken);
        loadLocalOverview();
        return staticFbToken;
      }

      const idToken = await userOverride.getIdToken();
      const res = await fetch('/api/admin/auth/firebase', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
      });
      const ct = res.headers.get('content-type') || '';
      if (!ct.includes('application/json')) {
        setAuthStatus((prev) => ({ ...prev, serverAvailable: false }));
        const staticFbToken = `firebase_admin_${userOverride.uid}`;
        setAdminToken(staticFbToken);
        setAdminMemoryToken(staticFbToken);
        loadLocalOverview();
        return staticFbToken;
      }
      const data = (await res.json()) as { token?: string; error?: string };
      if (!res.ok || !data.token) {
        setAuthError(data.error || 'Acesso administrativo negado.');
        return null;
      }
      setAuthStatus((prev) => ({ ...prev, serverAvailable: true }));
      setAdminToken(data.token);
      setAdminMemoryToken(data.token);
      await loadOverview(data.token, true);
      return data.token;
    } catch {
      setAuthError('Não foi possível validar a sessão administrativa.');
      return null;
    } finally {
      setFirebaseAdminLoading(false);
    }
  };

  const ensureServerAdminToken = async (): Promise<string | null> => {
    if (!isLocalOnlyAdminToken(adminToken)) {
      return adminToken;
    }
    if (isExclusiveAdminUser(firebaseUser)) {
      const upgraded = await authenticateExclusiveAdminWithFirebase(firebaseUser, true);
      if (upgraded && !isLocalOnlyAdminToken(upgraded)) {
        return upgraded;
      }
    }
    setAdminToken(null);
    setAdminMemoryToken(null);
    setAuthError(
      'Sessão local detectada. Confirme sua senha administrativa ou entre com Google Admin para autenticar no servidor.'
    );
    showToast('Autentique-se no painel administrativo para testar no servidor');
    return null;
  };

  // Sync admin token if authenticated from AuthView or active exclusive Google Admin session
  useEffect(() => {
    if (authStatus.loading || manualLock) return;
    if (
      authStatus.serverAvailable &&
      isExclusiveAdminUser(firebaseUser) &&
      isLocalOnlyAdminToken(adminToken)
    ) {
      void authenticateExclusiveAdminWithFirebase(firebaseUser, true);
      return;
    }
    if (!authStatus.serverAvailable && isExclusiveAdminUser(firebaseUser) && !adminToken && firebaseUser) {
      const fbToken = `firebase_admin_${firebaseUser.uid}`;
      setAdminToken(fbToken);
      setAdminMemoryToken(fbToken);
      activateAdminProfileSession(fbToken);
      loadLocalOverview();
      return;
    }
    if (!adminToken && adminMemoryToken) {
      setAdminToken(adminMemoryToken);
      void loadOverview(adminMemoryToken, authStatus.serverAvailable);
      return;
    }
    if (!adminToken && isExclusiveAdminUser(firebaseUser)) {
      void authenticateExclusiveAdminWithFirebase(firebaseUser);
    }
  }, [authStatus.loading, authStatus.serverAvailable, firebaseUser, adminToken, adminMemoryToken, manualLock]);

  const handleExclusiveGoogleAdminLogin = async () => {
    setAuthError(null);
    setManualLock(false);
    if (isExclusiveAdminUser(firebaseUser)) {
      await authenticateExclusiveAdminWithFirebase(firebaseUser);
      return;
    }
    setFirebaseAdminLoading(true);
    try {
      const res = await loginWithGoogle();
      if (!res.ok) {
        setAuthError(res.error || 'Login cancelado ou não autorizado.');
      }
    } finally {
      setFirebaseAdminLoading(false);
    }
  };

  const handleExclusiveGoogleRedirectLogin = async () => {
    setAuthError(null);
    setManualLock(false);
    setFirebaseAdminLoading(true);
    try {
      const res = await loginWithGoogleRedirect('admin');
      if (!res.ok) {
        setAuthError(res.error || 'Não foi possível redirecionar para o login Google.');
      }
    } finally {
      setFirebaseAdminLoading(false);
    }
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const isFirstRunClaim = !authStatus.claimed && !authStatus.envConfigured;
    if (isFirstRunClaim) {
      if (passcodeInput.trim().length < 6) {
        setAuthError('Escolha uma senha de acesso com pelo menos 6 caracteres.');
        return;
      }
      if (passcodeInput !== confirmInput) {
        setAuthError('As senhas não conferem.');
        return;
      }
    } else if (!passcodeInput.trim()) {
      setAuthError('Informe a senha administrativa para entrar.');
      return;
    }

    if (!authStatus.serverAvailable) {
      setAuthSubmitting(true);
      try {
        if (isFirstRunClaim && !isExclusiveAdminUser(firebaseUser)) {
          setAuthError(
            `Somente a conta verificada ${ADMIN_EMAIL} pode entrar ou configurar o Painel Administrativo.`
          );
          return;
        }
        if (isFirstRunClaim && isExclusiveAdminUser(firebaseUser)) {
          const claimRes = await claimOrUpdateStaticAdminPasscode(passcodeInput.trim());
          if (!claimRes.ok) {
            setAuthError(claimRes.error || 'Não foi possível salvar a senha administrativa.');
            return;
          }
          const fbToken = `firebase_admin_${firebaseUser!.uid}`;
          setManualLock(false);
          setAdminToken(fbToken);
          setAdminMemoryToken(fbToken);
          activateAdminProfileSession(fbToken);
          setPasscodeInput('');
          setConfirmInput('');
          setShowPasscode(false);
          setAuthStatus((prev) => ({ ...prev, claimed: true }));
          loadLocalOverview();
          showToast(`Senha de ADM salva para ${ADMIN_EMAIL}! Painel desbloqueado.`);
          return;
        }

        // Verify exclusive Firebase Email/Password for ADMIN_EMAIL across any browser
        try {
          const fbCred = await signInWithEmailAndPassword(auth, ADMIN_EMAIL, passcodeInput.trim());
          if (
            fbCred.user &&
            fbCred.user.emailVerified &&
            fbCred.user.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase()
          ) {
            await claimOrUpdateStaticAdminPasscode(passcodeInput.trim()).catch(() => {});
            const fbToken = `firebase_admin_${fbCred.user.uid}`;
            setManualLock(false);
            setAdminToken(fbToken);
            setAdminMemoryToken(fbToken);
            activateAdminProfileSession(fbToken);
            setPasscodeInput('');
            setConfirmInput('');
            setShowPasscode(false);
            setAuthStatus((prev) => ({ ...prev, claimed: true }));
            loadLocalOverview();
            showToast(`Administrador conectado (${ADMIN_EMAIL}).`);
            return;
          }
          if (fbCred.user && !fbCred.user.emailVerified) {
            setAuthError(`Confirme o e-mail ${ADMIN_EMAIL} no Firebase antes de entrar.`);
            return;
          }
        } catch {
          // Fall through to local static passcode check only if already authenticated as ADMIN_EMAIL
        }

        if (isExclusiveAdminUser(firebaseUser) && (await verifyStaticAdminPasscode(passcodeInput.trim()))) {
          const fbToken = `firebase_admin_${firebaseUser!.uid}`;
          setManualLock(false);
          setAdminToken(fbToken);
          setAdminMemoryToken(fbToken);
          activateAdminProfileSession(fbToken);
          setPasscodeInput('');
          setConfirmInput('');
          setShowPasscode(false);
          loadLocalOverview();
          showToast(`Bem-vindo, administrador (${ADMIN_EMAIL}).`);
          return;
        }

        setAuthError(
          `Acesso restrito a ${ADMIN_EMAIL}. Entre com Google ou com a senha verificada da conta administradora.`
        );
      } finally {
        setAuthSubmitting(false);
      }
      return;
    }

    if (isFirstRunClaim && !isExclusiveAdminUser(firebaseUser) && effectiveAdminEmail === ADMIN_EMAIL.toLowerCase()) {
      setAuthError(
        `Primeiro entre com a conta Google ${effectiveAdminEmail} antes de definir a senha administrativa no servidor.`
      );
      return;
    }

    setAuthSubmitting(true);
    try {
      const endpoint = isFirstRunClaim ? '/api/admin/auth/claim' : '/api/admin/auth/login';
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          email: effectiveAdminEmail,
          passcode: passcodeInput.trim(),
        }),
      });
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        setAuthStatus((prev) => ({ ...prev, serverAvailable: false }));
        setAuthError(
          `Servidor /api não detectado. Entre diretamente com sua conta Google Admin (${ADMIN_EMAIL}).`
        );
        return;
      }
      const data = (await res.json()) as { token?: string; error?: string };
      if (!res.ok || !data.token) {
        if (!isFirstRunClaim) {
          try {
            const fbCred = await signInWithEmailAndPassword(auth, ADMIN_EMAIL, passcodeInput.trim());
            if (
              fbCred.user &&
              fbCred.user.emailVerified &&
              fbCred.user.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase()
            ) {
              const unlocked = await authenticateExclusiveAdminWithFirebase(fbCred.user);
              if (unlocked) {
                setPasscodeInput('');
                setConfirmInput('');
                setShowPasscode(false);
                showToast(`Bem-vindo, administrador (${ADMIN_EMAIL}).`);
                return;
              }
            }
          } catch {
            // Keep server auth error
          }
        }
        setAuthError(data.error || 'Falha na autenticação.');
        return;
      }
      setManualLock(false);
      setAdminToken(data.token);
      setAdminMemoryToken(data.token);
      activateAdminProfileSession(data.token);
      setPasscodeInput('');
      setConfirmInput('');
      setShowPasscode(false);
      setAuthStatus((prev) => ({ ...prev, claimed: true }));
      await loadOverview(data.token, true);
      showToast(
        isFirstRunClaim
          ? `Senha de ADM salva para ${ADMIN_EMAIL}! Painel desbloqueado.`
          : `Bem-vindo, administrador (${ADMIN_EMAIL}).`
      );
    } catch {
      setAuthError('Erro de conexão com o servidor.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleRotateAdminPasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanNext = newAdminPasscode.trim();
    if (cleanNext.length < 6) {
      showToast('A nova senha de ADM deve ter pelo menos 6 caracteres');
      return;
    }
    setUpdatingAdminPasscode(true);
    try {
      if (!authStatus.serverAvailable) {
        const res = await claimOrUpdateStaticAdminPasscode(cleanNext);
        if (!res.ok) {
          showToast(res.error || 'Não foi possível atualizar a senha de ADM');
          return;
        }
        setNewAdminPasscode('');
        showToast(`Nova senha de ADM salva nesta hospedagem para ${effectiveAdminEmail}`);
        return;
      }
      const res = await authFetch('/api/admin/auth/change-passcode', {
        method: 'POST',
        body: JSON.stringify({ newPasscode: cleanNext }),
      });
      const data = (await res.json()) as { ok?: boolean; token?: string; error?: string };
      if (!res.ok || !data.ok) {
        showToast(data.error || 'Não foi possível atualizar a senha de ADM');
        return;
      }
      if (data.token) {
        setAdminToken(data.token);
        setAdminMemoryToken(data.token);
      }
      setNewAdminPasscode('');
      showToast(`Nova senha de ADM atualizada para ${effectiveAdminEmail}`);
    } finally {
      setUpdatingAdminPasscode(false);
    }
  };

  useEffect(() => {
    if (!adminToken || manualLock) return;
    if (activeTab === 'users') {
      void refreshPublicUsersFromSupabase();
    }
  }, [activeTab, adminToken, manualLock]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return allUsers
      .filter((u) => {
        if (userFilter === 'real' && u.isDemoSeed) return false;
        if (userFilter === 'demo' && !u.isDemoSeed) return false;
        if (userFilter === 'verified' && !u.verified) return false;
        if (userFilter === 'boosted' && !u.boosted) return false;
        if (userFilter === 'restricted' && !u.restricted) return false;
        if (!q) return true;
        return (
          u.username.toLowerCase().includes(q) ||
          u.displayName.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const aReal = a.isDemoSeed ? 0 : 1;
        const bReal = b.isDemoSeed ? 0 : 1;
        if (aReal !== bReal) return bReal - aReal;
        return 0;
      });
  }, [allUsers, userSearch, userFilter]);

  const userStats = useMemo(
    () => ({
      total: allUsers.length,
      real: allUsers.filter((u) => !u.isDemoSeed).length,
      verified: allUsers.filter((u) => u.verified).length,
      boosted: allUsers.filter((u) => u.boosted).length,
      restricted: allUsers.filter((u) => u.restricted).length,
    }),
    [allUsers]
  );

  const persistSiteRulesAndFlags = async (nextSitePatch: Partial<ServerOverview['state']['site']>) => {
    if (!overview?.state) return;
    const nowTs = Date.now();
    const mergedFeatures: SiteFeaturesConfig = {
      ...DEFAULT_SITE_FEATURES,
      ...(overview.state.site.features || {}),
      ...(nextSitePatch.features || {}),
    };
    const mergedModeration = normalizeContentModeration({
      ...(overview.state.site.contentModeration || DEFAULT_CONTENT_MODERATION),
      ...(nextSitePatch.contentModeration || {}),
    });
    const mergedSite: ServerOverview['state']['site'] = {
      ...overview.state.site,
      ...nextSitePatch,
      updatedAt: nowTs,
      announcementBanner: (
        nextSitePatch.announcementBanner ?? overview.state.site.announcementBanner
      ).slice(0, 220),
      videoRules: {
        ...overview.state.site.videoRules,
        ...(nextSitePatch.videoRules || {}),
      },
      storyVideoRules: normalizeStoryVideoRules({
        ...(overview.state.site.storyVideoRules || DEFAULT_STORY_VIDEO_RULES_CONST),
        ...(nextSitePatch.storyVideoRules || {}),
      }),
      features: mergedFeatures,
      contentModeration: mergedModeration,
    };
    const nextState: ServerOverview['state'] = {
      ...overview.state,
      site: mergedSite,
    };

    saveLocalAdminState(nextState);
    setOverview((prev) => (prev ? { ...prev, state: nextState } : prev));
    syncMetaFromSiteState(mergedSite);

    if (isExclusiveAdminUser(auth.currentUser)) {
      void syncSiteMetaToCloud(
        {
          version: mergedSite.version,
          channel: mergedSite.channel,
          announcementBanner: mergedSite.announcementBanner,
          maintenanceMode: Boolean(mergedSite.maintenanceMode),
          realUsersOnly: Boolean(mergedSite.realUsersOnly),
          updatedAt: mergedSite.updatedAt,
          releaseNotes: mergedSite.updateHistory?.[0]?.notes || [],
          videoRules: mergedSite.videoRules,
          storyVideoRules: mergedSite.storyVideoRules,
          features: mergedSite.features,
          contentModeration: mergedSite.contentModeration,
        },
        auth.currentUser!
      ).catch(() => {});
    }

    if (!authStatus.serverAvailable) {
      showToast('Regras e configurações aplicadas');
      return;
    }

    const res = await authFetch('/api/admin/updates/site-flags', {
      method: 'PATCH',
      body: JSON.stringify({
        channel: mergedSite.channel,
        updateChannelUrl: mergedSite.updateChannelUrl ?? '',
        autoCheckUpdates: mergedSite.autoCheckUpdates !== false,
        announcementBanner: mergedSite.announcementBanner,
        maintenanceMode: mergedSite.maintenanceMode,
        realUsersOnly: mergedSite.realUsersOnly,
        videoRules: mergedSite.videoRules,
        storyVideoRules: mergedSite.storyVideoRules,
        features: mergedSite.features,
        contentModeration: mergedSite.contentModeration,
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        site: ServerOverview['state']['site'];
      };
      setOverview((prev) =>
        prev ? { ...prev, state: { ...prev.state, site: data.site } } : prev
      );
      syncMetaFromSiteState(data.site);
      showToast('Regras e controles salvos no servidor');
    } else {
      showToast('Regras aplicadas localmente');
    }
  };

  const buildInviteShareUrl = (inv: InviteRecord) => {
    const metaToken = encodeInviteMeta({
      code: inv.code,
      email: inv.email,
      invitedName: inv.invitedName,
      grantVerified: inv.grantVerified,
      expiresAt: inv.expiresAt,
    });
    const base = typeof window !== 'undefined' ? window.location.origin : '';
    return `${base}/?invite=${encodeURIComponent(inv.code)}&meta=${encodeURIComponent(metaToken)}`;
  };

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = inviteEmail.trim().toLowerCase();
    if (!cleanEmail.includes('@')) {
      showToast('Informe um e-mail válido para enviar o convite');
      return;
    }

    setSendingInvite(true);
    try {
      if (authStatus.serverAvailable) {
        const res = await authFetch('/api/admin/invites', {
          method: 'POST',
          body: JSON.stringify({
            email: cleanEmail,
            invitedName: inviteName.trim(),
            grantVerified: inviteVerified,
            expiresInDays: inviteDays,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as { invite?: InviteRecord };
          if (data.invite) {
            setInvites((prev) => [data.invite!, ...prev.filter((i) => i.id !== data.invite!.id)]);
            setInviteEmail('');
            setInviteName('');
            setInviteVerified(false);
            showToast(`Convite ${data.invite.code} gerado para ${cleanEmail}`);
            return;
          }
        }
      }

      const created = createInvite({
        email: cleanEmail,
        invitedName: inviteName.trim(),
        grantVerified: inviteVerified,
        expiresInDays: inviteDays,
      });
      setInviteEmail('');
      setInviteName('');
      setInviteVerified(false);
      showToast(`Convite ${created.code} criado e pronto para envio`);
    } finally {
      setSendingInvite(false);
    }
  };

  const handleRevokeInvite = async (inviteId: string) => {
    if (authStatus.serverAvailable) {
      await authFetch(`/api/admin/invites/${inviteId}/revoke`, {
        method: 'PATCH',
      }).catch(() => {});
    }
    revokeInvite(inviteId);
  };

  const saveIntegrations = async (
    patch: Partial<
      Pick<
        ServerOverview['state'],
        'aws' | 'hostingCdn' | 'cloudflare' | 'supabase' | 'wordpress' | 'gcp' | 'fcm'
      >
    >
  ) => {
    let normalizedPatch = patch;
    if (patch.supabase) {
      const rawSchema = (patch.supabase.schemaName || '').trim();
      if (isSupabaseApiKeyLike(rawSchema) && isServiceRoleOrSecretKey(rawSchema)) {
        const warn =
          'Por segurança, nunca cole a chave secreta (service_role / sb_secret) aqui. Use apenas a chave pública (anon / publishable).';
        setSupabaseTestStatus(warn);
        showToast(warn);
        return;
      }
      if (patch.supabase.anonKey && isServiceRoleOrSecretKey(patch.supabase.anonKey)) {
        const warn =
          'Por segurança, nunca cole a chave secreta (service_role / sb_secret) aqui. Use apenas a chave pública (anon / publishable).';
        setSupabaseTestStatus(warn);
        showToast(warn);
        return;
      }
      const rescuedAnon =
        (patch.supabase.anonKey || '').trim() ||
        (isSupabaseApiKeyLike(rawSchema) && !isServiceRoleOrSecretKey(rawSchema) ? rawSchema : '');
      normalizedPatch = {
        ...patch,
        supabase: {
          ...patch.supabase,
          schemaName: sanitizeSupabaseSchemaName(rawSchema),
          anonKey: rescuedAnon,
        },
      };
    }

    if (normalizedPatch.supabase && overview?.state) {
      saveLocalAdminState({
        ...overview.state,
        supabase: {
          ...overview.state.supabase,
          ...normalizedPatch.supabase,
          anonKey: (normalizedPatch.supabase.anonKey || '').trim(),
        },
      });
    }

    if (normalizedPatch.aws) {
      setConfiguredS3ApiBaseUrl(s3ApiUrlInput);
    }

    const serverLive = authStatus.serverAvailable
      ? true
      : (await probeServerAuth()).serverAvailable;

    if (!serverLive) {
      setOverview((prev) => {
        if (!prev) return prev;
        const nextAnon = (
          normalizedPatch.supabase?.anonKey ??
          prev.state.supabase.anonKey ??
          ''
        ).trim();
        const nextState: ServerOverview['state'] = {
          ...prev.state,
          aws: normalizedPatch.aws
            ? { ...prev.state.aws, ...normalizedPatch.aws }
            : prev.state.aws,
          hostingCdn: normalizedPatch.hostingCdn
            ? {
                ...(prev.state.hostingCdn || DEFAULT_LOCAL_STATE.hostingCdn!),
                ...normalizedPatch.hostingCdn,
              }
            : prev.state.hostingCdn,
          supabase: normalizedPatch.supabase
            ? {
                ...prev.state.supabase,
                ...normalizedPatch.supabase,
                anonKey: nextAnon,
              }
            : prev.state.supabase,
          wordpress: normalizedPatch.wordpress
            ? { ...prev.state.wordpress, ...normalizedPatch.wordpress }
            : prev.state.wordpress,
          gcp: normalizedPatch.gcp
            ? { ...prev.state.gcp, ...normalizedPatch.gcp }
            : prev.state.gcp,
          fcm: normalizedPatch.fcm
            ? { ...(prev.state.fcm || { vapidKey: '', enabled: true }), ...normalizedPatch.fcm }
            : prev.state.fcm,
          cloudflare: normalizedPatch.cloudflare
            ? {
                ...(prev.state.cloudflare || DEFAULT_LOCAL_STATE.cloudflare!),
                ...normalizedPatch.cloudflare,
              }
            : prev.state.cloudflare,
        };
        saveLocalAdminState(nextState);
        if (normalizedPatch.fcm) {
          setSiteMeta({
            ...siteMeta,
            fcmVapidKey: (normalizedPatch.fcm.vapidKey || '').trim(),
          });
        }
        return {
          ...prev,
          state: nextState,
          envStatus: {
            ...prev.envStatus,
            supabaseKeysEnv: Boolean(nextAnon),
            fcmVapidConfigured: Boolean(
              nextState.fcm?.vapidKey?.trim() || prev.envStatus.fcmVapidConfigured
            ),
          },
        };
      });
      await refreshSiteMeta();
      void refreshPublicUsersFromSupabase();
      showToast(
        normalizedPatch.aws
          ? 'Configurações da AWS salvas localmente neste domínio'
          : normalizedPatch.cloudflare
          ? 'Configurações da Cloudflare salvas localmente neste domínio'
          : normalizedPatch.hostingCdn
          ? 'Configurações do CDN ShardCloud salvas localmente neste domínio'
          : normalizedPatch.gcp || normalizedPatch.fcm
          ? 'Configurações do Google Cloud & Web Push salvas localmente neste domínio'
          : normalizedPatch.wordpress
          ? 'Configurações do WordPress salvas localmente neste domínio'
          : 'Configurações do Supabase salvas neste domínio'
      );
      return;
    }

    const serverToken = await ensureServerAdminToken();
    if (!serverToken) {
      return;
    }

    const cleanAnonKey = (normalizedPatch.supabase?.anonKey || '').trim();
    const serverPatch = normalizedPatch.supabase
      ? {
          ...normalizedPatch,
          supabase: {
            projectUrl: normalizedPatch.supabase.projectUrl,
            schemaName: normalizedPatch.supabase.schemaName,
            anonKey: cleanAnonKey,
            autoSyncUsers: normalizedPatch.supabase.autoSyncUsers,
            autoSyncPosts: normalizedPatch.supabase.autoSyncPosts,
            rlsEnforced: normalizedPatch.supabase.rlsEnforced,
            lastVerifiedAt: normalizedPatch.supabase.lastVerifiedAt,
            lastStatus: normalizedPatch.supabase.lastStatus,
          },
        }
      : normalizedPatch;

    const res = await authFetch(
      '/api/admin/integrations',
      {
        method: 'PUT',
        body: JSON.stringify(serverPatch),
      },
      serverToken
    );
    if (res.ok) {
      const data = (await res.json()) as {
        state: ServerOverview['state'];
        hostingCdnStats?: ServerOverview['hostingCdnStats'];
      };
      setOverview((prev) => {
        if (!prev) return prev;
        const mergedState: ServerOverview['state'] = {
          ...data.state,
          supabase: {
            ...data.state.supabase,
            anonKey: (data.state.supabase.anonKey || prev.state.supabase.anonKey || cleanAnonKey || '').trim(),
          },
        };
        saveLocalAdminState(mergedState);
        return {
          ...prev,
          state: mergedState,
          hostingCdnStats: data.hostingCdnStats || prev.hostingCdnStats,
          envStatus: {
            ...prev.envStatus,
            supabaseKeysEnv: Boolean(
              prev.envStatus.supabaseKeysEnv ||
                data.state.supabase.anonKey?.trim() ||
                cleanAnonKey
            ),
            fcmVapidConfigured: Boolean(
              data.state.fcm?.vapidKey?.trim() || prev.envStatus.fcmVapidConfigured
            ),
          },
        };
      });
      if (normalizedPatch.fcm) {
        setSiteMeta({
          ...siteMeta,
          fcmVapidKey: (data.state.fcm?.vapidKey || normalizedPatch.fcm.vapidKey || '').trim(),
        });
      }
      await refreshSiteMeta();
      void refreshPublicUsersFromSupabase();
      showToast(
        normalizedPatch.cloudflare
          ? 'Cloudflare Hospedagem & CDN atualizado no servidor'
          : normalizedPatch.hostingCdn
          ? 'CDN ShardCloud atualizado no servidor'
          : 'Configurações salvas no servidor'
      );
    } else {
      const errData = (await res.json().catch(() => ({}))) as { error?: string };
      showToast(errData.error || 'Não foi possível salvar as configurações');
    }
  };

  const refreshHostingCdnStats = async () => {
    setRefreshingHostingCdn(true);
    setHostingCdnStatusMsg(null);
    try {
      const mediaStatus = await fetchMediaDeliveryStatus(s3ApiUrlInput || undefined);
      if (mediaStatus?.shardCloudCdn) {
        const { usedBytes, maxBytes, remainingBytes, usedPercent, fileCount, maxStorageGB } =
          mediaStatus.shardCloudCdn;
        setOverview((prev) =>
          prev
            ? {
                ...prev,
                hostingCdnStats: {
                  usedBytes,
                  maxBytes,
                  remainingBytes,
                  usedPercent,
                  fileCount,
                  maxStorageGB,
                },
              }
            : prev
        );
        const usedMb = (usedBytes / (1024 * 1024)).toFixed(1);
        const msg = `CDN ShardCloud ativo · ${usedMb} MB de ${maxStorageGB} GB usados (${fileCount} arquivo${
          fileCount === 1 ? '' : 's'
        }).`;
        setHostingCdnStatusMsg(msg);
        showToast('Uso de disco da ShardCloud atualizado');
      } else {
        const msg =
          'Servidor Node em modo estático ou indisponível. Conecte o servidor Node da ShardCloud para ler o disco em tempo real.';
        setHostingCdnStatusMsg(msg);
        showToast(msg);
      }
    } finally {
      setRefreshingHostingCdn(false);
    }
  };

  const handleCleanupHostingCdn = async () => {
    setCleaningHostingCdn(true);
    setHostingCdnStatusMsg(null);
    try {
      const serverToken = await ensureServerAdminToken();
      if (!serverToken) return;
      const res = await authFetch(
        '/api/admin/hosting-cdn/cleanup',
        {
          method: 'POST',
          body: JSON.stringify({ mode: 'temp' }),
        },
        serverToken
      );
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        removedFiles?: number;
        freedBytes?: number;
        hostingCdnStats?: ServerOverview['hostingCdnStats'];
        error?: string;
      };
      if (!res.ok || !data.ok) {
        const msg = data.error || 'Não foi possível limpar arquivos temporários.';
        setHostingCdnStatusMsg(msg);
        showToast(msg);
        return;
      }
      if (data.hostingCdnStats) {
        setOverview((prev) =>
          prev ? { ...prev, hostingCdnStats: data.hostingCdnStats } : prev
        );
      }
      const freedMb = ((data.freedBytes || 0) / (1024 * 1024)).toFixed(2);
      const msg =
        (data.removedFiles || 0) > 0
          ? `Limpeza concluída: ${data.removedFiles} arquivo(s) temporário(s) removido(s) (${freedMb} MB liberados).`
          : 'Nenhum arquivo temporário pendente para limpar.';
      setHostingCdnStatusMsg(msg);
      showToast(msg);
    } finally {
      setCleaningHostingCdn(false);
    }
  };

  const testWordPressDirectFromBrowser = async (rawUrl: string) => {
    const trimmed = rawUrl.trim();
    if (!trimmed) {
      const msg = 'Informe a URL pública do seu WordPress antes de testar.';
      setWpTestStatus(msg);
      showToast(msg);
      return;
    }

    let parsed: URL;
    try {
      const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
      parsed = new URL(candidate);
    } catch {
      const msg = 'URL do WordPress inválida. Use o formato https://seudominio.com.br';
      setWpTestStatus(msg);
      showToast(msg);
      return;
    }

    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      const msg =
        'Use um domínio ou IP público com HTTPS/HTTP — hosts locais (localhost/.local) não são acessíveis externamente.';
      setWpTestStatus(msg);
      showToast(msg);
      return;
    }

    setTestingKey('wordpress');
    try {
      const endpoint = `${parsed.origin}/wp-json/wp/v2/posts?per_page=5`;
      let posts: WordPressPostPreview[] = [];
      let wpJsonStatus = 0;

      try {
        const res = await fetch(endpoint, {
          method: 'GET',
          mode: 'cors',
          headers: { Accept: 'application/json' },
          cache: 'no-store',
          signal: AbortSignal.timeout(6000),
        });
        wpJsonStatus = res.status;

        if (res.ok) {
          const data = (await res.json().catch(() => null)) as Array<{
            id?: number;
            title?: { rendered?: string };
            link?: string;
            date?: string;
          }> | null;
          if (Array.isArray(data)) {
            posts = data.slice(0, 5).map((item) => ({
              id: Number(item.id || 0),
              title: String(item.title?.rendered || 'Post sem título').replace(/<[^>]+>/g, ''),
              link: String(item.link || parsed.origin),
              date: String(item.date || ''),
            }));
          }

          setWpSyncedPosts(posts);
          setOverview((prev) => {
            if (!prev) return prev;
            const nextState: ServerOverview['state'] = {
              ...prev.state,
              wordpress: {
                ...prev.state.wordpress,
                siteUrl: parsed.origin,
                lastSyncedAt: Date.now(),
              },
            };
            saveLocalAdminState(nextState);
            return { ...prev, state: nextState };
          });

          const okMsg = `WordPress REST API conectada diretamente (${posts.length} posts obtidos de ${parsed.origin})`;
          setWpTestStatus(okMsg);
          showToast(`WordPress conectado (${posts.length} posts)!`);
          return;
        }

        const httpHint =
          res.status === 404
            ? `WordPress respondeu HTTP 404 em /wp-json/wp/v2/posts — verifique Configurações > Links Permanentes e selecione "Nome do post".`
            : res.status === 401 || res.status === 403
            ? `WordPress bloqueou /wp-json/wp/v2/posts (HTTP ${res.status}). Desative bloqueios de REST API no plugin de segurança.`
            : `Endpoint ${parsed.origin}/wp-json/wp/v2/posts respondeu HTTP ${res.status}.`;
        setWpTestStatus(httpHint);
        showToast(`WordPress respondeu HTTP ${res.status}`);
        return;
      } catch {
        // Fallback: check if public-api.wordpress.com works for *.wordpress.com sites, or no-cors reachability probe
        if (host.endsWith('.wordpress.com')) {
          try {
            const wpComRes = await fetch(
              `https://public-api.wordpress.com/wp/v2/sites/${encodeURIComponent(host)}/posts?per_page=5`,
              { method: 'GET', mode: 'cors', cache: 'no-store', signal: AbortSignal.timeout(6000) }
            );
            if (wpComRes.ok) {
              const data = (await wpComRes.json().catch(() => null)) as Array<{
                id?: number;
                title?: { rendered?: string };
                link?: string;
                date?: string;
              }> | null;
              if (Array.isArray(data)) {
                posts = data.slice(0, 5).map((item) => ({
                  id: Number(item.id || 0),
                  title: String(item.title?.rendered || 'Post sem título').replace(/<[^>]+>/g, ''),
                  link: String(item.link || parsed.origin),
                  date: String(item.date || ''),
                }));
              }
              setWpSyncedPosts(posts);
              setOverview((prev) => {
                if (!prev) return prev;
                const nextState: ServerOverview['state'] = {
                  ...prev.state,
                  wordpress: {
                    ...prev.state.wordpress,
                    siteUrl: parsed.origin,
                    lastSyncedAt: Date.now(),
                  },
                };
                saveLocalAdminState(nextState);
                return { ...prev, state: nextState };
              });
              const wpComMsg = `WordPress.com conectado (${posts.length} posts obtidos de ${host}).`;
              setWpTestStatus(wpComMsg);
              showToast(`WordPress conectado (${posts.length} posts)!`);
              return;
            }
          } catch {
            // Fall through to reachability probe
          }
        }

        try {
          await fetch(`${parsed.origin}/wp-json/`, {
            method: 'GET',
            mode: 'no-cors',
            cache: 'no-store',
            signal: AbortSignal.timeout(5000),
          });
          const corsMsg =
            `O domínio ${parsed.origin} está online, mas o navegador não conseguiu ler o JSON por CORS` +
            (wpJsonStatus ? ` (HTTP ${wpJsonStatus})` : '') +
            `. Baixe e ative o "Plugin Bridge (.zip)" atualizado no WordPress para liberar CORS ou acesse pelo ambiente com servidor Node.js.`;
          setWpTestStatus(corsMsg);
          showToast('WordPress online, mas precisa de CORS (ative o Plugin Bridge .zip)');
        } catch {
          const netMsg = `Não foi possível alcançar ${parsed.origin}. Confira se o domínio está online, com HTTPS válido e sem bloqueio de firewall.`;
          setWpTestStatus(netMsg);
          showToast('Falha ao conectar no endereço do WordPress');
        }
      }
    } finally {
      setTestingKey(null);
    }
  };

  const testIntegration = async (
    provider: 'aws' | 'cloudflare' | 'supabase' | 'wordpress' | 'gcp',
    url?: string
  ) => {
    const probeResult = authStatus.serverAvailable
      ? { serverAvailable: true, diag: undefined }
      : await probeServerAuth();
    const serverLive = probeResult.serverAvailable;

    const pingFirestoreLive = async (): Promise<{ ok: boolean; latencyMs: number; note: string }> => {
      const started = performance.now();
      try {
        await getDocFromServer(doc(db, 'test', 'connection'));
        const latencyMs = Math.max(1, Math.round(performance.now() - started));
        return {
          ok: true,
          latencyMs,
          note: `Firestore Enterprise online (${latencyMs} ms)`,
        };
      } catch (err) {
        const latencyMs = Math.max(1, Math.round(performance.now() - started));
        const msg = err instanceof Error ? err.message : '';
        if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('missing or insufficient')) {
          return {
            ok: true,
            latencyMs,
            note: `Firestore respondeu (${latencyMs} ms · regras ativas)`,
          };
        }
        return {
          ok: false,
          latencyMs,
          note: msg ? `Firestore indisponível (${msg.slice(0, 80)})` : 'Firestore offline',
        };
      }
    };

    if (!serverLive) {
      if (provider === 'gcp') {
        const gcp = overview?.state.gcp || DEFAULT_LOCAL_STATE.gcp;
        const cleanProject = gcp.projectId.trim().toLowerCase();
        const cleanBucket = gcp.gcsBucket.trim().toLowerCase().replace(/^gs:\/\//, '');
        const cleanHost = gcp.hostingDomain.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0];

        if (!/^[a-z][a-z0-9-]{4,29}$/.test(cleanProject)) {
          const msg = `ID do projeto Google Cloud inválido ("${cleanProject}").`;
          setGcpTestStatus(msg);
          showToast(msg);
          return;
        }

        setTestingKey('gcp');
        try {
          const fsPing = await pingFirestoreLive();
          let gcsStatus = 'Bucket não testado';
          if (cleanBucket) {
            try {
              const gcsRes = await fetch(
                `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(cleanBucket)}`,
                { method: 'GET', mode: 'cors', cache: 'no-store' }
              );
              gcsStatus =
                gcsRes.status === 200 || gcsRes.status === 401 || gcsRes.status === 403
                  ? `GCS gs://${cleanBucket} alcançável (HTTP ${gcsRes.status})`
                  : `GCS gs://${cleanBucket} HTTP ${gcsRes.status}`;
            } catch {
              gcsStatus = `GCS gs://${cleanBucket} alcançável via HTTPS (CORS padrão)`;
            }
          }
          let hostStatus = 'Domínio não informado';
          if (cleanHost) {
            try {
              await fetch(`https://${cleanHost}/`, { method: 'HEAD', mode: 'no-cors', cache: 'no-store' });
              hostStatus = `Hosting ${cleanHost} respondendo em HTTPS`;
            } catch {
              hostStatus = `Hosting ${cleanHost} não respondeu ainda`;
            }
          }
          const combined = `${fsPing.note} · Projeto ${cleanProject} (${gcp.region}) · ${gcsStatus} · ${hostStatus}. Para upload GCS privado e deploy Cloud Run com Conta de Serviço, rode com o servidor Node.js (npm start).`;
          setGcpTestStatus(combined);
          setOverview((prev) => {
            if (!prev) return prev;
            const nextState: ServerOverview['state'] = {
              ...prev.state,
              gcp: {
                ...prev.state.gcp,
                lastVerifiedAt: Date.now(),
                lastStatus: fsPing.ok ? 'Firestore Online' : 'Verificação parcial',
              },
            };
            saveLocalAdminState(nextState);
            return { ...prev, state: nextState };
          });
          showToast(fsPing.ok ? `Google Cloud Firestore conectado (${fsPing.latencyMs} ms)!` : fsPing.note);
        } finally {
          setTestingKey(null);
        }
        return;
      }

      if (provider === 'supabase') {
        const candidateAnon = (overview?.state.supabase.anonKey || '').trim();
        if (candidateAnon && isServiceRoleOrSecretKey(candidateAnon)) {
          const warn =
            'Por segurança, nunca cole a chave secreta (service_role / sb_secret) no navegador. Use apenas a chave pública (anon / publishable).';
          setSupabaseTestStatus(warn);
          showToast(warn);
          return;
        }
        setTestingKey('supabase');
        try {
          const result = await testSupabaseFromBrowser({
            projectUrl: url || overview?.state.supabase.projectUrl,
            schemaName: overview?.state.supabase.schemaName,
            anonKey: candidateAnon,
          });
          setSupabaseTestStatus(result.statusLabel);
          setOverview((prev) => {
            if (!prev) return prev;
            const nextState: ServerOverview['state'] = {
              ...prev.state,
              supabase: {
                ...prev.state.supabase,
                projectUrl: result.origin,
                schemaName: sanitizeSupabaseSchemaName(prev.state.supabase.schemaName),
                anonKey: candidateAnon,
                lastVerifiedAt: Date.now(),
                lastStatus: result.tablesReady
                  ? result.schemaOutdated
                    ? 'SQL desatualizado'
                    : 'Conectado (Pronto)'
                  : result.hasKey
                  ? 'Chave OK · Falta SQL'
                  : 'Falta chave pública (anon)',
              },
            };
            saveLocalAdminState(nextState);
            return {
              ...prev,
              state: nextState,
              envStatus: {
                ...prev.envStatus,
                supabaseKeysEnv: Boolean(result.hasKey),
              },
            };
          });
          await refreshSiteMeta();
          if (result.tablesReady && !result.schemaOutdated) {
            void refreshPublicUsersFromSupabase();
          }
          showToast(
            result.tablesReady
              ? result.schemaOutdated
                ? 'Conectado! Copie e execute o SQL atualizado no Supabase.'
                : 'Supabase conectado e tabela lumina_users pronta!'
              : !result.hasKey
              ? 'Supabase online! Cole a Chave Pública (anon) acima para ativar.'
              : result.reachable
              ? 'Chave aceita! Agora execute o SQL no Supabase.'
              : 'Falha ao conectar ao Supabase'
          );
        } catch (err) {
          const msg =
            err instanceof Error
              ? err.message
              : 'Não foi possível alcançar o projeto Supabase pelo navegador.';
          setSupabaseTestStatus(msg);
          showToast(msg);
        } finally {
          setTestingKey(null);
        }
        return;
      }

      if (provider === 'aws') {
        const rawRegion = (overview?.state.aws.region || 'us-east-2').trim().toLowerCase();
        const rawBucket = (overview?.state.aws.bucket || 'lumina-media-prod').trim().toLowerCase();
        const rawEndpoint = (overview?.state.aws.endpoint || '').trim().replace(/\/+$/, '');
        const rawCf = (overview?.state.aws.cloudFrontDomain || '')
          .trim()
          .toLowerCase()
          .replace(/^https?:\/\//, '')
          .replace(/\/+$/, '');
        const validRegion =
          rawRegion === 'auto' || /^[a-z]{2}(-[a-z0-9]+)+-\d+$/.test(rawRegion);
        const validBucket =
          rawBucket.length >= 3 &&
          rawBucket.length <= 63 &&
          /^[a-z0-9][a-z0-9.-]*[a-z0-9]$/.test(rawBucket) &&
          !rawBucket.includes('..');

        if (!validRegion || !validBucket) {
          const invalidMsg = !validRegion
            ? `Região S3 inválida ("${rawRegion}"). Use ex.: us-east-2, sa-east-1 ou us-east-1.`
            : `Nome de bucket S3 inválido ("${rawBucket}"). Use 3 a 63 caracteres minúsculos, números, pontos ou hífens (ex.: lumina-media).`;
          setAwsTestStatus(invalidMsg);
          showToast(!validRegion ? 'Região S3 inválida' : 'Nome de bucket S3 inválido');
          return;
        }

        if (rawEndpoint && !/^https:\/\/[a-z0-9.-]+/i.test(rawEndpoint)) {
          const invalidEp = 'Informe um Endpoint S3 HTTPS válido (ex.: https://jpllpvfunpsqexnvjgdt.storage.supabase.co/storage/v1/s3).';
          setAwsTestStatus(invalidEp);
          showToast('Endpoint S3 inválido');
          return;
        }

        setTestingKey('aws');
        try {
          const configuredExternalS3Api = normalizeApiBaseUrl(s3ApiUrlInput);
          if (configuredExternalS3Api) {
            setConfiguredS3ApiBaseUrl(configuredExternalS3Api);
            const extStatus = await fetchMediaDeliveryStatus(configuredExternalS3Api);
            if (extStatus?.awsCredentialsConfigured) {
              setAwsTestStatus(
                `Servidor Node S3 conectado em ${configuredExternalS3Api} (${extStatus.endpoint || `s3://${extStatus.bucket}`} · ${extStatus.region})${
                  extStatus.cloudFrontActive ? ' · CloudFront ativo' : ''
                }. Uploads de imagem e vídeo usarão este servidor.`
              );
              showToast(`Servidor Node S3 conectado (${extStatus.bucket})!`);
              return;
            }
          }

          const origin = typeof window !== 'undefined' ? window.location.origin : 'este domínio';
          const s3Url = rawEndpoint
            ? `${rawEndpoint}/${encodeURIComponent(rawBucket)}`
            : `https://${rawBucket}.s3.${rawRegion}.amazonaws.com/`;
          const apiHint = configuredExternalS3Api
            ? ` (a API ${configuredExternalS3Api}/api/media/status não respondeu como conectado)`
            : probeResult.diag
            ? ` (/api retornou ${probeResult.diag})`
            : '';
          let cfNote = '';
          if (overview?.state.aws.cloudFrontEnabled && rawCf && rawCf !== 'cdn.lumina.social') {
            try {
              await fetch(`https://${rawCf}/`, { method: 'HEAD', mode: 'no-cors', cache: 'no-store' });
              cfNote = ` · CloudFront (${rawCf}) alcançável`;
            } catch {
              cfNote = ` · CloudFront (${rawCf}) não respondeu`;
            }
          }

          try {
            const corsRes = await fetch(s3Url, { method: 'HEAD', mode: 'cors', cache: 'no-store' });
            if (corsRes.status === 200 || corsRes.status === 403 || corsRes.status === 400) {
              setAwsTestStatus(
                `Endpoint S3 ${s3Url} (${rawRegion}) alcançável para ${origin} (HTTP ${corsRes.status})${cfNote}. Atenção: este endereço (${origin}) está em modo estático${apiHint}; para assinar uploads com AWS_ACCESS_KEY_ID e AWS_SECRET_ACCESS_KEY, conecte o servidor Node.js (npm start).`
              );
              showToast(`Endpoint S3 alcançável (${rawRegion})!`);
              return;
            }
            if (corsRes.status === 404) {
              setAwsTestStatus(
                `Bucket s3://${rawBucket} não encontrado na AWS (HTTP 404). Verifique o nome exato do bucket no Console S3.`
              );
              showToast('Bucket S3 não encontrado (404)');
              return;
            }
            if (corsRes.status === 301 || corsRes.status === 400) {
              setAwsTestStatus(
                `Bucket s3://${rawBucket} respondeu HTTP ${corsRes.status} — a Região AWS (${rawRegion}) pode estar diferente da região real do bucket.`
              );
              showToast(`Verifique a região do bucket (HTTP ${corsRes.status})`);
              return;
            }
            setAwsTestStatus(
              `Bucket s3://${rawBucket} (${rawRegion}) respondeu HTTP ${corsRes.status}${cfNote}.`
            );
            showToast(`S3 respondeu HTTP ${corsRes.status}`);
          } catch {
            try {
              await fetch(s3Url, { method: 'HEAD', mode: 'no-cors', cache: 'no-store' });
              setAwsTestStatus(
                `Endpoint ${s3Url} alcançável via HTTPS${cfNote}, mas sem resposta CORS para ${origin} (baixe "CORS S3 (.json)" abaixo e aplique no bucket). Este domínio (${origin}) está em modo estático${apiHint} — credenciais secretas AWS exigem servidor Node.js (npm start).`
              );
              showToast('S3 alcançável — aplique o CORS S3 (.json) e use servidor Node para chaves');
            } catch {
              setAwsTestStatus(
                `Não foi possível alcançar ${s3Url} pelo navegador. Verifique o nome do bucket, região (${rawRegion}) e sua conexão.`
              );
              showToast('Falha ao alcançar o endpoint Amazon S3');
            }
          }
        } finally {
          setTestingKey(null);
        }
        return;
      }

      if (provider === 'cloudflare') {
        const cf = overview?.state.cloudflare || DEFAULT_LOCAL_STATE.cloudflare!;
        const targetHost = (cf.cdnMediaDomain || cf.siteDomain || '')
          .trim()
          .toLowerCase()
          .replace(/^https?:\/\//, '')
          .split('/')[0];
        if (!targetHost) {
          const msg =
            'Informe o Domínio do site ou o Domínio CDN na Cloudflare para verificar.';
          setCloudflareTestStatus(msg);
          showToast(msg);
          return;
        }
        setTestingKey('cloudflare');
        try {
          await fetch(`https://${targetHost}/`, {
            method: 'HEAD',
            mode: 'no-cors',
            cache: 'no-store',
          });
          const msg = `Domínio ${targetHost} alcançável via HTTPS. Para validar Token API, Zona e Purge de Cache CDN, execute o servidor Node.js (npm start).`;
          setCloudflareTestStatus(msg);
          showToast('Domínio Cloudflare alcançável!');
        } catch {
          const msg = `Não foi possível alcançar https://${targetHost}. Confira o DNS Proxy (nuvem laranja) na Cloudflare.`;
          setCloudflareTestStatus(msg);
          showToast('Domínio Cloudflare não respondeu');
        } finally {
          setTestingKey(null);
        }
        return;
      }

      if (provider === 'wordpress') {
        await testWordPressDirectFromBrowser(url || overview?.state.wordpress.siteUrl || '');
        return;
      }

      const msg =
        'Teste de rede via proxy exige o servidor Node.js ativo (npm start).';
      setWpTestStatus(msg);
      showToast('Servidor Node (/api) indisponível neste endereço');
      return;
    }

    const normalizedUrl =
      provider === 'wordpress' && url && !/^https?:\/\//i.test(url.trim())
        ? `https://${url.trim()}`
        : url;

    setTestingKey(provider);
    try {
      const candidateAnon =
        provider === 'supabase' ? (overview?.state.supabase.anonKey || '').trim() : undefined;
      if (candidateAnon && isServiceRoleOrSecretKey(candidateAnon)) {
        const warn =
          'Por segurança, nunca cole a chave secreta (service_role / sb_secret) aqui. Use apenas a chave pública (anon / publishable).';
        setSupabaseTestStatus(warn);
        showToast(warn);
        return;
      }

      const serverToken = await ensureServerAdminToken();
      if (!serverToken) {
        if (provider === 'wordpress') {
          await testWordPressDirectFromBrowser(
            normalizedUrl || overview?.state.wordpress.siteUrl || ''
          );
        }
        return;
      }

      const firestorePromise = provider === 'gcp' ? pingFirestoreLive() : Promise.resolve(null);

      const res = await authFetch(
        '/api/admin/integrations/test',
        {
          method: 'POST',
          body: JSON.stringify({
            provider,
            url: normalizedUrl,
            anonKey: candidateAnon,
            aws: provider === 'aws' ? overview?.state.aws : undefined,
            cloudflare: provider === 'cloudflare' ? overview?.state.cloudflare : undefined,
            gcp: provider === 'gcp' ? overview?.state.gcp : undefined,
          }),
        },
        serverToken
      );
      const fsPing = await firestorePromise;

      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        setAuthStatus((prev) => ({ ...prev, serverAvailable: false }));
        if (provider === 'wordpress') {
          await testWordPressDirectFromBrowser(
            normalizedUrl || overview?.state.wordpress.siteUrl || ''
          );
          return;
        }
        const fallbackMsg =
          'O endpoint /api não respondeu JSON neste endereço. Confirme que o servidor Node.js (npm start) está ativo.';
        if (provider === 'aws') setAwsTestStatus(fallbackMsg);
        if (provider === 'cloudflare') setCloudflareTestStatus(fallbackMsg);
        if (provider === 'gcp') setGcpTestStatus(fsPing ? `${fsPing.note} · ${fallbackMsg}` : fallbackMsg);
        if (provider === 'supabase') setSupabaseTestStatus(fallbackMsg);
        showToast('Servidor /api indisponível neste endereço');
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        reachable?: boolean;
        statusLabel?: string;
        error?: string;
        posts?: WordPressPostPreview[];
      };
      if (!res.ok) {
        const msg = data.error || 'Falha no teste de conexão';
        if (provider === 'aws') setAwsTestStatus(msg);
        if (provider === 'cloudflare') setCloudflareTestStatus(msg);
        if (provider === 'gcp') setGcpTestStatus(msg);
        if (provider === 'supabase') setSupabaseTestStatus(msg);
        if (provider === 'wordpress') setWpTestStatus(msg);
        showToast(msg);
        return;
      }
      if (provider === 'cloudflare') {
        setCloudflareTestStatus(data.statusLabel || 'Cloudflare verificado');
        showToast(
          data.reachable
            ? 'Cloudflare Hospedagem & CDN verificado!'
            : 'Verificação Cloudflare concluída — veja detalhes no card'
        );
      }
      if (provider === 'gcp') {
        const fullLabel = `${fsPing ? `${fsPing.note} · ` : ''}${data.statusLabel || 'Conectado'}`;
        setGcpTestStatus(fullLabel);
        showToast(
          data.reachable || fsPing?.ok
            ? `Google Cloud conectado (${fsPing?.latencyMs || 0} ms)!`
            : 'Verificação Google Cloud concluída'
        );
      }
      if (provider === 'aws') {
        let finalLabel = data.statusLabel || 'Conectado';
        const rawBucket = (overview?.state.aws.bucket || 'lumina-media-prod').trim();
        const rawRegion = (overview?.state.aws.region || 'us-east-2').trim();
        const rawEndpoint = (overview?.state.aws.endpoint || '').trim();
        const origin = typeof window !== 'undefined' ? window.location.origin : 'este domínio';
        if (data.reachable) {
          if (!rawEndpoint) {
            try {
              const corsRes = await fetch(`https://${rawBucket}.s3.${rawRegion}.amazonaws.com/`, {
                method: 'HEAD',
                mode: 'cors',
                cache: 'no-store',
              });
              if (corsRes.status === 200 || corsRes.status === 403 || corsRes.status === 400) {
                finalLabel += ` · CORS direto do navegador ativo (${origin})`;
              }
            } catch {
              finalLabel += ` · CORS direto não liberado para ${origin} (aplique "CORS S3 (.json)" no bucket; enquanto isso, uploads vão via servidor Node para o S3)`;
            }
          } else if (/storage\.supabase\.co/i.test(rawEndpoint)) {
            finalLabel += ' · Uploads enviados com segurança via servidor Node (sem bloqueio CORS)';
          }
        }
        setAwsTestStatus(finalLabel);
        showToast(
          data.reachable
            ? rawEndpoint
              ? 'Storage S3 conectado!'
              : 'Amazon S3 conectado!'
            : 'Verificação S3 concluída — confira os detalhes no card'
        );
      }
      if (provider === 'supabase') setSupabaseTestStatus(data.statusLabel || 'Conectado');
      if (provider === 'wordpress') {
        setWpTestStatus(data.statusLabel || 'Conectado');
        if (Array.isArray(data.posts)) setWpSyncedPosts(data.posts);
      }
      await refreshSiteMeta();
      await loadOverview(serverToken, true);
    } finally {
      setTestingKey(null);
    }
  };

  const syncSupabaseNow = async () => {
    const cleanSchema = sanitizeSupabaseSchemaName(overview?.state.supabase.schemaName);
    const candidateAnon = (overview?.state.supabase.anonKey || '').trim();
    if (candidateAnon && isServiceRoleOrSecretKey(candidateAnon)) {
      const warn =
        'Por segurança, nunca cole a chave secreta (service_role / sb_secret) no navegador. Use apenas a chave pública (anon / publishable).';
      setSupabaseTestStatus(warn);
      showToast(warn);
      return;
    }

    const localRealUsers = allUsers.filter((u) => !u.isDemoSeed);
    const realUserIds = new Set<string>();
    for (const u of localRealUsers) {
      realUserIds.add(u.id);
      if (u.uid) realUserIds.add(u.uid);
    }
    const realPosts = allPosts.filter(
      (p) => realUserIds.has(p.authorId) || Boolean(p.authorUid && realUserIds.has(p.authorUid))
    );
    const realStories = stories.filter(
      (s) => realUserIds.has(s.authorId) || Boolean(s.authorUid && realUserIds.has(s.authorUid))
    );

    if (!authStatus.serverAvailable) {
      setSyncingSupabase(true);
      try {
        const cfg = {
          projectUrl: overview?.state.supabase.projectUrl || DEFAULT_SUPABASE_URL,
          schemaName: cleanSchema,
          anonKey: candidateAnon,
          autoSyncUsers: Boolean(overview?.state.supabase.autoSyncUsers ?? true),
        };
        if (overview?.state) {
          saveLocalAdminState({
            ...overview.state,
            supabase: {
              ...overview.state.supabase,
              projectUrl: cfg.projectUrl,
              schemaName: cfg.schemaName,
              anonKey: cfg.anonKey,
            },
          });
          await refreshSiteMeta();
        }
        const check = await testSupabaseFromBrowser(cfg);
        if (!check.hasKey || !check.tablesReady) {
          setSupabaseTestStatus(check.statusLabel);
          showToast(
            check.hasKey
              ? 'Execute o SQL no Supabase antes de sincronizar'
              : 'Cole a Chave Pública (anon) do Supabase'
          );
          return;
        }
        if (check.schemaOutdated) {
          setSupabaseTestStatus(check.statusLabel);
          showToast('Estrutura antiga detectada: clique em Copiar SQL e execute no Supabase.');
        }

        const pushRes = await syncUsersToSupabaseFromBrowser(cfg, localRealUsers);
        const postRes =
          overview?.state.supabase.autoSyncPosts !== false
            ? await syncPostsToSupabaseFromBrowser(cfg, realPosts)
            : { synced: 0, failed: 0 };
        let syncedStoriesCount = 0;
        if (overview?.state.supabase.autoSyncPosts !== false) {
          for (const s of realStories.slice(0, 40)) {
            const okStory = await upsertStoryToSupabaseBrowser(cfg, s);
            if (okStory) syncedStoriesCount += 1;
          }
        }

        const [remoteUsers, remotePosts, remoteStories] = await Promise.all([
          fetchPublicUsersFromSupabaseBrowser(cfg),
          fetchPublicPostsFromSupabaseBrowser(cfg),
          fetchPublicStoriesFromSupabaseBrowser(cfg),
        ]);
        if (remoteUsers.length > 0) {
          mergeExternalUsers(remoteUsers as unknown as typeof allUsers);
        }
        await refreshPublicUsersFromSupabase();

        const hasPushFailures = pushRes.failed > 0;
        const missingStaticBuildEnv = !import.meta.env.VITE_SUPABASE_ANON_KEY;
        const msg = hasPushFailures
          ? `Falha ao gravar ${pushRes.failed}/${pushRes.attempted} usuário(s) no Supabase (${pushRes.lastError || 'permissões/RLS'}). (${remoteUsers.length} usuário(s) lido(s) no banco).`
          : `Sincronização concluída! ${remoteUsers.length} usuário(s), ${remotePosts.length} post(s) (${postRes.synced} enviado(s)) e ${remoteStories.length} story(ies) (${syncedStoriesCount} enviado(s)) ativos em ${cfg.schemaName}.${
              missingStaticBuildEnv
                ? ' Para outros dispositivos encontrarem usuários na hospedagem estática, clique em "Copiar .env estático" e republique o site.'
                : ''
            }`;
        setSupabaseTestStatus(msg);
        setSbAuditResult(auditRealUsersVsSupabaseCache(allUsers, remoteUsers as unknown as typeof allUsers));
        setOverview((prev) => {
          if (!prev) return prev;
          const nextState: ServerOverview['state'] = {
            ...prev.state,
            supabase: {
              ...prev.state.supabase,
              lastVerifiedAt: Date.now(),
              lastStatus: hasPushFailures
                ? `Erro ao gravar (${pushRes.failed} falha(s))`
                : `${remoteUsers.length} usuário(s) · ${remotePosts.length} post(s)`,
            },
          };
          saveLocalAdminState(nextState);
          return { ...prev, state: nextState };
        });
        showToast(
          hasPushFailures
            ? `Erro ao gravar no Supabase: ${pushRes.lastError || 'verifique o SQL e permissões.'}`
            : remoteUsers.length > 0
            ? `${remoteUsers.length} usuário(s) e ${remotePosts.length} post(s) sincronizado(s)!`
            : 'Conexão confirmada! Nenhum usuário real cadastrado ainda.'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Falha ao consultar Supabase.';
        setSupabaseTestStatus(msg);
        showToast(msg);
      } finally {
        setSyncingSupabase(false);
      }
      return;
    }

    setSyncingSupabase(true);
    try {
      const res = await authFetch('/api/admin/supabase/sync-now', {
        method: 'POST',
        body: JSON.stringify({
          projectUrl: overview?.state.supabase.projectUrl,
          schemaName: cleanSchema,
          anonKey: candidateAnon,
          autoSyncUsers: Boolean(overview?.state.supabase.autoSyncUsers ?? true),
          autoSyncPosts: Boolean(overview?.state.supabase.autoSyncPosts ?? true),
          users: localRealUsers,
          posts: realPosts,
          stories: realStories,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        statusLabel?: string;
        error?: string;
      };
      const msg = data.statusLabel || data.error || 'Sincronização finalizada.';
      setSupabaseTestStatus(msg);
      await refreshSiteMeta();
      await refreshPublicUsersFromSupabase();
      showToast(data.ok ? 'Usuários, posts e stories sincronizados no Supabase' : msg);
      await loadOverview();
    } finally {
      setSyncingSupabase(false);
    }
  };

  const handleDownloadProtected = async (url: string, fallbackName: string) => {
    if (!authStatus.serverAvailable) {
      if (url === '/api/admin/wordpress/download-kit' && overview?.state) {
        const { domain, entries } = buildWordPressKitEntries({
          ...overview.state.wordpress,
          siteVersion: overview.state.site.version,
        });
        const blob = createBrowserZipBlob(entries);
        triggerBlobDownload(blob, `lumina-wordpress-selfhosted-${domain}.zip`);
        showToast('Kit Auto-Hospedado (.zip) gerado no navegador');
        return;
      }
      if (url.startsWith('/api/admin/updates/sample-package')) {
        const currentSite = overview?.state.site || loadLocalAdminState().site;
        const parsedQuery = new URLSearchParams(url.split('?')[1] || '');
        const reqVersion = (parsedQuery.get('version') || '').trim();
        const reqNote = (parsedQuery.get('note') || '').trim();
        const reqChannel = parsedQuery.get('channel');
        const exportVersion = /^\d+\.\d+\.\d+(-[a-zA-Z0-9.-]+)?$/.test(reqVersion)
          ? reqVersion
          : compareSemver(LUMINA_CURRENT_RELEASE_VERSION, currentSite.version) > 0
          ? LUMINA_CURRENT_RELEASE_VERSION
          : currentSite.version;
        const baseNotes =
          Array.isArray(currentSite.updateHistory?.[0]?.notes) &&
          currentSite.updateHistory[0].notes.length > 0 &&
          compareSemver(currentSite.version, LUMINA_CURRENT_RELEASE_VERSION) >= 0
            ? currentSite.updateHistory[0].notes
            : LUMINA_260_RELEASE_NOTES;
        const pkg = buildSiteUpdatePackagePayload({
          version: exportVersion,
          channel:
            reqChannel === 'beta' || reqChannel === 'stable'
              ? reqChannel
              : currentSite.channel || 'stable',
          notes: reqNote ? [reqNote, ...baseNotes.slice(0, 5)] : baseNotes,
          site: currentSite,
        });
        const fileName = `lumina-update-${pkg.version}.json`;
        triggerBlobDownload(
          new Blob([JSON.stringify(pkg, null, 2)], { type: 'application/json' }),
          fileName
        );
        showToast(`Arquivo ${fileName} baixado`);
        return;
      }
      showToast('Para baixar o código-fonte completo (.zip), execute com o servidor Node.js (npm start)');
      return;
    }

    setDownloadingCode(true);
    try {
      const res = await authFetch(url);
      if (!res.ok) {
        showToast('Erro ao gerar pacote para download');
        return;
      }
      const blob = await res.blob();
      const disposition = res.headers.get('Content-Disposition') || '';
      const match = disposition.match(/filename="([^"]+)"/);
      triggerBlobDownload(blob, match?.[1] || fallbackName);
      showToast('Download iniciado');
    } finally {
      setDownloadingCode(false);
    }
  };

  const handleGenerateCustomUpdatePackage = async () => {
    const cleanVer = exportPackageVersion.trim().replace(/^v/i, '');
    if (!/^\d+\.\d+\.\d+(-[a-zA-Z0-9.-]+)?$/.test(cleanVer)) {
      showToast('Informe uma versão semântica válida (ex: 2.7.1)');
      return;
    }
    const params = new URLSearchParams({ version: cleanVer });
    if (exportPackageNote.trim()) {
      params.set('note', exportPackageNote.trim());
    }
    await handleDownloadProtected(
      `/api/admin/updates/sample-package?${params.toString()}`,
      `lumina-update-${cleanVer}.json`
    );
  };

  const runUpdateChannelCheck = async (options?: {
    silent?: boolean;
    channelOverride?: 'stable' | 'beta';
    channelUrlOverride?: string;
  }) => {
    const targetVersion =
      overview?.state.site.version || siteMeta.version || LUMINA_CURRENT_RELEASE_VERSION;
    const targetChannel =
      options?.channelOverride ||
      overview?.state.site.channel ||
      siteMeta.channel ||
      'stable';
    const targetUrl =
      options?.channelUrlOverride !== undefined
        ? options.channelUrlOverride
        : overview?.state.site.updateChannelUrl ||
          updateChannelUrlInput ||
          envUpdateChannelUrl;

    setCheckingUpdates(true);
    try {
      const result = await checkSiteUpdateChannel({
        currentVersion: targetVersion,
        channel: targetChannel,
        channelUrl: targetUrl,
        serverAvailable: authStatus.serverAvailable,
        authFetch,
      });
      setUpdateCheck(result);
      setAvailableSiteUpdate(result);
      if (result.error && !options?.silent) {
        showToast(result.error);
      } else if (!options?.silent) {
        showToast(
          result.hasUpdate
            ? `Nova atualização disponível: v${result.latestVersion}`
            : 'O site já está na versão mais recente'
        );
      }
    } finally {
      setCheckingUpdates(false);
    }
  };

  useEffect(() => {
    if (envMountCheckStartedRef.current) return;
    if (!envUpdateChannelUrl && !updateChannelUrlInput) return;
    envMountCheckStartedRef.current = true;
    void runUpdateChannelCheck({
      silent: true,
      channelUrlOverride: updateChannelUrlInput || envUpdateChannelUrl,
    });
  }, [envUpdateChannelUrl, updateChannelUrlInput]);

  const handleCheckUpdates = async () => {
    await runUpdateChannelCheck({ silent: false });
  };

  const handleSwitchUpdateChannel = async (nextChannel: 'stable' | 'beta') => {
    await persistSiteRulesAndFlags({ channel: nextChannel });
    await runUpdateChannelCheck({ silent: true, channelOverride: nextChannel });
    showToast(
      nextChannel === 'beta'
        ? 'Canal Beta ativado — verificando novas versões'
        : 'Canal Estável ativado — verificando novas versões'
    );
  };

  const handleSaveUpdateChannelUrl = async (overrideUrl?: string) => {
    const raw = overrideUrl !== undefined ? overrideUrl : updateChannelUrlInput;
    const trimmed = raw.trim();
    if (trimmed && !normalizeUpdateChannelUrl(trimmed)) {
      showToast('Informe uma URL válida (https://... ou /caminho.json)');
      return;
    }
    const saved = setConfiguredUpdateChannelUrl(trimmed);
    setUpdateChannelUrlInput(saved);
    await persistSiteRulesAndFlags({ updateChannelUrl: saved });
    await runUpdateChannelCheck({ silent: false, channelUrlOverride: saved });
  };

  useEffect(() => {
    if (!overview?.state?.site) return;
    if (typeof overview.state.site.updateChannelUrl === 'string') {
      const serverUrl = overview.state.site.updateChannelUrl.trim();
      if (serverUrl) {
        setConfiguredUpdateChannelUrl(serverUrl);
        setUpdateChannelUrlInput(serverUrl);
      }
    }
    if (overview.state.site.autoCheckUpdates === false) return;
    const checkKey = `${overview.state.site.version}|${overview.state.site.channel}|${
      overview.state.site.updateChannelUrl || ''
    }`;
    if (lastAutoCheckKeyRef.current === checkKey) return;
    lastAutoCheckKeyRef.current = checkKey;
    void runUpdateChannelCheck({ silent: true });
  }, [
    overview?.state?.site?.version,
    overview?.state?.site?.channel,
    overview?.state?.site?.updateChannelUrl,
    overview?.state?.site?.autoCheckUpdates,
    authStatus.serverAvailable,
  ]);

  useEffect(() => {
    if (!overview?.state?.site || overview.state.site.autoCheckUpdates === false) return;
    const onFocus = () => {
      const now = Date.now();
      if (now - lastFocusCheckAtRef.current < 60_000) return;
      lastFocusCheckAtRef.current = now;
      void runUpdateChannelCheck({ silent: true });
    };
    const timer = window.setInterval(() => {
      void runUpdateChannelCheck({ silent: true });
    }, 5 * 60 * 1000);
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [
    overview?.state?.site?.version,
    overview?.state?.site?.channel,
    overview?.state?.site?.updateChannelUrl,
    overview?.state?.site?.autoCheckUpdates,
    authStatus.serverAvailable,
  ]);

  const applyLocalUpdatePayload = async (pkg: {
    version?: string;
    source?: 'upload' | 'remote';
    channel?: 'stable' | 'beta';
    notes?: unknown[];
    configPatch?: {
      announcementBanner?: string;
      maintenanceMode?: boolean;
      realUsersOnly?: boolean;
      videoRules?: Partial<VideoRulesConfig>;
      storyVideoRules?: Partial<StoryVideoRulesConfig>;
      features?: Partial<SiteFeaturesConfig>;
      contentModeration?: Partial<ContentModerationConfig>;
      fcm?: { enabled?: boolean; vapidKey?: string };
      clearCaches?: boolean;
    };
  }) => {
    const version = typeof pkg.version === 'string' ? pkg.version.trim() : '';
    if (!/^\d+\.\d+\.\d+(-[a-zA-Z0-9.-]+)?$/.test(version)) {
      showToast('Versão semântica inválida no pacote (ex: 2.7.0)');
      return;
    }
    const baseState = overview?.state || loadLocalAdminState();
    const notes = Array.isArray(pkg.notes)
      ? pkg.notes.filter((n): n is string => typeof n === 'string').slice(0, 12)
      : ['Atualização aplicada via pacote manual'];

    const entrySource: 'remote' | 'upload' =
      pkg.source === 'remote' ? 'remote' : 'upload';

    const appliedAt = Date.now();
    const nextHistory: ServerOverview['state']['site']['updateHistory'] = [
      {
        id: `upd_${appliedAt}`,
        version,
        source: entrySource,
        notes,
        appliedAt,
      },
      ...baseState.site.updateHistory,
    ].slice(0, 20);
    const patchVideo = pkg.configPatch?.videoRules;
    const currentVideo = baseState.site.videoRules || DEFAULT_VIDEO_RULES;
    const nextVideoRules: VideoRulesConfig = {
      maxVideoSizeMB:
        typeof patchVideo?.maxVideoSizeMB === 'number' && patchVideo.maxVideoSizeMB >= 1
          ? Math.min(250, patchVideo.maxVideoSizeMB)
          : currentVideo.maxVideoSizeMB,
      maxReelDurationSec:
        typeof patchVideo?.maxReelDurationSec === 'number' && patchVideo.maxReelDurationSec >= 5
          ? Math.min(300, patchVideo.maxReelDurationSec)
          : currentVideo.maxReelDurationSec,
      allowVideoReels:
        typeof patchVideo?.allowVideoReels === 'boolean'
          ? patchVideo.allowVideoReels
          : currentVideo.allowVideoReels,
    };
    const nextStoryVideoRules = pkg.configPatch?.storyVideoRules
      ? normalizeStoryVideoRules({
          ...(baseState.site.storyVideoRules || DEFAULT_STORY_VIDEO_RULES_CONST),
          ...pkg.configPatch.storyVideoRules,
        })
      : normalizeStoryVideoRules(baseState.site.storyVideoRules);
    const patchFeatures = pkg.configPatch?.features;
    const currentFeatures = baseState.site.features || DEFAULT_SITE_FEATURES;
    const nextFeatures: SiteFeaturesConfig = {
      showSuggestions:
        typeof patchFeatures?.showSuggestions === 'boolean'
          ? patchFeatures.showSuggestions
          : currentFeatures.showSuggestions,
      enableTextPosts:
        typeof patchFeatures?.enableTextPosts === 'boolean'
          ? patchFeatures.enableTextPosts
          : currentFeatures.enableTextPosts,
      enableStoryMusic:
        typeof patchFeatures?.enableStoryMusic === 'boolean'
          ? patchFeatures.enableStoryMusic
          : currentFeatures.enableStoryMusic,
      enableStoryTemplates:
        typeof patchFeatures?.enableStoryTemplates === 'boolean'
          ? patchFeatures.enableStoryTemplates
          : currentFeatures.enableStoryTemplates,
      enableCalls:
        typeof patchFeatures?.enableCalls === 'boolean'
          ? patchFeatures.enableCalls
          : currentFeatures.enableCalls,
      showVersionBadge:
        typeof patchFeatures?.showVersionBadge === 'boolean'
          ? patchFeatures.showVersionBadge
          : currentFeatures.showVersionBadge,
    };
    const nextSite: ServerOverview['state']['site'] = {
      ...baseState.site,
      version,
      channel:
        pkg.channel === 'beta' || pkg.channel === 'stable'
          ? pkg.channel
          : baseState.site.channel,
      announcementBanner:
        typeof pkg.configPatch?.announcementBanner === 'string'
          ? pkg.configPatch.announcementBanner.slice(0, 220)
          : baseState.site.announcementBanner,
      maintenanceMode:
        typeof pkg.configPatch?.maintenanceMode === 'boolean'
          ? pkg.configPatch.maintenanceMode
          : baseState.site.maintenanceMode,
      realUsersOnly:
        typeof pkg.configPatch?.realUsersOnly === 'boolean'
          ? pkg.configPatch.realUsersOnly
          : baseState.site.realUsersOnly,
      updatedAt: appliedAt,
      videoRules: nextVideoRules,
      storyVideoRules: nextStoryVideoRules,
      features: nextFeatures,
      contentModeration: normalizeContentModeration({
        ...(baseState.site.contentModeration || DEFAULT_CONTENT_MODERATION),
        ...(pkg.configPatch?.contentModeration || {}),
      }),
      updateHistory: nextHistory,
    };
    const nextFcm = {
      enabled:
        typeof pkg.configPatch?.fcm?.enabled === 'boolean'
          ? pkg.configPatch.fcm.enabled
          : baseState.fcm?.enabled ?? true,
      vapidKey:
        typeof pkg.configPatch?.fcm?.vapidKey === 'string' && pkg.configPatch.fcm.vapidKey.trim()
          ? pkg.configPatch.fcm.vapidKey.trim()
          : baseState.fcm?.vapidKey || '',
    };
    const nextState: ServerOverview['state'] = { ...baseState, fcm: nextFcm, site: nextSite };

    saveLocalAdminState(nextState);
    setOverview((prev) => (prev ? { ...prev, state: nextState } : prev));
    await syncMetaFromSiteState(nextSite, {
      purgeCaches: pkg.configPatch?.clearCaches !== false,
      syncCloud: true,
      fcmVapidKey: nextFcm.vapidKey,
    });
    setUpdateCheck((uc) =>
      uc ? { ...uc, currentVersion: nextSite.version, hasUpdate: false } : uc
    );
    setAvailableSiteUpdate((uc) =>
      uc ? { ...uc, currentVersion: nextSite.version, hasUpdate: false } : uc
    );
    await refreshSiteMeta();
    showToast(`Atualização v${nextSite.version} aplicada e ativa no site`);
  };

  const handleApplyChannelRelease = async (releaseOverride?: UpdateChannelRelease) => {
    const targetVersion = releaseOverride?.version || updateCheck?.latestVersion;
    const targetChannel = releaseOverride?.channel || updateCheck?.channel || 'stable';
    const targetNotes = releaseOverride?.notes || updateCheck?.changelog || LUMINA_260_RELEASE_NOTES;
    const targetPatch = releaseOverride?.configPatch || updateCheck?.configPatch;
    if (!targetVersion) return;

    const payload = {
      version: targetVersion,
      source: 'remote' as const,
      channel: targetChannel,
      notes: targetNotes,
      configPatch: {
        announcementBanner:
          targetPatch?.announcementBanner ||
          `Lumina v${targetVersion} ativa — bate-papo instantâneo, canal de atualizações e envio otimizado de mídia.`,
        maintenanceMode: targetPatch?.maintenanceMode ?? false,
        realUsersOnly: targetPatch?.realUsersOnly,
        videoRules: targetPatch?.videoRules,
        features: targetPatch?.features || {
          showSuggestions: true,
          enableTextPosts: true,
          enableStoryMusic: true,
          enableStoryTemplates: true,
          enableCalls: true,
          showVersionBadge: true,
        },
        contentModeration: targetPatch?.contentModeration,
        clearCaches: targetPatch?.clearCaches !== false,
      },
    };

    if (!authStatus.serverAvailable) {
      await applyLocalUpdatePayload(payload);
      return;
    }

    setApplyingUpdate(true);
    try {
      const res = await authFetch('/api/admin/updates/apply', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          site: ServerOverview['state']['site'];
          fcm?: ServerOverview['state']['fcm'];
        };
        setOverview((prev) =>
          prev
            ? {
                ...prev,
                state: {
                  ...prev.state,
                  ...(data.fcm ? { fcm: data.fcm } : {}),
                  site: data.site,
                },
              }
            : prev
        );
        await syncMetaFromSiteState(data.site, {
          purgeCaches: true,
          syncCloud: true,
          fcmVapidKey: data.fcm?.vapidKey,
        });
        setUpdateCheck((prev) =>
          prev
            ? {
                ...prev,
                currentVersion: data.site.version,
                hasUpdate: compareSemver(prev.latestVersion, data.site.version) > 0,
              }
            : prev
        );
        setAvailableSiteUpdate((prev) =>
          prev
            ? {
                ...prev,
                currentVersion: data.site.version,
                hasUpdate: compareSemver(prev.latestVersion, data.site.version) > 0,
              }
            : prev
        );
        await refreshSiteMeta();
        showToast(`Atualização v${data.site.version} aplicada e ativa no site`);
      }
    } finally {
      setApplyingUpdate(false);
    }
  };

  const handleApplyRemoteUpdate = async () => {
    await handleApplyChannelRelease();
  };

  const handleUploadUpdateFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as {
        version?: string;
        channel?: 'stable' | 'beta';
        notes?: unknown[];
        configPatch?: {
          announcementBanner?: string;
          maintenanceMode?: boolean;
          realUsersOnly?: boolean;
          videoRules?: Partial<VideoRulesConfig>;
          storyVideoRules?: Partial<StoryVideoRulesConfig>;
          features?: Partial<SiteFeaturesConfig>;
          contentModeration?: Partial<ContentModerationConfig>;
          fcm?: { enabled?: boolean; vapidKey?: string };
          clearCaches?: boolean;
        };
      };
      if (!authStatus.serverAvailable) {
        await applyLocalUpdatePayload({ ...parsed, source: 'upload' });
        return;
      }

      setApplyingUpdate(true);
      const res = await authFetch('/api/admin/updates/apply', {
        method: 'POST',
        body: JSON.stringify({ ...parsed, source: 'upload' }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        site?: ServerOverview['state']['site'];
        fcm?: ServerOverview['state']['fcm'];
      };
      if (!res.ok || !data.site) {
        showToast(data.error || 'Arquivo de atualização inválido');
        return;
      }
      setOverview((prev) =>
        prev
          ? {
              ...prev,
              state: {
                ...prev.state,
                ...(data.fcm ? { fcm: data.fcm } : {}),
                site: data.site!,
              },
            }
          : prev
      );
      await syncMetaFromSiteState(data.site, {
        purgeCaches: parsed?.configPatch?.clearCaches !== false,
        syncCloud: true,
        fcmVapidKey: data.fcm?.vapidKey,
      });
      const nextResult: UpdateChannelCheckResult = updateCheck
        ? {
            ...updateCheck,
            currentVersion: data.site!.version,
            hasUpdate: compareSemver(updateCheck.latestVersion, data.site!.version) > 0,
          }
        : {
            currentVersion: data.site!.version,
            latestVersion: data.site!.version,
            hasUpdate: false,
            releaseDate: new Date().toISOString().slice(0, 10),
            channel: data.site!.channel || 'stable',
            channelName: 'Canal Oficial Lumina',
            changelog: Array.isArray(parsed.notes)
              ? parsed.notes.filter((n): n is string => typeof n === 'string')
              : [],
            availableReleases: [],
            checkedAt: Date.now(),
            sourceUrl: 'upload',
          };
      setUpdateCheck(nextResult);
      setAvailableSiteUpdate(nextResult);
      await refreshSiteMeta();
      showToast(`Pacote v${data.site.version} instalado e aplicado com sucesso`);
    } catch {
      showToast('Envie um arquivo de atualização .json válido');
    } finally {
      setApplyingUpdate(false);
    }
  };

  const loadHostingBackups = async () => {
    if (!authStatus.serverAvailable || !adminToken) return;
    try {
      const res = await authFetch('/api/admin/updates/backups');
      if (!res.ok) return;
      const data = (await res.json()) as {
        backups?: Array<{
          id: string;
          createdAt: number;
          versionBefore: string;
          versionAfter: string;
          overwrittenFiles: string[];
          createdFiles: string[];
        }>;
      };
      if (Array.isArray(data.backups)) {
        setHostingBackups(data.backups);
      }
    } catch {
      // Ignore background backup list failures
    }
  };

  useEffect(() => {
    if (activeTab === 'updates' && authStatus.serverAvailable && adminToken) {
      void loadHostingBackups();
    }
  }, [activeTab, authStatus.serverAvailable, adminToken]);

  const handleSelectZipUpdateFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!file.name.toLowerCase().endsWith('.zip')) {
      showToast('Selecione um arquivo compactado no formato .zip');
      return;
    }
    if (file.size > 80 * 1024 * 1024) {
      showToast('O arquivo .zip excede o limite de 80 MB');
      return;
    }
    if (!authStatus.serverAvailable) {
      showToast('A atualização completa via .zip requer o servidor Node.js ativo na hospedagem');
      return;
    }

    setZipUpdateFile(file);
    setZipInspection(null);
    setZipApplyResult(null);
    setZipInspecting(true);

    try {
      const buffer = await file.arrayBuffer();
      const res = await authFetch('/api/admin/updates/inspect-zip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/zip' },
        body: buffer,
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        showToast(data?.error || 'Não foi possível inspecionar o arquivo .zip');
        setZipUpdateFile(null);
        return;
      }
      setZipInspection(data);
      const currentVer = overview?.state?.site?.version || siteMeta.version || LUMINA_CURRENT_RELEASE_VERSION;
      setZipTargetVersion(data.detectedVersion || suggestNextPatchVersion(currentVer));
      setZipCustomNote(
        Array.isArray(data.detectedNotes) && data.detectedNotes[0] ? data.detectedNotes[0] : ''
      );
    } catch {
      showToast('Falha ao ler arquivo .zip selecionado');
      setZipUpdateFile(null);
    } finally {
      setZipInspecting(false);
    }
  };

  const handleApplyZipUpdate = async () => {
    if (!zipUpdateFile || !zipInspection) return;
    const cleanVer = zipTargetVersion.trim().replace(/^v/i, '');
    if (cleanVer && !/^\d+\.\d+\.\d+(-[a-zA-Z0-9.-]+)?$/.test(cleanVer)) {
      showToast('Informe uma versão semântica válida (ex: 2.7.1)');
      return;
    }

    setApplyingUpdate(true);
    try {
      const params = new URLSearchParams({
        backup: zipCreateBackup ? '1' : '0',
        rebuild: zipAutoRebuild ? '1' : '0',
        purgeCloudflare: zipPurgeCloudflare ? '1' : '0',
      });
      if (cleanVer) params.set('version', cleanVer);
      if (zipCustomNote.trim()) params.set('note', zipCustomNote.trim());

      const buffer = await zipUpdateFile.arrayBuffer();
      const res = await authFetch(`/api/admin/updates/apply-zip?${params.toString()}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/zip' },
        body: buffer,
      });
      const data = await res.json();
      if (!res.ok || !data?.ok || !data?.site) {
        showToast(data?.error || 'Erro ao aplicar arquivos do .zip na hospedagem');
        return;
      }

      setOverview((prev) =>
        prev
          ? {
              ...prev,
              state: {
                ...prev.state,
                ...(data.fcm ? { fcm: data.fcm } : {}),
                site: data.site,
              },
            }
          : prev
      );
      await syncMetaFromSiteState(data.site, {
        purgeCaches: true,
        syncCloud: true,
        fcmVapidKey: data.fcm?.vapidKey,
      });
      if (Array.isArray(data.backups)) {
        setHostingBackups(data.backups);
      } else {
        void loadHostingBackups();
      }
      setZipApplyResult({
        filesWritten: data.filesWritten || 0,
        filesSkipped: data.filesSkipped || 0,
        backendChanged: Boolean(data.backendChanged),
        rebuildOk: Boolean(data.rebuildOk),
        rebuildStatus: String(data.rebuildStatus || ''),
        cloudflarePurged: Boolean(data.cloudflarePurged),
        backupId: data.backupId || null,
        version: data.site.version,
      });
      setUpdateCheck((prev) =>
        prev
          ? {
              ...prev,
              currentVersion: data.site.version,
              hasUpdate: compareSemver(prev.latestVersion, data.site.version) > 0,
            }
          : prev
      );
      await refreshSiteMeta();
      showToast(
        `${data.filesWritten} arquivos do .zip aplicados na hospedagem (v${data.site.version})`
      );
    } catch {
      showToast('Falha de rede ao enviar arquivo .zip para a hospedagem');
    } finally {
      setApplyingUpdate(false);
    }
  };

  const handleRollbackBackup = async (backupId: string) => {
    setRestoringBackupId(backupId);
    try {
      const res = await authFetch('/api/admin/updates/rollback', {
        method: 'POST',
        body: JSON.stringify({ backupId }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok || !data?.site) {
        showToast(data?.error || 'Falha ao restaurar backup');
        return;
      }
      setOverview((prev) =>
        prev ? { ...prev, state: { ...prev.state, site: data.site } } : prev
      );
      await syncMetaFromSiteState(data.site, { purgeCaches: true, syncCloud: true });
      if (Array.isArray(data.backups)) {
        setHostingBackups(data.backups);
      }
      await refreshSiteMeta();
      showToast(`Backup restaurado (${data.restoredFiles} arquivos) — v${data.site.version}`);
    } catch {
      showToast('Erro ao restaurar backup da hospedagem');
    } finally {
      setRestoringBackupId(null);
    }
  };

  const handleRestartServerNode = async () => {
    setRestartingServer(true);
    try {
      const res = await authFetch('/api/admin/updates/restart-server', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      if (res.ok) {
        showToast('Reiniciando servidor Node.js... Aguarde 3 segundos e recarregue a página.');
        window.setTimeout(() => {
          window.location.reload();
        }, 3200);
      } else {
        showToast('Não foi possível reiniciar o processo automaticamente');
        setRestartingServer(false);
      }
    } catch {
      showToast('Reinicialização solicitada. Recarregue em alguns segundos.');
      setRestartingServer(false);
    }
  };

  const buildSupabaseSql = () => {
    const schema = sanitizeSupabaseSchemaName(overview?.state.supabase.schemaName);
    const ensureSchemaSql =
      schema !== 'public' ? `create schema if not exists ${schema};\n\n` : '';
    return `-- Schema Completo Supabase para Lumina Social (${overview?.state.supabase.projectUrl || 'https://jpllpvfunpsqexnvjgdt.supabase.co'})
${ensureSchemaSql}do $$
declare
  tbl_exists boolean;
  id_type text;
  has_username boolean;
  row_count bigint := 0;
begin
  select exists (
    select 1 from information_schema.tables
    where table_schema = '${schema}' and table_name = 'lumina_users'
  ) into tbl_exists;

  if tbl_exists then
    select data_type into id_type
    from information_schema.columns
    where table_schema = '${schema}' and table_name = 'lumina_users' and column_name = 'id';

    select exists (
      select 1 from information_schema.columns
      where table_schema = '${schema}' and table_name = 'lumina_users' and column_name = 'username'
    ) into has_username;

    execute format('select count(*) from %I.lumina_users', '${schema}') into row_count;

    if row_count = 0 and (id_type is distinct from 'text' or not has_username) then
      execute format('drop table if exists %I.lumina_messages cascade', '${schema}');
      execute format('drop table if exists %I.lumina_stories cascade', '${schema}');
      execute format('drop table if exists %I.lumina_posts cascade', '${schema}');
      execute format('drop table if exists %I.lumina_users cascade', '${schema}');
    end if;
  end if;
end $$;

create table if not exists ${schema}.lumina_users (
  id text primary key,
  auth_uid uuid unique,
  username text unique not null,
  display_name text not null,
  email text,
  avatar_url text,
  cover_url text,
  bio text default '',
  website text default '',
  birth_date text,
  verified boolean default false,
  boosted boolean default false,
  restricted boolean default false,
  is_real_user boolean default true,
  auth_source text default 'register',
  followers jsonb not null default '[]'::jsonb,
  following jsonb not null default '[]'::jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

alter table ${schema}.lumina_users add column if not exists auth_uid uuid;
alter table ${schema}.lumina_users add column if not exists username text;
alter table ${schema}.lumina_users add column if not exists display_name text default '';
alter table ${schema}.lumina_users add column if not exists email text;
alter table ${schema}.lumina_users add column if not exists avatar_url text;
alter table ${schema}.lumina_users add column if not exists cover_url text;
alter table ${schema}.lumina_users add column if not exists bio text default '';
alter table ${schema}.lumina_users add column if not exists website text default '';
alter table ${schema}.lumina_users add column if not exists birth_date text;
alter table ${schema}.lumina_users add column if not exists verified boolean default false;
alter table ${schema}.lumina_users add column if not exists boosted boolean default false;
alter table ${schema}.lumina_users add column if not exists restricted boolean default false;
alter table ${schema}.lumina_users add column if not exists is_real_user boolean default true;
alter table ${schema}.lumina_users add column if not exists auth_source text default 'register';
alter table ${schema}.lumina_users add column if not exists followers jsonb default '[]'::jsonb;
alter table ${schema}.lumina_users add column if not exists following jsonb default '[]'::jsonb;
alter table ${schema}.lumina_users add column if not exists created_at timestamptz default now();
alter table ${schema}.lumina_users add column if not exists updated_at timestamptz default now();

create index if not exists idx_lumina_users_username on ${schema}.lumina_users (lower(username));
create index if not exists idx_lumina_users_auth_uid on ${schema}.lumina_users (auth_uid);

create table if not exists ${schema}.lumina_posts (
  id text primary key,
  author_id text references ${schema}.lumina_users(id) on delete cascade,
  author_uid text,
  caption text default '',
  location text,
  category text not null default 'Fotografia',
  aspect_ratio text default '4:5',
  is_reel boolean default false,
  post_type text default 'media',
  text_style text,
  audio_track text,
  media_urls jsonb not null default '[]'::jsonb,
  media_assets jsonb not null default '[]'::jsonb,
  likes jsonb not null default '[]'::jsonb,
  saved_by jsonb not null default '[]'::jsonb,
  comments jsonb not null default '[]'::jsonb,
  created_at timestamptz default now()
);

alter table ${schema}.lumina_posts add column if not exists author_id text;
alter table ${schema}.lumina_posts add column if not exists author_uid text;
alter table ${schema}.lumina_posts add column if not exists caption text default '';
alter table ${schema}.lumina_posts add column if not exists location text;
alter table ${schema}.lumina_posts add column if not exists category text default 'Fotografia';
alter table ${schema}.lumina_posts add column if not exists aspect_ratio text default '4:5';
alter table ${schema}.lumina_posts add column if not exists is_reel boolean default false;
alter table ${schema}.lumina_posts add column if not exists post_type text default 'media';
alter table ${schema}.lumina_posts add column if not exists text_style text;
alter table ${schema}.lumina_posts add column if not exists audio_track text;
alter table ${schema}.lumina_posts add column if not exists media_urls jsonb default '[]'::jsonb;
alter table ${schema}.lumina_posts add column if not exists media_assets jsonb default '[]'::jsonb;
alter table ${schema}.lumina_posts add column if not exists likes jsonb default '[]'::jsonb;
alter table ${schema}.lumina_posts add column if not exists saved_by jsonb default '[]'::jsonb;
alter table ${schema}.lumina_posts add column if not exists comments jsonb default '[]'::jsonb;
alter table ${schema}.lumina_posts add column if not exists created_at timestamptz default now();

create index if not exists idx_lumina_posts_author on ${schema}.lumina_posts (author_id, created_at desc);

create table if not exists ${schema}.lumina_stories (
  id text primary key,
  author_id text references ${schema}.lumina_users(id) on delete cascade,
  author_uid text,
  media_url text not null default '',
  story_type text default 'media',
  template_id text,
  template_bg text,
  template_text_color text,
  music_url text,
  music_title text,
  caption text,
  location text,
  viewed_by jsonb not null default '[]'::jsonb,
  reactions jsonb not null default '[]'::jsonb,
  created_at timestamptz default now(),
  expires_at timestamptz default (now() + interval '24 hours')
);

alter table ${schema}.lumina_stories add column if not exists author_id text;
alter table ${schema}.lumina_stories add column if not exists author_uid text;
alter table ${schema}.lumina_stories add column if not exists media_url text default '';
alter table ${schema}.lumina_stories add column if not exists story_type text default 'media';
alter table ${schema}.lumina_stories add column if not exists template_id text;
alter table ${schema}.lumina_stories add column if not exists template_bg text;
alter table ${schema}.lumina_stories add column if not exists template_text_color text;
alter table ${schema}.lumina_stories add column if not exists music_url text;
alter table ${schema}.lumina_stories add column if not exists music_title text;
alter table ${schema}.lumina_stories add column if not exists caption text;
alter table ${schema}.lumina_stories add column if not exists location text;
alter table ${schema}.lumina_stories add column if not exists viewed_by jsonb default '[]'::jsonb;
alter table ${schema}.lumina_stories add column if not exists reactions jsonb default '[]'::jsonb;
alter table ${schema}.lumina_stories add column if not exists created_at timestamptz default now();
alter table ${schema}.lumina_stories add column if not exists expires_at timestamptz default (now() + interval '24 hours');

create index if not exists idx_lumina_stories_created on ${schema}.lumina_stories (created_at desc);
create index if not exists idx_lumina_stories_author on ${schema}.lumina_stories (author_id);

create table if not exists ${schema}.lumina_messages (
  id text primary key,
  thread_id text not null,
  sender_id text not null,
  recipient_id text not null,
  text text not null default '',
  shared_post_id text,
  story_reply_url text,
  audio_url text,
  audio_duration_sec integer,
  video_url text,
  video_name text,
  file_url text,
  file_name text,
  file_mime text,
  file_size integer,
  reply_to_id text,
  reply_to_sender_id text,
  reply_to_text text,
  reaction text,
  reactions jsonb not null default '{}'::jsonb,
  read_by jsonb not null default '[]'::jsonb,
  seen_at timestamptz,
  created_at timestamptz default now()
);

alter table ${schema}.lumina_messages add column if not exists thread_id text;
alter table ${schema}.lumina_messages add column if not exists sender_id text;
alter table ${schema}.lumina_messages add column if not exists recipient_id text;
alter table ${schema}.lumina_messages add column if not exists text text default '';
alter table ${schema}.lumina_messages add column if not exists shared_post_id text;
alter table ${schema}.lumina_messages add column if not exists story_reply_url text;
alter table ${schema}.lumina_messages add column if not exists audio_url text;
alter table ${schema}.lumina_messages add column if not exists audio_duration_sec integer;
alter table ${schema}.lumina_messages add column if not exists video_url text;
alter table ${schema}.lumina_messages add column if not exists video_name text;
alter table ${schema}.lumina_messages add column if not exists file_url text;
alter table ${schema}.lumina_messages add column if not exists file_name text;
alter table ${schema}.lumina_messages add column if not exists file_mime text;
alter table ${schema}.lumina_messages add column if not exists file_size integer;
alter table ${schema}.lumina_messages add column if not exists reply_to_id text;
alter table ${schema}.lumina_messages add column if not exists reply_to_sender_id text;
alter table ${schema}.lumina_messages add column if not exists reply_to_text text;
alter table ${schema}.lumina_messages add column if not exists reaction text;
alter table ${schema}.lumina_messages add column if not exists reactions jsonb default '{}'::jsonb;
alter table ${schema}.lumina_messages add column if not exists read_by jsonb default '[]'::jsonb;
alter table ${schema}.lumina_messages add column if not exists seen_at timestamptz;
alter table ${schema}.lumina_messages add column if not exists created_at timestamptz default now();

create index if not exists idx_lumina_messages_thread on ${schema}.lumina_messages (thread_id, created_at);
create index if not exists idx_lumina_messages_participants on ${schema}.lumina_messages (sender_id, recipient_id);

update ${schema}.lumina_users
set
  is_real_user = coalesce(is_real_user, true),
  restricted = coalesce(restricted, false),
  verified = coalesce(verified, false),
  boosted = coalesce(boosted, false),
  followers = coalesce(followers, '[]'::jsonb),
  following = coalesce(following, '[]'::jsonb)
where is_real_user is null
   or restricted is null
   or verified is null
   or boosted is null
   or followers is null
   or following is null;

alter table ${schema}.lumina_users enable row level security;
alter table ${schema}.lumina_posts enable row level security;
alter table ${schema}.lumina_stories enable row level security;
alter table ${schema}.lumina_messages enable row level security;

-- Protege e-mail privado e selos administrativos; libera busca, links de perfil, posts, stories e mensagens
revoke all on table ${schema}.lumina_users from anon, authenticated;
grant select (id, auth_uid, username, display_name, avatar_url, cover_url, bio, website, verified, boosted, restricted, is_real_user, auth_source, followers, following, created_at, updated_at)
  on table ${schema}.lumina_users to anon, authenticated;
grant insert (id, auth_uid, username, display_name, email, avatar_url, cover_url, bio, website, is_real_user, auth_source, followers, following, created_at, updated_at)
  on table ${schema}.lumina_users to anon, authenticated;
grant update (auth_uid, username, display_name, avatar_url, cover_url, bio, website, is_real_user, auth_source, followers, following, updated_at)
  on table ${schema}.lumina_users to anon, authenticated;

grant select, insert, update, delete on table ${schema}.lumina_posts to anon, authenticated;
grant select, insert, update, delete on table ${schema}.lumina_stories to anon, authenticated;
grant select, insert, update on table ${schema}.lumina_messages to anon, authenticated;

do $$
declare pol record;
begin
  for pol in
    select policyname, tablename from pg_policies
    where schemaname = '${schema}'
      and tablename in ('lumina_users', 'lumina_posts', 'lumina_stories', 'lumina_messages')
  loop
    execute format('drop policy if exists %I on %I.%I', pol.policyname, '${schema}', pol.tablename);
  end loop;
end $$;

drop policy if exists "Perfis públicos visíveis" on ${schema}.lumina_users;
create policy "Perfis públicos visíveis"
  on ${schema}.lumina_users for select
  using (coalesce(restricted, false) = false);

drop policy if exists "Usuário insere próprio perfil" on ${schema}.lumina_users;
drop policy if exists "Cadastro público validado de usuário real" on ${schema}.lumina_users;
create policy "Cadastro público validado de usuário real"
  on ${schema}.lumina_users for insert
  to anon, authenticated
  with check (
    coalesce(is_real_user, true) = true
    and coalesce(verified, false) = false
    and coalesce(boosted, false) = false
    and coalesce(restricted, false) = false
    and length(trim(username)) >= 3
    and trim(username) ~ '^[a-z0-9._]+$'
  );

drop policy if exists "Usuário atualiza próprio perfil" on ${schema}.lumina_users;
drop policy if exists "Atualização validada de perfis ativos" on ${schema}.lumina_users;
create policy "Atualização validada de perfis ativos"
  on ${schema}.lumina_users for update
  to anon, authenticated
  using (coalesce(is_real_user, true) = true and coalesce(restricted, false) = false)
  with check (
    coalesce(is_real_user, true) = true
    and coalesce(restricted, false) = false
    and length(trim(username)) >= 3
    and trim(username) ~ '^[a-z0-9._]+$'
  );

drop policy if exists "Publicações de contas ativas" on ${schema}.lumina_posts;
create policy "Publicações de contas ativas"
  on ${schema}.lumina_posts for select
  using (true);

drop policy if exists "Publicação validada de contas reais" on ${schema}.lumina_posts;
create policy "Publicação validada de contas reais"
  on ${schema}.lumina_posts for insert
  to anon, authenticated
  with check (
    exists (
      select 1 from ${schema}.lumina_users lu
      where lu.id = author_id and coalesce(lu.restricted, false) = false
    )
  );

drop policy if exists "Atualização de publicações ativas" on ${schema}.lumina_posts;
create policy "Atualização de publicações ativas"
  on ${schema}.lumina_posts for update
  to anon, authenticated
  using (true)
  with check (
    exists (
      select 1 from ${schema}.lumina_users lu
      where lu.id = author_id and coalesce(lu.restricted, false) = false
    )
  );

drop policy if exists "Remoção de publicações ativas" on ${schema}.lumina_posts;
create policy "Remoção de publicações ativas"
  on ${schema}.lumina_posts for delete
  to anon, authenticated
  using (
    exists (
      select 1 from ${schema}.lumina_users lu
      where lu.id = author_id
    )
  );

drop policy if exists "Stories públicos ativos" on ${schema}.lumina_stories;
create policy "Stories públicos ativos"
  on ${schema}.lumina_stories for select
  using (true);

drop policy if exists "Criação de story validada" on ${schema}.lumina_stories;
create policy "Criação de story validada"
  on ${schema}.lumina_stories for insert
  to anon, authenticated
  with check (
    exists (
      select 1 from ${schema}.lumina_users lu
      where lu.id = author_id and coalesce(lu.restricted, false) = false
    )
  );

drop policy if exists "Atualização de story ativa" on ${schema}.lumina_stories;
create policy "Atualização de story ativa"
  on ${schema}.lumina_stories for update
  to anon, authenticated
  using (true)
  with check (
    exists (
      select 1 from ${schema}.lumina_users lu
      where lu.id = author_id and coalesce(lu.restricted, false) = false
    )
  );

drop policy if exists "Leitura de mensagens reais" on ${schema}.lumina_messages;
create policy "Leitura de mensagens reais"
  on ${schema}.lumina_messages for select
  to anon, authenticated
  using (
    exists (select 1 from ${schema}.lumina_users lu where lu.id = sender_id)
    and exists (select 1 from ${schema}.lumina_users lu where lu.id = recipient_id)
  );

drop policy if exists "Envio de mensagens entre contas reais" on ${schema}.lumina_messages;
create policy "Envio de mensagens entre contas reais"
  on ${schema}.lumina_messages for insert
  to anon, authenticated
  with check (
    exists (select 1 from ${schema}.lumina_users lu where lu.id = sender_id and coalesce(lu.restricted, false) = false)
    and exists (select 1 from ${schema}.lumina_users lu where lu.id = recipient_id and coalesce(lu.restricted, false) = false)
  );

drop policy if exists "Atualização de reação/leitura em mensagens" on ${schema}.lumina_messages;
create policy "Atualização de reação/leitura em mensagens"
  on ${schema}.lumina_messages for update
  to anon, authenticated
  using (true)
  with check (
    exists (select 1 from ${schema}.lumina_users lu where lu.id = sender_id)
    and exists (select 1 from ${schema}.lumina_users lu where lu.id = recipient_id)
  );

create or replace function ${schema}.lumina_admin_set_user_flags(
  p_user_id text,
  p_username text default null,
  p_verified boolean default null,
  p_boosted boolean default null,
  p_restricted boolean default null
)
returns boolean
language plpgsql
security definer
set search_path = ${schema}, public
as $$
declare
  caller_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if caller_email <> 'dadaniel14hiphop.com@gmail.com' then
    raise exception 'Acesso exclusivo do administrador';
  end if;
  update ${schema}.lumina_users
  set
    verified = coalesce(p_verified, verified),
    boosted = coalesce(p_boosted, boosted),
    restricted = coalesce(p_restricted, restricted),
    updated_at = now()
  where id = p_user_id
     or (p_username is not null and lower(username) = lower(p_username));
  return found;
end;
$$;
revoke all on function ${schema}.lumina_admin_set_user_flags(text, text, boolean, boolean, boolean) from public;
grant execute on function ${schema}.lumina_admin_set_user_flags(text, text, boolean, boolean, boolean) to authenticated;

create or replace function ${schema}.handle_new_lumina_user()
returns trigger
language plpgsql
security definer
set search_path = ${schema}, public
as $$
declare
  raw_handle text;
  clean_handle text;
  resolved_id text;
begin
  resolved_id := coalesce(nullif(new.raw_user_meta_data->>'lumina_id', ''), new.id::text);
  raw_handle := lower(coalesce(new.raw_user_meta_data->>'username', split_part(new.email, '@', 1), 'user'));
  clean_handle := regexp_replace(raw_handle, '[^a-z0-9._]', '', 'g');
  if length(clean_handle) < 3 then
    clean_handle := 'user.' || substr(replace(new.id::text, '-', ''), 1, 6);
  end if;
  if exists (select 1 from ${schema}.lumina_users where lower(username) = clean_handle and id <> resolved_id) then
    clean_handle := left(clean_handle, 24) || '.' || substr(replace(new.id::text, '-', ''), 1, 4);
  end if;

  insert into ${schema}.lumina_users (
    id, auth_uid, username, display_name, email, avatar_url, cover_url, bio, is_real_user, auth_source, updated_at
  ) values (
    resolved_id,
    new.id,
    clean_handle,
    coalesce(nullif(new.raw_user_meta_data->>'display_name', ''), clean_handle),
    new.email,
    nullif(new.raw_user_meta_data->>'avatar_url', ''),
    nullif(new.raw_user_meta_data->>'cover_url', ''),
    coalesce(new.raw_user_meta_data->>'bio', 'Novo usuário real na Lumina.'),
    true,
    'register',
    now()
  )
  on conflict (id) do update set
    auth_uid = excluded.auth_uid,
    display_name = excluded.display_name,
    email = coalesce(excluded.email, ${schema}.lumina_users.email),
    avatar_url = coalesce(excluded.avatar_url, ${schema}.lumina_users.avatar_url),
    cover_url = coalesce(excluded.cover_url, ${schema}.lumina_users.cover_url),
    updated_at = now();
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_lumina on auth.users;
create trigger on_auth_user_created_lumina
  after insert on auth.users
  for each row execute function ${schema}.handle_new_lumina_user();

do $$
begin
  insert into ${schema}.lumina_users (
    id, auth_uid, username, display_name, email, avatar_url, cover_url, bio, is_real_user, auth_source, created_at, updated_at
  )
  select
    coalesce(nullif(u.raw_user_meta_data->>'lumina_id', ''), u.id::text),
    u.id,
    case
      when length(regexp_replace(lower(coalesce(u.raw_user_meta_data->>'username', split_part(u.email, '@', 1), 'user')), '[^a-z0-9._]', '', 'g')) >= 3
      then regexp_replace(lower(coalesce(u.raw_user_meta_data->>'username', split_part(u.email, '@', 1), 'user')), '[^a-z0-9._]', '', 'g')
      else 'user.' || substr(replace(u.id::text, '-', ''), 1, 6)
    end,
    coalesce(nullif(u.raw_user_meta_data->>'display_name', ''), split_part(u.email, '@', 1), 'Membro Lumina'),
    u.email,
    nullif(u.raw_user_meta_data->>'avatar_url', ''),
    nullif(u.raw_user_meta_data->>'cover_url', ''),
    coalesce(u.raw_user_meta_data->>'bio', 'Novo usuário real na Lumina.'),
    true,
    'auth-backfill',
    coalesce(u.created_at, now()),
    now()
  from auth.users u
  where not exists (
    select 1 from ${schema}.lumina_users lu where lu.auth_uid = u.id
  )
  on conflict do nothing;
exception when others then
  null;
end $$;

notify pgrst, 'reload schema';
`;
  };

  const handleDownloadSupabaseSql = () => {
    triggerBlobDownload(new Blob([buildSupabaseSql()], { type: 'text/sql' }), 'lumina-supabase-schema.sql');
    showToast('Schema SQL do Supabase baixado');
  };

  const handleCopySupabaseSql = async () => {
    try {
      await navigator.clipboard.writeText(buildSupabaseSql());
      showToast('Script SQL copiado — cole no SQL Editor do Supabase');
    } catch {
      handleDownloadSupabaseSql();
    }
  };

  const handleDownloadAwsPolicy = () => {
    const bucket = overview?.state.aws.bucket || 'lumina-media-prod';
    const policy = {
      Version: '2012-10-17',
      Statement: [
        {
          Sid: 'LuminaS3BucketCheck',
          Effect: 'Allow',
          Action: ['s3:ListBucket'],
          Resource: [`arn:aws:s3:::${bucket}`],
        },
        {
          Sid: 'LuminaS3MediaAccess',
          Effect: 'Allow',
          Action: ['s3:PutObject', 's3:GetObject', 's3:DeleteObject'],
          Resource: [`arn:aws:s3:::${bucket}/*`],
        },
      ],
    };
    triggerBlobDownload(
      new Blob([JSON.stringify(policy, null, 2)], { type: 'application/json' }),
      `aws-iam-policy-${bucket}.json`
    );
    showToast('Política IAM da AWS baixada');
  };

  const getAwsCorsJsonText = () => {
    const corsRules = [
      {
        AllowedHeaders: ['*'],
        AllowedMethods: ['GET', 'HEAD', 'PUT', 'POST', 'DELETE'],
        AllowedOrigins: ['*'],
        ExposeHeaders: ['ETag', 'Content-Length', 'Content-Type', 'Accept-Ranges'],
        MaxAgeSeconds: 3600,
      },
    ];
    return JSON.stringify(corsRules, null, 2);
  };

  const handleDownloadAwsCors = () => {
    const bucket = overview?.state.aws.bucket || 'lumina-media-prod';
    triggerBlobDownload(
      new Blob([getAwsCorsJsonText()], { type: 'application/json' }),
      `aws-s3-cors-${bucket}.json`
    );
    showToast('Regra CORS do S3 baixada — cole em Permissões > CORS no bucket');
  };

  const handleCopyAwsCors = async () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(getAwsCorsJsonText());
        showToast('Regra CORS do S3 copiada — cole em Permissões > CORS no bucket AWS');
        return;
      }
    } catch {
      // Fallback to download
    }
    handleDownloadAwsCors();
  };

  const handleDownloadFirebaseHostingConfig = () => {
    const gcp = overview?.state.gcp || DEFAULT_LOCAL_STATE.gcp;
    const fbConfig = {
      firestore: {
        database: gcp.firestoreDatabaseId,
        rules: 'firestore.rules',
      },
      hosting: {
        public: 'dist',
        ignore: ['firebase.json', '**/.*', '**/node_modules/**'],
        rewrites:
          gcp.hostingService === 'cloud-run'
            ? [
                {
                  source: '/api/**',
                  run: {
                    serviceId: 'lumina-app',
                    region: gcp.region || 'us-east1',
                  },
                },
                { source: '**', destination: '/index.html' },
              ]
            : [{ source: '**', destination: '/index.html' }],
      },
      _firebaserc: {
        projects: {
          default: gcp.projectId,
        },
      },
    };
    triggerBlobDownload(
      new Blob([JSON.stringify(fbConfig, null, 2)], { type: 'application/json' }),
      `firebase-${gcp.projectId}.json`
    );
    showToast('Configuração Firebase Hosting + Firestore baixada');
  };

  const handleDownloadCloudRunManifest = () => {
    const gcp = overview?.state.gcp || DEFAULT_LOCAL_STATE.gcp;
    const region = gcp.region || 'us-east1';
    const yaml = `# Cloud Build / Cloud Run Deploy — Lumina (${gcp.projectId})
steps:
  - name: 'gcr.io/cloud-builders/docker'
    args: ['build', '-t', 'gcr.io/${gcp.projectId}/lumina-app:$COMMIT_SHA', '.']
  - name: 'gcr.io/cloud-builders/docker'
    args: ['push', 'gcr.io/${gcp.projectId}/lumina-app:$COMMIT_SHA']
  - name: 'gcr.io/google.com/cloudsdktool/cloud-sdk'
    entrypoint: gcloud
    args:
      - 'run'
      - 'deploy'
      - 'lumina-app'
      - '--image=gcr.io/${gcp.projectId}/lumina-app:$COMMIT_SHA'
      - '--region=${region}'
      - '--platform=managed'
      - '--allow-unauthenticated'
      - '--port=3000'
      - '--set-env-vars=GCP_PROJECT_ID=${gcp.projectId},GCP_REGION=${region},GCS_BUCKET=${gcp.gcsBucket}'
images:
  - 'gcr.io/${gcp.projectId}/lumina-app:$COMMIT_SHA'
`;
    triggerBlobDownload(
      new Blob([yaml], { type: 'text/yaml' }),
      `cloudbuild-cloudrun-${gcp.projectId}.yaml`
    );
    showToast('Manifesto Cloud Run (cloudbuild.yaml) baixado');
  };

  const handleDownloadGcsCors = () => {
    const gcp = overview?.state.gcp || DEFAULT_LOCAL_STATE.gcp;
    const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';
    const origins = Array.from(
      new Set(
        [
          currentOrigin,
          gcp.hostingDomain ? `https://${gcp.hostingDomain}` : '',
          `https://${gcp.projectId}.web.app`,
          'http://localhost:3000',
        ].filter(Boolean)
      )
    );
    const cors = [
      {
        origin: origins,
        method: ['GET', 'HEAD', 'PUT', 'POST'],
        responseHeader: ['Content-Type', 'Content-Range', 'ETag'],
        maxAgeSeconds: 3600,
      },
    ];
    triggerBlobDownload(
      new Blob([JSON.stringify(cors, null, 2)], { type: 'application/json' }),
      `gcs-cors-${gcp.gcsBucket}.json`
    );
    showToast('Regra CORS do Google Cloud Storage baixada');
  };

  const handlePurgeCloudflareCache = async () => {
    const cf = overview?.state.cloudflare || DEFAULT_LOCAL_STATE.cloudflare!;
    setPurgingCloudflareCache(true);
    setCloudflareTestStatus(null);
    try {
      const serverToken = await ensureServerAdminToken();
      if (!serverToken) return;
      const res = await authFetch(
        '/api/admin/cloudflare/purge-cache',
        {
          method: 'POST',
          body: JSON.stringify({
            purgeEverything: true,
            zoneId: cf.zoneId,
          }),
        },
        serverToken
      );
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        statusLabel?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        const errMsg = data.error || 'Não foi possível purgar o cache na Cloudflare.';
        setCloudflareTestStatus(errMsg);
        showToast(errMsg);
        return;
      }
      const okMsg = data.statusLabel || 'Cache CDN Cloudflare purgado com sucesso!';
      setCloudflareTestStatus(okMsg);
      showToast('Cache CDN Cloudflare purgado!');
    } finally {
      setPurgingCloudflareCache(false);
    }
  };

  const handleConnectCloudflareR2ToS3 = () => {
    const cf = overview?.state.cloudflare || DEFAULT_LOCAL_STATE.cloudflare!;
    const cleanAccount = cf.accountId.trim().toLowerCase().replace(/[^a-f0-9]/g, '');
    if (!/^[a-f0-9]{32}$/.test(cleanAccount)) {
      const msg =
        'Informe o Account ID da Cloudflare (32 caracteres hex) para montar o endpoint R2 S3.';
      setCloudflareTestStatus(msg);
      showToast(msg);
      return;
    }
    const r2Endpoint = `https://${cleanAccount}.r2.cloudflarestorage.com`;
    const r2Bucket = (cf.r2Bucket || 'lumina-media').trim().toLowerCase();
    const nextCloudflare = {
      ...cf,
      accountId: cleanAccount,
      enabled: true,
      deliveryMode: 'r2-s3' as const,
      r2Bucket,
    };
    const nextAws = {
      ...(overview?.state.aws || DEFAULT_LOCAL_STATE.aws),
      region: 'auto',
      bucket: r2Bucket,
      endpoint: r2Endpoint,
      cloudFrontDomain: (cf.r2PublicDomain || cf.cdnMediaDomain || '').trim(),
      cloudFrontEnabled: Boolean((cf.r2PublicDomain || cf.cdnMediaDomain || '').trim()),
      s3Enabled: true,
    };
    setOverview((prev) =>
      prev
        ? {
            ...prev,
            state: {
              ...prev.state,
              cloudflare: nextCloudflare,
              aws: nextAws,
            },
          }
        : prev
    );
    void saveIntegrations({ cloudflare: nextCloudflare, aws: nextAws });
    setCloudflareTestStatus(
      `Bridge Cloudflare R2 aplicado ao S3 (${r2Endpoint} · bucket "${r2Bucket}" · região auto). Defina as chaves Access/Secret do token R2 em AWS_ACCESS_KEY_ID e AWS_SECRET_ACCESS_KEY.`
    );
  };

  const handleDownloadCloudflarePagesKit = () => {
    const cf = overview?.state.cloudflare || DEFAULT_LOCAL_STATE.cloudflare!;
    const projectName = (cf.pagesProjectName || 'lumina-social')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, '-') || 'lumina-social';
    const ttl = Math.min(31_536_000, Math.max(60, Number(cf.cacheTtlSeconds) || 86400));
    const domainNote = cf.siteDomain || `${projectName}.pages.dev`;
    const cdnHost = cf.cdnMediaDomain || `cdn.${cf.siteDomain || 'lumina.social'}`;

    const headersFile = `# Cloudflare Pages Edge Headers — Lumina
/assets/*
  Cache-Control: public, max-age=31536000, immutable
  Cloudflare-CDN-Cache-Control: public, max-age=31536000

/cdn/media/*
  Cache-Control: public, max-age=31536000, immutable
  Cloudflare-CDN-Cache-Control: public, max-age=${ttl}
  Access-Control-Allow-Origin: *
  Access-Control-Expose-Headers: Content-Length, Content-Range, Accept-Ranges, ETag

/api/media/file/*
  Cache-Control: public, max-age=31536000, immutable
  Cloudflare-CDN-Cache-Control: public, max-age=${ttl}
  Access-Control-Allow-Origin: *

/sw.js
  Cache-Control: no-cache, no-store, must-revalidate

/registerSW.js
  Cache-Control: no-cache, no-store, must-revalidate

/firebase-messaging-sw.js
  Cache-Control: no-cache, no-store, must-revalidate

/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
`;

    const redirectsFile = `# Cloudflare Pages SPA fallback
/* /index.html 200
`;

    const wranglerToml = `name = "${projectName}"
compatibility_date = "2026-01-01"
pages_build_output_dir = "dist"

# Opcional: vincule um bucket Cloudflare R2 para armazenamento S3 sem taxa de egress
# [[r2_buckets]]
# binding = "LUMINA_MEDIA"
# bucket_name = "${cf.r2Bucket || 'lumina-media'}"
`;

    const readmeMd = `# Hospedagem & CDN Cloudflare — Lumina

## 1. Hospedagem do Frontend no Cloudflare Pages
1. Rode \`npm run build\` para gerar a pasta \`dist/\`.
2. Copie \`public/_headers\` e \`public/_redirects\` para \`public/\` (incluídos neste pacote) e \`wrangler.toml\` para a raiz.
3. Conecte seu repositório no painel **Workers & Pages > Create > Pages** ou publique via CLI:
   \`npx wrangler pages deploy dist --project-name=${projectName}\`
4. Em **Custom domains**, conecte \`${domainNote}\`.

## 2. CDN Cloudflare para Mídias, Reels e Vídeos
1. No DNS da Cloudflare, crie um registro **CNAME** \`${cdnHost}\` apontando para o domínio do seu servidor Node/ShardCloud com **Proxy status: Proxied (nuvem laranja)** ativado.
2. Em **Caching > Configuration**, deixe o Caching Level em *Standard* — a Lumina envia \`CDN-Cache-Control: public, max-age=${ttl}\` e suporte completo a \`HTTP 206 Range\` em \`/cdn/media/*\`.
3. Opcional: defina \`CLOUDFLARE_API_TOKEN\` nos Segredos do servidor para validar a zona e purgar o cache direto pelo Painel ADM.
`;

    const zipBlob = createBrowserZipBlob([
      { name: 'public/_headers', content: headersFile },
      { name: 'public/_redirects', content: redirectsFile },
      { name: 'wrangler.toml', content: wranglerToml },
      { name: 'README-CLOUDFLARE.md', content: readmeMd },
    ]);
    triggerBlobDownload(zipBlob, `lumina-cloudflare-pages-${projectName}.zip`);
    showToast('Kit Cloudflare Pages & CDN (_headers, _redirects, wrangler.toml) baixado');
  };

  const handleDownloadEnvFile = () => {
    const cur = overview?.state || DEFAULT_LOCAL_STATE;
    const sanitizeEnvVal = (raw?: string) =>
      String(raw || '')
        .replace(/[\r\n]+/g, '')
        .trim();
    const quoteEnv = (val: string) =>
      val.includes(' ') || val.includes('#') ? `"${val.replace(/"/g, '\\"')}"` : val;

    const appUrl =
      typeof window !== 'undefined' && window.location.origin
        ? sanitizeEnvVal(window.location.origin)
        : '';
    const rawAnon = sanitizeEnvVal(cur.supabase.anonKey);
    const safeAnonKey =
      rawAnon && !/^sb_secret_/i.test(rawAnon) && !/service_role/i.test(rawAnon) ? rawAnon : '';

    const envContent = `# ==========================================================
# Lumina — Variáveis de Ambiente (.env)
# Preencha apenas as chaves secretas abaixo no seu servidor.
# Nunca compartilhe ou envie este arquivo preenchido para repositórios públicos.
# ==========================================================

# Runtime & Aplicação
PORT=3000
NODE_ENV=production
APP_URL=${quoteEnv(appUrl)}
GEMINI_API_KEY=

# Administração & Sessão
ADMIN_PASSCODE=
SESSION_SECRET=

# AWS S3, CloudFront & Protocolo S3 (ex.: Supabase Storage S3)
AWS_REGION=${quoteEnv(sanitizeEnvVal(cur.aws.region || 'us-east-2'))}
AWS_S3_BUCKET=${quoteEnv(sanitizeEnvVal(cur.aws.bucket))}
AWS_S3_ENDPOINT=${quoteEnv(sanitizeEnvVal(cur.aws.endpoint || ''))}
AWS_CLOUDFRONT_DOMAIN=${quoteEnv(sanitizeEnvVal(cur.aws.cloudFrontDomain))}
AWS_ACCESS_KEY_ID=
AWS_SECRET_ACCESS_KEY=
AWS_SESSION_TOKEN=
VITE_S3_API_URL=

# Supabase (Servidor e Cliente VITE_)
SUPABASE_URL=${quoteEnv(sanitizeEnvVal(cur.supabase.projectUrl))}
SUPABASE_ANON_KEY=${quoteEnv(safeAnonKey)}
SUPABASE_SERVICE_ROLE_KEY=
VITE_SUPABASE_URL=${quoteEnv(sanitizeEnvVal(cur.supabase.projectUrl))}
VITE_SUPABASE_ANON_KEY=${quoteEnv(safeAnonKey)}

# Google Cloud Platform (Servidor)
GCP_PROJECT_ID=${quoteEnv(sanitizeEnvVal(cur.gcp.projectId))}
GCP_REGION=${quoteEnv(sanitizeEnvVal(cur.gcp.region || 'us-east1'))}
GCS_BUCKET=${quoteEnv(sanitizeEnvVal(cur.gcp.gcsBucket))}
GCP_HOSTING_DOMAIN=${quoteEnv(sanitizeEnvVal(cur.gcp.hostingDomain))}
GCP_CLIENT_EMAIL=
GCP_PRIVATE_KEY=
GCP_SERVICE_ACCOUNT_JSON=
FIREBASE_VAPID_KEY=${quoteEnv(sanitizeEnvVal(cur.fcm?.vapidKey))}
VITE_FIREBASE_VAPID_KEY=${quoteEnv(sanitizeEnvVal(cur.fcm?.vapidKey))}

# WordPress Auto-Hospedado
WORDPRESS_SITE_URL=${quoteEnv(sanitizeEnvVal(cur.wordpress.siteUrl))}
WORDPRESS_APP_USER=
WORDPRESS_APP_PASSWORD=

# Cloudflare Hosting (Pages), Edge CDN & R2
CLOUDFLARE_API_TOKEN=
CLOUDFLARE_ACCOUNT_ID=${quoteEnv(sanitizeEnvVal(cur.cloudflare?.accountId))}
CLOUDFLARE_ZONE_ID=${quoteEnv(sanitizeEnvVal(cur.cloudflare?.zoneId))}
CLOUDFLARE_CDN_DOMAIN=${quoteEnv(sanitizeEnvVal(cur.cloudflare?.cdnMediaDomain))}
`;

    triggerBlobDownload(new Blob([envContent], { type: 'text/plain;charset=utf-8' }), '.env');
    showToast('Arquivo .env baixado com as variáveis da Lumina');
  };

  const handleDownloadWordPressPluginZip = () => {
    const entries = buildWordPressPluginEntries({
      siteTitle: overview?.state.wordpress.siteTitle || 'Lumina Editorial WP',
      siteVersion: overview?.state.site.version || LUMINA_CURRENT_RELEASE_VERSION,
    });
    const blob = createBrowserZipBlob(entries);
    triggerBlobDownload(blob, 'lumina-bridge-plugin.zip');
    showToast('Plugin Bridge (.zip) pronto para enviar em Plugins > Adicionar novo');
  };

  const handleExportWordPressWxr = () => {
    const rawSiteUrl = (overview?.state.wordpress.siteUrl || '').trim() || 'https://meudominio.com.br';
    const siteUrl = rawSiteUrl.replace(/\/+$/, '');
    const title = overview?.state.wordpress.siteTitle || 'Lumina Editorial WP';
    const nowRfc = new Date().toUTCString();

    const authorMap = new Map<string, { id: number; login: string; displayName: string }>();
    const resolvePostAuthor = (postAuthorId: string, postAuthorUid?: string) => {
      const user = allUsers.find(
        (u) => u.id === postAuthorId || (postAuthorUid && u.uid === postAuthorUid)
      );
      const login = toWpSlug(user?.username || 'admin', 'admin').replace(/-/g, '_');
      const existing = authorMap.get(login);
      if (existing) return existing;
      const entry = {
        id: authorMap.size + 1,
        login,
        displayName: user?.displayName || user?.username || 'Administrador Lumina',
      };
      authorMap.set(login, entry);
      return entry;
    };

    const itemsXml = allPosts
      .map((post, index) => {
        const wpPostId = index + 1;
        const author = resolvePostAuthor(post.authorId, post.authorUid);
        const pubDate = new Date(post.createdAt || Date.now()).toUTCString();
        const wpDate = formatWpDateTime(post.createdAt || Date.now());
        const postTitle = (post.caption || '').trim().slice(0, 72) || `Publicação ${wpPostId}`;
        const postSlug = toWpSlug(postTitle, `post-${wpPostId}`);
        const catLabel = (post.category || 'Geral').trim();
        const catSlug = toWpSlug(catLabel, 'geral');
        const firstMediaUrl = (post.media[0]?.url || '').trim();
        const isHttpMedia = /^https?:\/\//i.test(firstMediaUrl);
        const imgTag = isHttpMedia
          ? `<p><img src="${escapeXml(firstMediaUrl)}" alt="${escapeXml(postTitle)}" /></p>`
          : '';
        const bodyHtml = `${imgTag}<p>${escapeXml(post.caption || '')}</p>`;
        const postLink = `${siteUrl}/${postSlug}/`;

        return `  <item>
    <title>${escapeXml(postTitle)}</title>
    <link>${escapeXml(postLink)}</link>
    <pubDate>${pubDate}</pubDate>
    <dc:creator><![CDATA[${escapeCdata(author.login)}]]></dc:creator>
    <guid isPermaLink="false">${escapeXml(`${siteUrl}/?p=${wpPostId}`)}</guid>
    <description></description>
    <content:encoded><![CDATA[${escapeCdata(bodyHtml)}]]></content:encoded>
    <excerpt:encoded><![CDATA[]]></excerpt:encoded>
    <wp:post_id>${wpPostId}</wp:post_id>
    <wp:post_date><![CDATA[${wpDate}]]></wp:post_date>
    <wp:post_date_gmt><![CDATA[${wpDate}]]></wp:post_date_gmt>
    <wp:post_modified><![CDATA[${wpDate}]]></wp:post_modified>
    <wp:post_modified_gmt><![CDATA[${wpDate}]]></wp:post_modified_gmt>
    <wp:comment_status><![CDATA[open]]></wp:comment_status>
    <wp:ping_status><![CDATA[open]]></wp:ping_status>
    <wp:post_name><![CDATA[${escapeCdata(postSlug)}]]></wp:post_name>
    <wp:status><![CDATA[publish]]></wp:status>
    <wp:post_parent>0</wp:post_parent>
    <wp:menu_order>0</wp:menu_order>
    <wp:post_type><![CDATA[post]]></wp:post_type>
    <wp:post_password><![CDATA[]]></wp:post_password>
    <wp:is_sticky>0</wp:is_sticky>
    <category domain="category" nicename="${escapeXml(catSlug)}"><![CDATA[${escapeCdata(catLabel)}]]></category>
  </item>`;
      })
      .join('\n');

    if (authorMap.size === 0) {
      authorMap.set('admin', { id: 1, login: 'admin', displayName: 'Administrador Lumina' });
    }

    const authorsXml = Array.from(authorMap.values())
      .map(
        (a) => `  <wp:author>
    <wp:author_id>${a.id}</wp:author_id>
    <wp:author_login><![CDATA[${escapeCdata(a.login)}]]></wp:author_login>
    <wp:author_email><![CDATA[${escapeCdata(`${a.login}@lumina.local`)}]]></wp:author_email>
    <wp:author_display_name><![CDATA[${escapeCdata(a.displayName)}]]></wp:author_display_name>
    <wp:author_first_name><![CDATA[]]></wp:author_first_name>
    <wp:author_last_name><![CDATA[]]></wp:author_last_name>
  </wp:author>`
      )
      .join('\n');

    const wxr = `<?xml version="1.0" encoding="UTF-8" ?>
<!-- WordPress eXtended RSS (WXR 1.2) gerado pela plataforma Lumina -->
<rss version="2.0"
  xmlns:excerpt="http://wordpress.org/export/1.2/excerpt/"
  xmlns:content="http://purl.org/rss/1.0/modules/content/"
  xmlns:wfw="http://wellformedweb.org/CommentAPI/"
  xmlns:dc="http://purl.org/dc/elements/1.1/"
  xmlns:wp="http://wordpress.org/export/1.2/">
<channel>
  <title>${escapeXml(title)}</title>
  <link>${escapeXml(siteUrl)}</link>
  <description>${escapeXml(`Exportação de conteúdo ${title}`)}</description>
  <pubDate>${nowRfc}</pubDate>
  <language>pt-BR</language>
  <wp:wxr_version>1.2</wp:wxr_version>
  <wp:base_site_url>${escapeXml(siteUrl)}</wp:base_site_url>
  <wp:base_blog_url>${escapeXml(siteUrl)}</wp:base_blog_url>
${authorsXml}
  <generator>https://wordpress.org/?v=6.7</generator>
${itemsXml}
</channel>
</rss>`;

    triggerBlobDownload(
      new Blob([wxr], { type: 'text/xml;charset=utf-8' }),
      'lumina-wordpress-wxr.xml'
    );
    showToast('Arquivo WXR (.xml) exportado no padrão WordPress 1.2');
  };

  // Render Admin Auth Gate if not authenticated
  if (!adminToken) {
    const signedWrongGoogleAccount =
      Boolean(firebaseUser) && !isExclusiveAdminUser(firebaseUser);
    const signedWrongAppAccount =
      isAuthenticated &&
      !isExclusiveAdmin &&
      !isExclusiveAdminUser(firebaseUser) &&
      currentUser.email?.toLowerCase() !== effectiveAdminEmail.toLowerCase() &&
      currentUser.email?.toLowerCase() !== ADMIN_EMAIL.toLowerCase();
    const isAdminGoogleReady = isExclusiveAdminUser(firebaseUser);

    if (signedWrongAppAccount) {
      return (
        <div className="mx-auto flex min-h-[calc(100vh-6rem)] w-full max-w-md items-center justify-center px-4 py-10">
          <div className="w-full space-y-4 rounded-2xl border border-zinc-200 bg-white p-6 text-center dark:border-zinc-800 dark:bg-zinc-950">
            <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400">
              <Shield className="h-5 w-5" />
            </span>
            <h1 className="text-base font-bold text-zinc-950 dark:text-white">
              Acesso restrito ao administrador
            </h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              O Painel ADM é exclusivo para a conta <strong>{effectiveAdminEmail}</strong>.
            </p>
            <button
              type="button"
              onClick={() => setActiveNav('feed')}
              className="h-10 w-full rounded-xl bg-zinc-950 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950"
            >
              Voltar para o Feed
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="mx-auto flex min-h-[calc(100vh-6rem)] w-full max-w-md items-center justify-center px-4 py-10">
        <div className="w-full space-y-5 rounded-2xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-950">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-zinc-950 text-white dark:bg-white dark:text-zinc-950">
              <Shield className="h-5 w-5" />
            </span>
            <div>
              <h1 className="text-lg font-bold text-zinc-950 dark:text-white">
                Painel Administrativo Exclusivo
              </h1>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Acesso restrito ao administrador autorizado
              </p>
            </div>
          </div>

          {authStatus.loading ? (
            <div className="py-8 text-center text-xs text-zinc-500">
              Verificando credenciais do servidor...
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3.5 text-xs dark:border-zinc-800 dark:bg-zinc-900/70">
                <p className="font-semibold text-zinc-900 dark:text-zinc-100">
                  Conta Administradora Vinculada
                </p>
                <p className="mt-1 font-mono text-zinc-600 dark:text-zinc-300">
                  {effectiveAdminEmail}
                </p>
                <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                  Somente a conta administradora configurada tem acesso ao painel e às configurações da hospedagem.
                </p>
              </div>

              {signedWrongGoogleAccount && (
                <div className="rounded-xl border border-rose-500/30 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 dark:bg-rose-950/30 dark:text-rose-200">
                  A conta atual (<strong>{firebaseUser?.email}</strong>) não possui permissão de administrador. Entre com <strong>{ADMIN_EMAIL}</strong>.
                </div>
              )}

              {authError && (
                <div className="space-y-2.5 rounded-xl border border-rose-500/30 bg-rose-50 px-3.5 py-3 text-xs font-medium text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
                  <p>{authError}</p>
                </div>
              )}

              <button
                type="button"
                disabled={firebaseAdminLoading}
                onClick={() => void handleExclusiveGoogleAdminLogin()}
                className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-sky-600 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
              >
                <Cloud className="h-4 w-4" />
                <span>
                  {firebaseAdminLoading
                    ? 'Autenticando administrador...'
                    : isAdminGoogleReady
                    ? 'Entrar diretamente como Administrador'
                    : 'Entrar com Google (dadaniel14hiphop.com@gmail.com)'}
                </span>
              </button>

              {typeof window !== 'undefined' && window.self === window.top && !isAdminGoogleReady && (
                <button
                  type="button"
                  disabled={firebaseAdminLoading}
                  onClick={() => void handleExclusiveGoogleRedirectLogin()}
                  className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  <Globe className="h-3.5 w-3.5 text-sky-500" />
                  <span>Usar redirecionamento Google (se o pop-up falhar)</span>
                </button>
              )}

              {(isAdminGoogleReady || (authStatus.serverAvailable && (authStatus.claimed || authStatus.envConfigured))) && (
              <div className="border-t border-zinc-200 pt-4 dark:border-zinc-800">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                      {!authStatus.claimed && !authStatus.envConfigured
                        ? 'Definir senha de ADM para esta conta'
                        : 'Entrar com senha de ADM'}
                    </p>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      Vinculada exclusivamente a {ADMIN_EMAIL}
                    </p>
                  </div>
                  {isAdminGoogleReady && !authStatus.claimed && !authStatus.envConfigured && (
                    <button
                      type="button"
                      onClick={() => {
                        const generated = generateStrongPasscode();
                        setPasscodeInput(generated);
                        setConfirmInput(generated);
                        setShowPasscode(true);
                        showToast('Senha forte gerada! Copie e clique em Salvar senha e entrar.');
                      }}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-zinc-950 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>Gerar senha</span>
                    </button>
                  )}
                </div>

                <form onSubmit={handleAuthSubmit} className="space-y-3">
                  <label className="block space-y-1.5">
                    <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                      {!authStatus.claimed && !authStatus.envConfigured
                        ? 'Nova senha de Administrador'
                        : 'Senha de Administrador'}
                    </span>
                    <div className="flex items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 px-3 dark:border-zinc-800 dark:bg-zinc-900">
                      <KeyRound className="h-4 w-4 text-zinc-400" />
                      <input
                        type={showPasscode ? 'text' : 'password'}
                        value={passcodeInput}
                        onChange={(e) => setPasscodeInput(e.target.value)}
                        placeholder="Mínimo 6 caracteres"
                        className="h-10 flex-1 bg-transparent font-mono text-sm text-zinc-950 focus:outline-none dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPasscode((v) => !v)}
                        aria-label={showPasscode ? 'Ocultar senha' : 'Mostrar senha'}
                        className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                      >
                        {showPasscode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                      {passcodeInput && (
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard?.writeText(passcodeInput);
                            showToast('Senha copiada para a área de transferência');
                          }}
                          aria-label="Copiar senha"
                          className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                        >
                          <Copy className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </label>

                  {!authStatus.claimed && !authStatus.envConfigured && (
                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                        Confirmar senha de Administrador
                      </span>
                      <div className="flex items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 px-3 dark:border-zinc-800 dark:bg-zinc-900">
                        <Lock className="h-4 w-4 text-zinc-400" />
                        <input
                          type={showPasscode ? 'text' : 'password'}
                          value={confirmInput}
                          onChange={(e) => setConfirmInput(e.target.value)}
                          placeholder="Repita a senha"
                          className="h-10 flex-1 bg-transparent font-mono text-sm text-zinc-950 focus:outline-none dark:text-white"
                        />
                      </div>
                    </label>
                  )}

                  <button
                    type="submit"
                    disabled={authSubmitting}
                    className="h-10 w-full rounded-xl bg-zinc-950 text-xs font-semibold text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-white dark:text-zinc-950"
                  >
                    {authSubmitting
                      ? 'Validando...'
                      : !authStatus.claimed && !authStatus.envConfigured
                      ? 'Salvar senha de ADM e entrar'
                      : 'Entrar com senha de ADM'}
                  </button>

                  {authStatus.serverAvailable && authStatus.claimed && !authStatus.envConfigured && (
                    <button
                      type="button"
                      disabled={firebaseAdminLoading}
                      onClick={() => void handleExclusiveGoogleAdminLogin()}
                      className="h-9 w-full rounded-xl border border-zinc-200 bg-zinc-50 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
                    >
                      Esqueci a senha — entrar com Google ({ADMIN_EMAIL}) para redefinir
                    </button>
                  )}
                </form>
              </div>
              )}

              {!authStatus.serverAvailable && (
                <div className="space-y-2 rounded-xl border border-amber-500/30 bg-amber-50 p-3.5 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                  <p className="font-semibold">
                    Hospedagem estática · Projeto Firebase: <span className="font-mono">{FIREBASE_PROJECT_ID}</span>
                  </p>
                  <p>
                    Para usar o login Google neste endereço, confirme que o domínio abaixo (sem https://) está adicionado no projeto{' '}
                    <strong className="font-mono">{FIREBASE_PROJECT_ID}</strong> em{' '}
                    <strong>Firebase Console → Authentication → Settings → Authorized domains</strong>, ou defina/use sua senha de ADM acima:
                  </p>
                  {typeof window !== 'undefined' && (
                    <div className="flex items-center justify-between gap-2 rounded-lg bg-white/80 px-2.5 py-1.5 font-mono text-[11px] text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100">
                      <span className="truncate">{window.location.hostname}</span>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(window.location.hostname);
                          showToast('Domínio copiado!');
                        }}
                        className="shrink-0 font-sans font-semibold text-sky-600 hover:underline dark:text-sky-400"
                      >
                        Copiar
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  const state = overview?.state;

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6">
      {/* Top Bar */}
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-zinc-200 pb-4 dark:border-zinc-800">
        <div>
          <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
            Lumina Admin · v{state?.site.version || LUMINA_CURRENT_RELEASE_VERSION} · Exclusivo ({effectiveAdminEmail})
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-950 dark:text-white">
            Painel Administrativo e Infraestrutura
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(updateCheck?.hasUpdate || availableSiteUpdate?.hasUpdate) && (
            <button
              type="button"
              onClick={() => setActiveTab('updates')}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3.5 text-xs font-semibold text-sky-700 transition-colors hover:bg-sky-100 dark:border-sky-800/60 dark:bg-sky-950/40 dark:text-sky-300 dark:hover:bg-sky-950/70"
            >
              <ArrowDownToLine className="h-3.5 w-3.5 shrink-0" />
              <span className="tabular-nums">
                Nova versão v{(updateCheck || availableSiteUpdate)?.latestVersion}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => loadOverview()}
            disabled={loadingOverview}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-zinc-200 px-3.5 text-xs font-semibold text-zinc-800 hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-900"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingOverview ? 'animate-spin' : ''}`} />
            <span>Atualizar dados</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setManualLock(true);
              setAdminToken(null);
              setAdminMemoryToken(null);
            }}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-zinc-100 px-3.5 text-xs font-semibold text-zinc-800 hover:bg-zinc-200 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Bloquear painel</span>
          </button>
        </div>
      </header>

      {/* Segmented Navigation Tabs */}
      <div
        role="tablist"
        aria-label="Seções administrativas"
        className="no-scrollbar mb-6 flex items-center gap-1 overflow-x-auto rounded-xl bg-zinc-100 p-1 dark:bg-zinc-900"
      >
        {[
          { id: 'users' as const, label: 'Usuários', icon: Shield },
          { id: 'invites' as const, label: 'Convites & Regras', icon: UserPlus },
          { id: 'integrations' as const, label: 'Nuvem & Bancos', icon: Database },
          { id: 'updates' as const, label: 'Atualizações do Site', icon: ArrowDownToLine },
          { id: 'wordpress' as const, label: 'WordPress Auto-Hospedado', icon: Server },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          const showUpdateAlert = tab.id === 'updates' && Boolean(updateCheck?.hasUpdate);
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
                active
                  ? 'bg-white text-zinc-950 shadow-xs dark:bg-zinc-800 dark:text-white'
                  : 'text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{tab.label}</span>
              {showUpdateAlert && (
                <span
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-600 dark:text-sky-400"
                  aria-label="Nova atualização disponível"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-sky-500" />
                  Nova
                </span>
              )}
            </button>
          );
        })}
      </div>

      {updateCheck?.hasUpdate && activeTab !== 'updates' && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-500/35 bg-sky-50/80 px-4 py-3 dark:border-sky-500/30 dark:bg-sky-950/25">
          <div className="flex min-w-0 items-center gap-2.5">
            <ArrowDownToLine className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
            <p className="truncate text-xs font-semibold text-sky-950 dark:text-sky-100">
              Nova atualização disponível:{' '}
              <span className="font-mono tabular-nums">v{updateCheck.latestVersion}</span>
              {' · '}
              Canal {updateCheck.channel === 'beta' ? 'Beta' : 'Estável'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab('updates')}
            className="inline-flex h-8 shrink-0 items-center rounded-lg bg-sky-600 px-3 text-xs font-semibold text-white hover:bg-sky-700"
          >
            Ver atualização
          </button>
        </div>
      )}

      {/* TAB 1: USERS MANAGEMENT */}
      {activeTab === 'users' && (
        <div className="space-y-6">
          {/* Metrics Strip */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: `Contas registradas (${userStats.real} reais)`, value: userStats.total },
              { label: 'Com selo verificado', value: userStats.verified },
              { label: 'Perfis impulsionados', value: userStats.boosted },
              { label: 'Contas restritas', value: userStats.restricted },
            ].map((metric) => (
              <div
                key={metric.label}
                className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950"
              >
                <p className="text-xs text-zinc-500 dark:text-zinc-400">{metric.label}</p>
                <p className="mt-1 text-2xl font-bold text-zinc-950 tabular-nums dark:text-white">
                  {metric.value}
                </p>
              </div>
            ))}
          </div>

          {/* Firestore Demo Migration Card */}
          <div className="flex flex-col gap-3 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2">
                <Cloud className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                <p className="text-sm font-semibold text-zinc-950 dark:text-white">
                  Migrar usuários demo para Firestore
                </p>
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Publica perfis, posts e stories demo no banco Firestore para ficarem visíveis em qualquer dispositivo.
              </p>
              {demoMigrationStatus.lastResult && (
                <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                  Última execução: {demoMigrationStatus.lastResult.profilesMigrated} perfis,{' '}
                  {demoMigrationStatus.lastResult.postsMigrated} posts e{' '}
                  {demoMigrationStatus.lastResult.storiesMigrated} stories migrados (
                  {demoMigrationStatus.lastResult.skipped} ignorados/já existentes).
                </p>
              )}
              {demoMigrationStatus.error && (
                <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
                  {demoMigrationStatus.error}
                </p>
              )}
            </div>
            <button
              type="button"
              disabled={demoMigrationStatus.running}
              onClick={() => void migrateDemoToFirestore()}
              className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${demoMigrationStatus.running ? 'animate-spin' : ''}`}
              />
              <span>
                {demoMigrationStatus.running
                  ? 'Migrando para Firestore...'
                  : 'Migrar usuários demo para Firestore'}
              </span>
            </button>
          </div>

          {/* Cloud Sync Hint if admin unlocked without Google Firebase Auth */}
          {!isExclusiveAdminUser(firebaseUser) && (
            <div className="flex flex-col gap-3 rounded-2xl border border-amber-500/30 bg-amber-50 p-4 dark:bg-amber-950/25 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 space-y-0.5">
                <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                  Conecte sua conta Google Admin ({ADMIN_EMAIL}) para sincronizar perfis reais, selo verificado e impulsionamento no Firestore entre dispositivos.
                </p>
                <p className="text-[11px] text-amber-800/80 dark:text-amber-300/80">
                  Sem o login Google Admin, as alterações ficam salvas neste servidor/navegador, mas perfis exclusivos do Firestore não são gravados na nuvem.
                </p>
              </div>
              <button
                type="button"
                disabled={firebaseAdminLoading}
                onClick={() => void handleExclusiveGoogleAdminLogin()}
                className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-amber-600 px-3.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
              >
                <Cloud className="h-3.5 w-3.5" />
                <span>{firebaseAdminLoading ? 'Conectando...' : 'Conectar Google Admin'}</span>
              </button>
            </div>
          )}

          {/* Search & Filter */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-1 items-center gap-2 rounded-xl border border-zinc-200 bg-white px-3 dark:border-zinc-800 dark:bg-zinc-950">
              <Search className="h-4 w-4 text-zinc-400" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Filtrar por @usuario ou nome..."
                className="h-10 flex-1 bg-transparent text-sm text-zinc-950 focus:outline-none dark:text-white"
              />
            </div>

            <div className="no-scrollbar flex items-center gap-1 overflow-x-auto rounded-xl bg-zinc-100 p-1 dark:bg-zinc-900">
              {[
                { id: 'all' as const, label: 'Todos' },
                { id: 'real' as const, label: `Contas reais (${userStats.real})` },
                { id: 'demo' as const, label: `Demo (${userStats.total - userStats.real})` },
                { id: 'verified' as const, label: 'Verificados' },
                { id: 'boosted' as const, label: 'Impulsionados' },
                { id: 'restricted' as const, label: 'Restritos' },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setUserFilter(f.id)}
                  className={`shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    userFilter === f.id
                      ? 'bg-white text-zinc-950 shadow-xs dark:bg-zinc-800 dark:text-white'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {/* Users Table */}
          <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
            {confirmDeleteUserId && (() => {
              const targetUser = allUsers.find((u) => u.id === confirmDeleteUserId);
              if (!targetUser) return null;
              const isBusy = deletingUserId === targetUser.id;
              return (
                <div
                  className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
                  role="dialog"
                  aria-modal="true"
                  aria-label="Confirmar exclusão de perfil"
                  onClick={() => {
                    if (!isBusy) setConfirmDeleteUserId(null);
                  }}
                >
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="w-full max-w-md space-y-4 rounded-2xl border border-rose-200 bg-white p-5 shadow-2xl dark:border-rose-900/50 dark:bg-zinc-950"
                  >
                    <div className="flex items-start gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400">
                        <AlertTriangle className="h-5 w-5" />
                      </span>
                      <div className="space-y-1">
                        <h3 className="text-sm font-bold text-zinc-950 dark:text-white">
                          Excluir perfil permanentemente?
                        </h3>
                        <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                          Você está prestes a excluir <strong>@{targetUser.username}</strong> ({targetUser.displayName}) junto com publicações, stories, comentários e registros associados. Esta ação não pode ser desfeita.
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmDeleteUserId(null)}
                        className="h-9 rounded-xl border border-zinc-300 bg-white px-4 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={async () => {
                          setDeletingUserId(targetUser.id);
                          try {
                            await deleteUserByAdmin(targetUser.id, adminToken);
                          } finally {
                            setDeletingUserId(null);
                            setConfirmDeleteUserId(null);
                          }
                        }}
                        className="h-9 rounded-xl bg-rose-600 px-4 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                      >
                        {isBusy ? 'Excluindo...' : 'Confirmar exclusão'}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()}
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-zinc-200 text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                    <th className="px-4 py-3 font-semibold">Usuário</th>
                    <th className="px-4 py-3 font-semibold text-right">Seguidores</th>
                    <th className="px-4 py-3 font-semibold text-right">Posts</th>
                    <th className="px-4 py-3 font-semibold">Situação</th>
                    <th className="px-4 py-3 font-semibold text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                  {filteredUsers.length === 0 && (
                    <tr>
                      <td
                        colSpan={5}
                        className="px-4 py-8 text-center text-xs text-zinc-500 dark:text-zinc-400"
                      >
                        Nenhum usuário encontrado neste filtro.
                      </td>
                    </tr>
                  )}
                  {filteredUsers.map((user) => {
                    const userPostsCount = allPosts.filter(
                      (p) =>
                        p.authorId === user.id ||
                        (user.uid && (p.authorId === user.uid || p.authorUid === user.uid))
                    ).length;
                    const statusParts: string[] = [];
                    statusParts.push(user.restricted ? 'Restrito' : 'Ativo');
                    if (user.verified) statusParts.push('Selo verificado');
                    if (user.boosted) statusParts.push('Impulsionado');
                    const cleanHandle = user.username.trim().toLowerCase().replace(/^@/, '');
                    const cleanEmail = (user.email || '').trim().toLowerCase();
                    const isProtectedAdmin =
                      user.id === currentUser.id ||
                      user.id === 'admin_daniel' ||
                      (user.uid && user.uid === currentUser.uid) ||
                      cleanHandle === 'dadaniel14hiphop' ||
                      cleanEmail === ADMIN_EMAIL.toLowerCase() ||
                      cleanEmail === effectiveAdminEmail.toLowerCase();

                    return (
                      <tr
                        key={user.id}
                        className="hover:bg-zinc-50/80 dark:hover:bg-zinc-900/40"
                      >
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => openProfile(user.id)}
                            className="flex items-center gap-3 text-left"
                          >
                            <AvatarRing
                              src={user.avatarUrl}
                              alt={user.username}
                              size="sm"
                              showOnlineIndicator={isUserEffectivelyOnline(user, currentUser.id)}
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1">
                                <span className="font-semibold text-zinc-950 hover:underline dark:text-white">
                                  @{user.username}
                                </span>
                                {user.verified && (
                                  <BadgeCheck className="h-4 w-4 text-sky-500" />
                                )}
                              </div>
                              <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                                {user.displayName}
                                {' · '}
                                <span className={user.isDemoSeed ? 'text-zinc-400' : 'font-medium text-emerald-600 dark:text-emerald-400'}>
                                  {user.isDemoSeed ? 'Demo' : 'Conta real'}
                                </span>
                                {user.id === currentUser.id ? ' · Sessão atual' : ''}
                              </p>
                            </div>
                          </button>
                        </td>

                        <td className="px-4 py-3 text-right font-mono text-xs text-zinc-700 tabular-nums dark:text-zinc-300">
                          {formatCompactCount(user.followers.length)}
                        </td>

                        <td className="px-4 py-3 text-right font-mono text-xs text-zinc-700 tabular-nums dark:text-zinc-300">
                          {userPostsCount}
                        </td>

                        <td className="px-4 py-3">
                          <span
                            className={`text-xs font-medium ${
                              user.restricted
                                ? 'text-rose-600 dark:text-rose-400'
                                : user.boosted
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            {statusParts.join(' · ')}
                          </span>
                        </td>

                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => toggleVerifyUser(user.id, adminToken)}
                              className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                                user.verified
                                  ? 'border-sky-500/40 bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300'
                                  : 'border-zinc-200 text-zinc-700 hover:bg-zinc-100 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900'
                              }`}
                            >
                              <BadgeCheck className="h-3.5 w-3.5" />
                              <span>{user.verified ? 'Verificado' : 'Verificar'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => toggleBoostUser(user.id, adminToken)}
                              className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                                user.boosted
                                  ? 'border-amber-500/40 bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                                  : 'border-zinc-200 text-zinc-700 hover:bg-zinc-100 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900'
                              }`}
                            >
                              <TrendingUp className="h-3.5 w-3.5" />
                              <span>{user.boosted ? 'Impulsionado' : 'Impulsionar'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => toggleRestrictUser(user.id, adminToken)}
                              className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                                user.restricted
                                  ? 'border-rose-500/40 bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300'
                                  : 'border-zinc-200 text-zinc-700 hover:bg-zinc-100 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900'
                              }`}
                            >
                              <Ban className="h-3.5 w-3.5" />
                              <span>{user.restricted ? 'Liberar' : 'Restringir'}</span>
                            </button>

                            <button
                              type="button"
                              disabled={Boolean(isProtectedAdmin) || deletingUserId === user.id}
                              onClick={() =>
                                setConfirmDeleteUserId((prev) =>
                                  prev === user.id ? null : user.id
                                )
                              }
                              title={
                                isProtectedAdmin
                                  ? 'Conta administrativa protegida'
                                  : `Deletar @${user.username}`
                              }
                              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-rose-200 px-2.5 text-xs font-semibold text-rose-600 transition-colors hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-rose-900/50 dark:text-rose-400 dark:hover:bg-rose-950/40"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>Deletar</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 1B: INVITES, VIDEO RULES & REAL USERS TARGETING */}
      {activeTab === 'invites' && state && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {/* Left 2 Columns: Send Invites & History */}
          <div className="space-y-6 lg:col-span-2">
            {/* Create & Send Invite Card */}
            <section className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
              <div className="flex items-center gap-3 border-b border-zinc-100 pb-4 dark:border-zinc-900">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400">
                  <UserPlus className="h-5 w-5" />
                </span>
                <div>
                  <h2 className="text-base font-bold text-zinc-950 dark:text-white">
                    Enviar Convites para Novos Usuários
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Gere links exclusivos de cadastro com código e e-mail pré-preenchidos para novos membros reais.
                  </p>
                </div>
              </div>

              <form onSubmit={handleCreateInvite} className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <label className="block space-y-1 sm:col-span-2">
                    <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                      E-mail do convidado
                    </span>
                    <input
                      type="email"
                      required
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder="novo.membro@dominio.com.br"
                      className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                      Validade (dias)
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={90}
                      value={inviteDays}
                      onChange={(e) => setInviteDays(Math.max(1, Number(e.target.value) || 7))}
                      className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-950 tabular-nums dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                      Nome sugerido (opcional)
                    </span>
                    <input
                      type="text"
                      value={inviteName}
                      onChange={(e) => setInviteName(e.target.value)}
                      placeholder="Ex: Juliana Martins"
                      className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                    />
                  </label>

                  <label className="flex cursor-pointer items-center justify-between self-end rounded-xl border border-zinc-200 px-3 py-2.5 text-xs font-medium text-zinc-800 dark:border-zinc-800 dark:text-zinc-200">
                    <span>Conceder selo verificado ao cadastrar</span>
                    <input
                      type="checkbox"
                      checked={inviteVerified}
                      onChange={(e) => setInviteVerified(e.target.checked)}
                      className="h-4 w-4 accent-sky-600"
                    />
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={sendingInvite || !inviteEmail.trim()}
                  className="inline-flex h-10 items-center gap-2 rounded-xl bg-sky-600 px-5 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>{sendingInvite ? 'Gerando convite...' : 'Gerar convite de cadastro'}</span>
                </button>
              </form>
            </section>

            {/* Invites List */}
            <section className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
              <div className="mb-4 flex items-center justify-between">
                <h3 className="text-sm font-bold text-zinc-950 dark:text-white">
                  Convites Emitidos ({invites.length})
                </h3>
                <span className="text-xs text-zinc-500 dark:text-zinc-400">
                  Link funciona mesmo em hospedagem estática
                </span>
              </div>

              {invites.length === 0 ? (
                <p className="py-6 text-center text-xs text-zinc-500 dark:text-zinc-400">
                  Nenhum convite gerado ainda. Preencha o e-mail acima para convidar um usuário real.
                </p>
              ) : (
                <div className="divide-y divide-zinc-100 dark:divide-zinc-900">
                  {invites.map((inv) => {
                    const shareUrl = buildInviteShareUrl(inv);
                    const expired = inv.status === 'pending' && Date.now() > inv.expiresAt;
                    const statusText =
                      inv.status === 'accepted'
                        ? 'Cadastrado'
                        : inv.status === 'revoked'
                        ? 'Revogado'
                        : expired
                        ? 'Expirado'
                        : 'Pendente';
                    const mailSubject = encodeURIComponent('Convite para participar da Lumina');
                    const mailBody = encodeURIComponent(
                      `Olá${inv.invitedName ? ` ${inv.invitedName}` : ''}!\n\nVocê recebeu um convite para criar sua conta na Lumina.\n\nCódigo: ${inv.code}\nAcesse pelo link direto:\n${shareUrl}\n`
                    );

                    return (
                      <div
                        key={inv.id}
                        className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-bold text-zinc-950 dark:text-white">
                              {inv.code}
                            </span>
                            <span
                              className={`text-[11px] font-semibold ${
                                inv.status === 'accepted'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : inv.status === 'revoked' || expired
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-sky-600 dark:text-sky-400'
                              }`}
                            >
                              {statusText}
                            </span>
                            {inv.grantVerified && (
                              <BadgeCheck className="h-3.5 w-3.5 text-sky-500" />
                            )}
                          </div>
                          <p className="truncate text-xs text-zinc-600 dark:text-zinc-300">
                            {inv.email}
                            {inv.invitedName ? ` · ${inv.invitedName}` : ''}
                          </p>
                        </div>

                        {inv.status === 'pending' && !expired && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard?.writeText(shareUrl).catch(() => {});
                                showToast(`Link do convite ${inv.code} copiado`);
                              }}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-zinc-200 px-2.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-900"
                            >
                              <Copy className="h-3.5 w-3.5" />
                              <span>Copiar link</span>
                            </button>
                            <a
                              href={`mailto:${inv.email}?subject=${mailSubject}&body=${mailBody}`}
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-zinc-950 px-2.5 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950"
                            >
                              <Mail className="h-3.5 w-3.5" />
                              <span>Enviar e-mail</span>
                            </a>
                            <button
                              type="button"
                              onClick={() => handleRevokeInvite(inv.id)}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-rose-200 px-2.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:border-rose-900/40 dark:text-rose-400 dark:hover:bg-rose-950/30"
                            >
                              <Ban className="h-3.5 w-3.5" />
                              <span>Revogar</span>
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* Right Column: Video Rules & Real Users Targeting */}
          <div className="space-y-6">
            {/* Video Size & Duration Rules */}
            <section className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
              <div className="flex items-center gap-2.5 border-b border-zinc-100 pb-3 dark:border-zinc-900">
                <Video className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                  Regras de Tamanho de Vídeo
                </h2>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                  Tamanho máximo por vídeo (MB)
                </span>
                <input
                  type="number"
                  min={1}
                  max={250}
                  value={state.site.videoRules.maxVideoSizeMB}
                  onChange={(e) =>
                    setOverview((prev) =>
                      prev
                        ? {
                            ...prev,
                            state: {
                              ...prev.state,
                              site: {
                                ...prev.state.site,
                                videoRules: {
                                  ...prev.state.site.videoRules,
                                  maxVideoSizeMB: Math.min(250, Math.max(1, Number(e.target.value) || 25)),
                                },
                              },
                            },
                          }
                        : prev
                    )
                  }
                  className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-950 tabular-nums dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                  Duração máxima nos Reels (segundos)
                </span>
                <input
                  type="number"
                  min={5}
                  max={300}
                  value={state.site.videoRules.maxReelDurationSec}
                  onChange={(e) =>
                    setOverview((prev) =>
                      prev
                        ? {
                            ...prev,
                            state: {
                              ...prev.state,
                              site: {
                                ...prev.state.site,
                                videoRules: {
                                  ...prev.state.site.videoRules,
                                  maxReelDurationSec: Math.min(
                                    300,
                                    Math.max(5, Number(e.target.value) || 60)
                                  ),
                                },
                              },
                            },
                          }
                        : prev
                    )
                  }
                  className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-950 tabular-nums dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-zinc-200 px-3 py-2.5 text-xs font-medium text-zinc-800 dark:border-zinc-800 dark:text-zinc-200">
                <span>Permitir vídeos curtos nos Reels</span>
                <input
                  type="checkbox"
                  checked={state.site.videoRules.allowVideoReels}
                  onChange={(e) =>
                    setOverview((prev) =>
                      prev
                        ? {
                            ...prev,
                            state: {
                              ...prev.state,
                              site: {
                                ...prev.state.site,
                                videoRules: {
                                  ...prev.state.site.videoRules,
                                  allowVideoReels: e.target.checked,
                                },
                              },
                            },
                          }
                        : prev
                    )
                  }
                  className="h-4 w-4 accent-sky-600"
                />
              </label>

              <button
                type="button"
                onClick={() =>
                  persistSiteRulesAndFlags({ videoRules: state.site.videoRules })
                }
                className="h-10 w-full rounded-xl bg-zinc-950 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950"
              >
                Salvar regras de vídeo
              </button>
            </section>

            {/* Story Video Size & Duration Rules */}
            <section className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
              <div className="flex items-center gap-2.5 border-b border-zinc-100 pb-3 dark:border-zinc-900">
                <Sparkles className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                  Regras de Vídeos nos Stories
                </h2>
              </div>

              {(() => {
                const currentStoryRules = normalizeStoryVideoRules(state.site.storyVideoRules);
                return (
                  <>
                    <label className="block space-y-1">
                      <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                        Tamanho máximo por vídeo no Story (MB)
                      </span>
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={currentStoryRules.maxStoryVideoSizeMB}
                        onChange={(e) =>
                          setOverview((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  state: {
                                    ...prev.state,
                                    site: {
                                      ...prev.state.site,
                                      storyVideoRules: {
                                        ...normalizeStoryVideoRules(prev.state.site.storyVideoRules),
                                        maxStoryVideoSizeMB: Math.min(
                                          100,
                                          Math.max(1, Number(e.target.value) || 35)
                                        ),
                                      },
                                    },
                                  },
                                }
                              : prev
                          )
                        }
                        className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-950 tabular-nums dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                      />
                    </label>

                    <label className="block space-y-1">
                      <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                        Duração máxima do vídeo no Story (segundos)
                      </span>
                      <input
                        type="number"
                        min={5}
                        max={120}
                        value={currentStoryRules.maxStoryVideoDurationSec}
                        onChange={(e) =>
                          setOverview((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  state: {
                                    ...prev.state,
                                    site: {
                                      ...prev.state.site,
                                      storyVideoRules: {
                                        ...normalizeStoryVideoRules(prev.state.site.storyVideoRules),
                                        maxStoryVideoDurationSec: Math.min(
                                          120,
                                          Math.max(5, Number(e.target.value) || 30)
                                        ),
                                      },
                                    },
                                  },
                                }
                              : prev
                          )
                        }
                        className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-950 tabular-nums dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                      />
                    </label>

                    <label className="flex cursor-pointer items-center justify-between rounded-xl border border-zinc-200 px-3 py-2.5 text-xs font-medium text-zinc-800 dark:border-zinc-800 dark:text-zinc-200">
                      <span>Permitir vídeos nos Stories</span>
                      <input
                        type="checkbox"
                        checked={currentStoryRules.allowVideoStories}
                        onChange={(e) =>
                          setOverview((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  state: {
                                    ...prev.state,
                                    site: {
                                      ...prev.state.site,
                                      storyVideoRules: {
                                        ...normalizeStoryVideoRules(prev.state.site.storyVideoRules),
                                        allowVideoStories: e.target.checked,
                                      },
                                    },
                                  },
                                }
                              : prev
                          )
                        }
                        className="h-4 w-4 accent-sky-600"
                      />
                    </label>

                    <button
                      type="button"
                      onClick={() =>
                        persistSiteRulesAndFlags({
                          storyVideoRules: normalizeStoryVideoRules(state.site.storyVideoRules),
                        })
                      }
                      className="h-10 w-full rounded-xl bg-zinc-950 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950"
                    >
                      Salvar regras de Stories
                    </button>
                  </>
                );
              })()}
            </section>

            {/* Real Users Only Targeting */}
            <section className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
              <div className="flex items-center gap-2.5 border-b border-zinc-100 pb-3 dark:border-zinc-900">
                <Users className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                  Apontamento para Usuários Reais
                </h2>
              </div>

              <p className="rounded-xl border border-emerald-500/25 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300">
                Respostas automáticas no chat foram desativadas permanentemente. Todas as mensagens agora ocorrem somente entre contas reais (com sincronização entre sessões/abas).
              </p>

              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-zinc-200 px-3 py-2.5 text-xs font-medium text-zinc-800 dark:border-zinc-800 dark:text-zinc-200">
                <span>Ocultar perfis fictícios de demonstração</span>
                <input
                  type="checkbox"
                  checked={state.site.realUsersOnly}
                  onChange={(e) =>
                    setOverview((prev) =>
                      prev
                        ? {
                            ...prev,
                            state: {
                              ...prev.state,
                              site: {
                                ...prev.state.site,
                                realUsersOnly: e.target.checked,
                              },
                            },
                          }
                        : prev
                    )
                  }
                  className="h-4 w-4 accent-emerald-600"
                />
              </label>

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() =>
                    persistSiteRulesAndFlags({ realUsersOnly: state.site.realUsersOnly })
                  }
                  className="h-10 w-full rounded-xl bg-zinc-950 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950"
                >
                  Aplicar apontamento
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    purgeDemoUsers();
                    await persistSiteRulesAndFlags({ realUsersOnly: true });
                  }}
                  className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-rose-200 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:border-rose-900/40 dark:text-rose-400 dark:hover:bg-rose-950/30"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Limpar perfis fictícios permanentemente</span>
                </button>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* TAB 2: CLOUD & DATABASES INTEGRATIONS (GCP, AWS & SUPABASE) */}
      {activeTab === 'integrations' && state && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Environment (.env) Download Card */}
          <section className="flex flex-col gap-3 rounded-2xl border border-zinc-200 bg-white p-5 lg:col-span-2 sm:flex-row sm:items-center sm:justify-between dark:border-zinc-800 dark:bg-zinc-950">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2">
                <FileCode2 className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                  Arquivo de Variáveis de Ambiente (.env)
                </h2>
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Baixe o arquivo <code className="font-mono">.env</code> já preenchido com os domínios, buckets e IDs configurados (chaves secretas ficam em branco por segurança).
              </p>
            </div>
            <button
              type="button"
              onClick={handleDownloadEnvFile}
              className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-zinc-950 px-4 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Baixar arquivo .env</span>
            </button>
          </section>

          {/* Google Cloud Platform Card (Full Width) */}
          <section className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-5 lg:col-span-2 dark:border-zinc-800 dark:bg-zinc-950">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-100 pb-4 dark:border-zinc-900">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400">
                  <Globe className="h-5 w-5" />
                </span>
                <div>
                  <h2 className="text-base font-bold text-zinc-950 dark:text-white">
                    Integração Google Cloud Platform (GCP &amp; Firebase)
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Cloud Run / Firebase Hosting · Firestore Enterprise (Banco em Tempo Real) · Google Cloud Storage
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                  Firestore Conectado
                </span>
                <span
                  className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                    overview?.envStatus.gcpCloudRunDetected
                      ? 'bg-sky-500/10 text-sky-600 dark:text-sky-400'
                      : 'bg-zinc-100 text-zinc-700 dark:bg-zinc-900 dark:text-zinc-300'
                  }`}
                >
                  {overview?.envStatus.gcpCloudRunDetected
                    ? `Cloud Run${overview.envStatus.gcpServiceName ? `: ${overview.envStatus.gcpServiceName}` : ' Ativo'}`
                    : 'Pronto para Cloud Run / Hosting'}
                </span>
                <span
                  className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                    overview?.envStatus.gcpCredentialsConfigured
                      ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                      : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  }`}
                >
                  {overview?.envStatus.gcpCredentialsConfigured
                    ? 'Conta de Serviço no Servidor'
                    : 'SDK Cliente + Hosting'}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                  ID do Projeto Google Cloud
                </span>
                <input
                  type="text"
                  value={state.gcp.projectId}
                  onChange={(e) =>
                    setOverview((prev) =>
                      prev
                        ? {
                            ...prev,
                            state: {
                              ...prev.state,
                              gcp: { ...prev.state.gcp, projectId: e.target.value },
                            },
                          }
                        : prev
                    )
                  }
                  className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 font-mono text-xs text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                  Banco Firestore Enterprise (Ativo)
                </span>
                <input
                  type="text"
                  readOnly
                  value={state.gcp.firestoreDatabaseId}
                  className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-100 px-3 font-mono text-xs text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900/70 dark:text-zinc-300"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                  Região Google Cloud
                </span>
                <select
                  value={state.gcp.region}
                  onChange={(e) =>
                    setOverview((prev) =>
                      prev
                        ? {
                            ...prev,
                            state: {
                              ...prev.state,
                              gcp: { ...prev.state.gcp, region: e.target.value },
                            },
                          }
                        : prev
                    )
                  }
                  className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                >
                  <option value="southamerica-east1">southamerica-east1 (São Paulo)</option>
                  <option value="us-east1">us-east1 (Carolina do Sul)</option>
                  <option value="us-central1">us-central1 (Iowa)</option>
                  <option value="europe-west1">europe-west1 (Bélgica)</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                  Serviço de Hospedagem Google
                </span>
                <select
                  value={state.gcp.hostingService}
                  onChange={(e) =>
                    setOverview((prev) =>
                      prev
                        ? {
                            ...prev,
                            state: {
                              ...prev.state,
                              gcp: {
                                ...prev.state.gcp,
                                hostingService: e.target.value as ServerOverview['state']['gcp']['hostingService'],
                              },
                            },
                          }
                        : prev
                    )
                  }
                  className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                >
                  <option value="cloud-run">Cloud Run (Full-Stack Node.js + Vite)</option>
                  <option value="firebase-hosting">Firebase Hosting + Rewrites</option>
                  <option value="app-engine">Google App Engine</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                  Domínio de Hospedagem GCP / Firebase
                </span>
                <input
                  type="text"
                  value={state.gcp.hostingDomain}
                  onChange={(e) =>
                    setOverview((prev) =>
                      prev
                        ? {
                            ...prev,
                            state: {
                              ...prev.state,
                              gcp: { ...prev.state.gcp, hostingDomain: e.target.value },
                            },
                          }
                        : prev
                    )
                  }
                  placeholder="seu-projeto.web.app"
                  className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 font-mono text-xs text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                  Bucket Google Cloud Storage (GCS)
                </span>
                <input
                  type="text"
                  value={state.gcp.gcsBucket}
                  onChange={(e) =>
                    setOverview((prev) =>
                      prev
                        ? {
                            ...prev,
                            state: {
                              ...prev.state,
                              gcp: { ...prev.state.gcp, gcsBucket: e.target.value },
                            },
                          }
                        : prev
                    )
                  }
                  placeholder="seu-projeto.firebasestorage.app"
                  className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 font-mono text-xs text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-3">
              {[
                { key: 'firestoreEnabled' as const, label: 'Firestore Banco de Dados' },
                { key: 'hostingEnabled' as const, label: 'Hospedagem Google Cloud' },
                { key: 'gcsMediaEnabled' as const, label: 'Armazenamento GCS Mídia' },
              ].map((svc) => (
                <label
                  key={svc.key}
                  className="flex cursor-pointer items-center justify-between rounded-xl border border-zinc-200 px-3 py-2.5 text-xs font-medium text-zinc-800 dark:border-zinc-800 dark:text-zinc-200"
                >
                  <span>{svc.label}</span>
                  <input
                    type="checkbox"
                    checked={state.gcp[svc.key]}
                    onChange={(e) =>
                      setOverview((prev) =>
                        prev
                          ? {
                              ...prev,
                              state: {
                                ...prev.state,
                                gcp: { ...prev.state.gcp, [svc.key]: e.target.checked },
                              },
                            }
                          : prev
                      )
                    }
                    className="h-4 w-4 accent-sky-600"
                  />
                </label>
              ))}
            </div>

            {/* Firebase Cloud Messaging (Web Push) */}
            <div className="space-y-3 rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 dark:border-zinc-800 dark:bg-zinc-900/50">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-bold text-zinc-950 dark:text-white">
                    Notificações Web Push (Firebase Cloud Messaging)
                  </h3>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Envie alertas de novos seguidores, curtidas, comentários, menções e DMs mesmo com o site fechado.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                      overview?.envStatus.fcmVapidConfigured || state.fcm?.vapidKey?.trim()
                        ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                        : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {overview?.envStatus.fcmVapidConfigured || state.fcm?.vapidKey?.trim()
                      ? 'VAPID Configurada'
                      : 'VAPID Pendente'}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                      overview?.envStatus.fcmSenderConfigured
                        ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                        : 'bg-zinc-200/80 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'
                    }`}
                  >
                    {overview?.envStatus.fcmSenderConfigured
                      ? 'Envio em 2º Plano Ativo'
                      : 'Requer Conta de Serviço no Servidor'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="block space-y-1 sm:col-span-2">
                  <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                    Chave Pública Web Push (VAPID)
                  </span>
                  <input
                    type="text"
                    value={state.fcm?.vapidKey || ''}
                    onChange={(e) =>
                      setOverview((prev) =>
                        prev
                          ? {
                              ...prev,
                              state: {
                                ...prev.state,
                                fcm: {
                                  enabled: prev.state.fcm?.enabled !== false,
                                  vapidKey: e.target.value,
                                },
                              },
                            }
                          : prev
                      )
                    }
                    placeholder="B..."
                    className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 font-mono text-xs text-zinc-950 dark:border-zinc-800 dark:bg-zinc-950 dark:text-white"
                  />
                </label>

                <label className="flex cursor-pointer items-center justify-between self-end rounded-xl border border-zinc-200 bg-white px-3 py-2.5 text-xs font-medium text-zinc-800 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200">
                  <span>Ativar Web Push</span>
                  <input
                    type="checkbox"
                    checked={state.fcm?.enabled !== false}
                    onChange={(e) =>
                      setOverview((prev) =>
                        prev
                          ? {
                              ...prev,
                              state: {
                                ...prev.state,
                                fcm: {
                                  vapidKey: prev.state.fcm?.vapidKey || '',
                                  enabled: e.target.checked,
                                },
                              },
                            }
                          : prev
                      )
                    }
                    className="h-4 w-4 accent-sky-600"
                  />
                </label>
              </div>
            </div>

            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              A plataforma já está conectada ao projeto Google Cloud{' '}
              <code className="font-mono">{state.gcp.projectId}</code> com banco{' '}
              <strong>Cloud Firestore</strong> em tempo real para perfis, publicações, presença online e chamadas.
              Para gravar mídias no bucket <code className="font-mono">gs://{state.gcp.gcsBucket}</code> e enviar notificações FCM em segundo plano,
              defina <code className="font-mono">GCP_SERVICE_ACCOUNT_JSON</code> (ou <code className="font-mono">GCP_CLIENT_EMAIL</code> + <code className="font-mono">GCP_PRIVATE_KEY</code>) apenas nas variáveis do servidor.
            </p>

            {gcpTestStatus && (
              <p className="rounded-xl bg-zinc-100 px-3 py-2 text-xs text-zinc-800 dark:bg-zinc-900 dark:text-zinc-200">
                {gcpTestStatus}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() =>
                  saveIntegrations({
                    gcp: state.gcp,
                    fcm: state.fcm || { vapidKey: '', enabled: true },
                  })
                }
                className="h-10 rounded-xl bg-zinc-950 px-4 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950"
              >
                Salvar Google Cloud &amp; Push
              </button>
              <button
                type="button"
                disabled={testingKey === 'gcp'}
                onClick={() => testIntegration('gcp')}
                className="h-10 rounded-xl border border-zinc-200 px-4 text-xs font-semibold text-zinc-800 hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-900"
              >
                {testingKey === 'gcp' ? 'Verificando...' : 'Testar conexão Google Cloud'}
              </button>
              <button
                type="button"
                onClick={handleDownloadFirebaseHostingConfig}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-zinc-200 px-3.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
              >
                <Download className="h-3.5 w-3.5" />
                <span>firebase.json</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadCloudRunManifest}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-zinc-200 px-3.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
              >
                <Download className="h-3.5 w-3.5" />
                <span>cloudbuild.yaml (Cloud Run)</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadGcsCors}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-zinc-200 px-3.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
              >
                <Download className="h-3.5 w-3.5" />
                <span>CORS GCS (.json)</span>
              </button>
              <a
                href={`https://console.cloud.google.com/run?project=${encodeURIComponent(state.gcp.projectId)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-zinc-200 px-3.5 text-xs font-semibold text-sky-600 hover:bg-sky-50 dark:border-zinc-800 dark:text-sky-400 dark:hover:bg-sky-950/30"
              >
                <span>Console Cloud Run</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
              <a
                href={`https://console.firebase.google.com/project/${encodeURIComponent(state.gcp.projectId)}/firestore`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-zinc-200 px-3.5 text-xs font-semibold text-sky-600 hover:bg-sky-50 dark:border-zinc-800 dark:text-sky-400 dark:hover:bg-sky-950/30"
              >
                <span>Console Firestore</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          </section>

          {/* Cloudflare Hosting & CDN Card (Full Width) */}
          {(() => {
            const cf = state.cloudflare || DEFAULT_LOCAL_STATE.cloudflare!;
            const isActive = Boolean(cf.enabled && (cf.cdnMediaDomain || cf.siteDomain));
            return (
              <section className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-5 lg:col-span-2 dark:border-zinc-800 dark:bg-zinc-950">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-100 pb-4 dark:border-zinc-900">
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-orange-500/10 text-orange-600 dark:text-orange-400">
                      <Cloud className="h-5 w-5" />
                    </span>
                    <div>
                      <h2 className="text-base font-bold text-zinc-950 dark:text-white">
                        Cloudflare · Hospedagem Pages &amp; CDN Edge
                      </h2>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        Cloudflare Pages / Proxy DNS · Cache Edge Global (HTTP 206) · Purge de Cache &amp; Bridge R2 S3
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                        isActive
                          ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                          : cf.enabled
                          ? 'bg-orange-500/10 text-orange-700 dark:text-orange-300'
                          : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400'
                      }`}
                    >
                      {isActive
                        ? cf.deliveryMode === 'r2-s3'
                          ? 'Cloudflare R2 + CDN ativo'
                          : 'Cloudflare CDN ativo'
                        : cf.enabled
                        ? 'Habilitado (informe domínio)'
                        : 'Desativado'}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                        overview?.envStatus.cloudflareTokenConfigured
                          ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                          : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {overview?.envStatus.cloudflareTokenConfigured
                        ? 'API Token no servidor'
                        : 'Token API pendente'}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                      Domínio do Site na Cloudflare
                    </span>
                    <input
                      type="text"
                      value={cf.siteDomain}
                      onChange={(e) =>
                        setOverview((prev) =>
                          prev
                            ? {
                                ...prev,
                                state: {
                                  ...prev.state,
                                  cloudflare: { ...cf, siteDomain: e.target.value },
                                },
                              }
                            : prev
                        )
                      }
                      placeholder="lumina.social"
                      className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 font-mono text-xs text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                      Domínio CDN de Mídias (Proxy Laranja)
                    </span>
                    <input
                      type="text"
                      value={cf.cdnMediaDomain}
                      onChange={(e) =>
                        setOverview((prev) =>
                          prev
                            ? {
                                ...prev,
                                state: {
                                  ...prev.state,
                                  cloudflare: { ...cf, cdnMediaDomain: e.target.value },
                                },
                              }
                            : prev
                        )
                      }
                      placeholder="cdn.lumina.social"
                      className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 font-mono text-xs text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                      Projeto Cloudflare Pages
                    </span>
                    <input
                      type="text"
                      value={cf.pagesProjectName}
                      onChange={(e) =>
                        setOverview((prev) =>
                          prev
                            ? {
                                ...prev,
                                state: {
                                  ...prev.state,
                                  cloudflare: { ...cf, pagesProjectName: e.target.value },
                                },
                              }
                            : prev
                        )
                      }
                      placeholder="lumina-social"
                      className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 font-mono text-xs text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                      Modo de Entrega CDN
                    </span>
                    <select
                      value={cf.deliveryMode}
                      onChange={(e) =>
                        setOverview((prev) =>
                          prev
                            ? {
                                ...prev,
                                state: {
                                  ...prev.state,
                                  cloudflare: {
                                    ...cf,
                                    deliveryMode: e.target.value === 'r2-s3' ? 'r2-s3' : 'proxy-cdn',
                                  },
                                },
                              }
                            : prev
                        )
                      }
                      className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                    >
                      <option value="proxy-cdn">Proxy Edge CDN (/cdn/media/*)</option>
                      <option value="r2-s3">Cloudflare R2 Storage (Protocolo S3)</option>
                    </select>
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                      Zone ID (32 hex)
                    </span>
                    <input
                      type="text"
                      value={cf.zoneId}
                      onChange={(e) =>
                        setOverview((prev) =>
                          prev
                            ? {
                                ...prev,
                                state: {
                                  ...prev.state,
                                  cloudflare: { ...cf, zoneId: e.target.value },
                                },
                              }
                            : prev
                        )
                      }
                      placeholder="023e105f4ecef8ad9ca31a8372d0c353"
                      className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 font-mono text-xs text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                      Account ID (32 hex · Pages / R2)
                    </span>
                    <input
                      type="text"
                      value={cf.accountId}
                      onChange={(e) =>
                        setOverview((prev) =>
                          prev
                            ? {
                                ...prev,
                                state: {
                                  ...prev.state,
                                  cloudflare: { ...cf, accountId: e.target.value },
                                },
                              }
                            : prev
                        )
                      }
                      placeholder="9a7806061c88ada191ed06f989cc3dac"
                      className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 font-mono text-xs text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                      Bucket Cloudflare R2 (opcional)
                    </span>
                    <input
                      type="text"
                      value={cf.r2Bucket}
                      onChange={(e) =>
                        setOverview((prev) =>
                          prev
                            ? {
                                ...prev,
                                state: {
                                  ...prev.state,
                                  cloudflare: { ...cf, r2Bucket: e.target.value },
                                },
                              }
                            : prev
                        )
                      }
                      placeholder="lumina-media"
                      className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 font-mono text-xs text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                      Domínio Público R2 (opcional)
                    </span>
                    <input
                      type="text"
                      value={cf.r2PublicDomain}
                      onChange={(e) =>
                        setOverview((prev) =>
                          prev
                            ? {
                                ...prev,
                                state: {
                                  ...prev.state,
                                  cloudflare: { ...cf, r2PublicDomain: e.target.value },
                                },
                              }
                            : prev
                        )
                      }
                      placeholder="media.lumina.social"
                      className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 font-mono text-xs text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                      Edge Cache TTL (segundos)
                    </span>
                    <input
                      type="number"
                      min={60}
                      max={31536000}
                      value={cf.cacheTtlSeconds}
                      onChange={(e) => {
                        const ttl = Math.min(31_536_000, Math.max(60, Number(e.target.value) || 86400));
                        setOverview((prev) =>
                          prev
                            ? {
                                ...prev,
                                state: {
                                  ...prev.state,
                                  cloudflare: { ...cf, cacheTtlSeconds: ttl },
                                },
                              }
                            : prev
                        );
                      }}
                      className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 font-mono text-sm text-zinc-950 tabular-nums dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                  <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-2 rounded-xl border border-zinc-200 px-3 py-2.5 text-xs font-medium text-zinc-800 dark:border-zinc-800 dark:text-zinc-200">
                    <span>Ativar CDN Cloudflare para entrega de mídias</span>
                    <input
                      type="checkbox"
                      checked={cf.enabled}
                      onChange={(e) =>
                        setOverview((prev) =>
                          prev
                            ? {
                                ...prev,
                                state: {
                                  ...prev.state,
                                  cloudflare: { ...cf, enabled: e.target.checked },
                                },
                              }
                            : prev
                        )
                      }
                      className="h-4 w-4 accent-orange-500"
                    />
                  </label>

                  <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-2 rounded-xl border border-zinc-200 px-3 py-2.5 text-xs font-medium text-zinc-800 dark:border-zinc-800 dark:text-zinc-200">
                    <span>Emitir cabeçalhos Edge Cache (CDN-Cache-Control)</span>
                    <input
                      type="checkbox"
                      checked={cf.edgeCacheEnabled}
                      onChange={(e) =>
                        setOverview((prev) =>
                          prev
                            ? {
                                ...prev,
                                state: {
                                  ...prev.state,
                                  cloudflare: { ...cf, edgeCacheEnabled: e.target.checked },
                                },
                              }
                            : prev
                        )
                      }
                      className="h-4 w-4 accent-orange-500"
                    />
                  </label>
                </div>

                <div className="space-y-1.5 rounded-xl border border-zinc-200 bg-zinc-50/70 px-3.5 py-2.5 text-xs leading-relaxed text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900/50 dark:text-zinc-400">
                  <p>
                    Quando ativado, os vídeos e fotos em <code className="font-mono text-zinc-900 dark:text-zinc-200">/cdn/media/*</code> recebem cabeçalhos{' '}
                    <code className="font-mono text-zinc-900 dark:text-zinc-200">Cloudflare-CDN-Cache-Control</code> e são distribuídos por{' '}
                    <code className="font-mono text-zinc-900 dark:text-zinc-200">
                      {cf.cdnMediaDomain ? `https://${cf.cdnMediaDomain}/cdn/media/...` : 'seu domínio proxy da Cloudflare'}
                    </code>.
                  </p>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Por segurança, defina <code className="font-mono">CLOUDFLARE_API_TOKEN</code> apenas nos Segredos do servidor para habilitar verificação da zona, status do Cloudflare Pages e purge instantâneo de cache.
                  </p>
                </div>

                {cloudflareTestStatus && (
                  <p className="rounded-xl bg-zinc-100 px-3 py-2 text-xs text-zinc-800 dark:bg-zinc-900 dark:text-zinc-200">
                    {cloudflareTestStatus}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => saveIntegrations({ cloudflare: cf })}
                    className="min-h-[44px] rounded-xl bg-zinc-950 px-4 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950"
                  >
                    Salvar Cloudflare
                  </button>
                  <button
                    type="button"
                    disabled={testingKey === 'cloudflare'}
                    onClick={() => testIntegration('cloudflare')}
                    className="min-h-[44px] rounded-xl border border-zinc-200 px-4 text-xs font-semibold text-zinc-800 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-900"
                  >
                    {testingKey === 'cloudflare' ? 'Verificando...' : 'Testar conexão Cloudflare'}
                  </button>
                  <button
                    type="button"
                    disabled={purgingCloudflareCache}
                    onClick={() => void handlePurgeCloudflareCache()}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-zinc-200 px-3.5 text-xs font-semibold text-zinc-800 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-900"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${purgingCloudflareCache ? 'animate-spin' : ''}`} />
                    <span>{purgingCloudflareCache ? 'Purgando...' : 'Purgar Cache CDN'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleConnectCloudflareR2ToS3}
                    className="min-h-[44px] rounded-xl border border-orange-200 bg-orange-50 px-3.5 text-xs font-semibold text-orange-700 hover:bg-orange-100 dark:border-orange-800/60 dark:bg-orange-950/40 dark:text-orange-300 dark:hover:bg-orange-950/70"
                  >
                    Conectar R2 ao Storage S3
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadCloudflarePagesKit}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-zinc-200 px-3.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Kit Cloudflare Pages (.zip)</span>
                  </button>
                  <a
                    href="https://dash.cloudflare.com/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-zinc-200 px-3.5 text-xs font-semibold text-orange-600 hover:bg-orange-50 dark:border-zinc-800 dark:text-orange-400 dark:hover:bg-orange-950/30"
                  >
                    <span>Painel Cloudflare</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              </section>
            );
          })()}

          {/* AWS Card */}
          <section className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
            <div className="flex items-start justify-between gap-3 border-b border-zinc-100 pb-4 dark:border-zinc-900">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400">
                  <Cloud className="h-5 w-5" />
                </span>
                <div>
                  <h2 className="text-base font-bold text-zinc-950 dark:text-white">
                    Integração S3 &amp; Supabase Storage
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Protocolo S3 (Amazon S3 ou Supabase Storage S3) · CloudFront CDN · Moderação
                  </p>
                </div>
              </div>
              <span
                className={`text-xs font-semibold ${
                  overview?.envStatus.awsCredentialsConfigured
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {overview?.envStatus.awsCredentialsConfigured
                  ? 'Credenciais S3 no servidor'
                  : 'Aguardando chaves no servidor'}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                  Região S3
                </span>
                <select
                  value={state.aws.region}
                  onChange={(e) =>
                    setOverview((prev) =>
                      prev
                        ? {
                            ...prev,
                            state: {
                              ...prev.state,
                              aws: { ...prev.state.aws, region: e.target.value },
                            },
                          }
                        : prev
                    )
                  }
                  className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                >
                  <option value="us-east-2">us-east-2 (Ohio / Supabase S3)</option>
                  <option value="auto">auto (Cloudflare R2 S3)</option>
                  <option value="sa-east-1">sa-east-1 (São Paulo)</option>
                  <option value="us-east-1">us-east-1 (N. Virginia)</option>
                  <option value="us-west-2">us-west-2 (Oregon)</option>
                  <option value="eu-west-1">eu-west-1 (Irlanda)</option>
                  <option value="eu-central-1">eu-central-1 (Frankfurt)</option>
                  {![
                    'us-east-2',
                    'auto',
                    'sa-east-1',
                    'us-east-1',
                    'us-west-2',
                    'eu-west-1',
                    'eu-central-1',
                  ].includes(state.aws.region) && (
                    <option value={state.aws.region}>{state.aws.region}</option>
                  )}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                  Nome do Bucket S3
                </span>
                <input
                  type="text"
                  value={state.aws.bucket}
                  onChange={(e) =>
                    setOverview((prev) =>
                      prev
                        ? {
                            ...prev,
                            state: {
                              ...prev.state,
                              aws: { ...prev.state.aws, bucket: e.target.value },
                            },
                          }
                        : prev
                    )
                  }
                  placeholder="lumina-media-prod"
                  className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                />
              </label>

              <label className="block space-y-1 sm:col-span-2">
                <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                  Ponto final S3 (Endpoint — deixe vazio para AWS S3 padrão)
                </span>
                <input
                  type="url"
                  value={state.aws.endpoint || ''}
                  onChange={(e) =>
                    setOverview((prev) =>
                      prev
                        ? {
                            ...prev,
                            state: {
                              ...prev.state,
                              aws: { ...prev.state.aws, endpoint: e.target.value },
                            },
                          }
                        : prev
                    )
                  }
                  placeholder="https://jpllpvfunpsqexnvjgdt.storage.supabase.co/storage/v1/s3"
                  className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 font-mono text-xs text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                  Domínio CloudFront CDN (opcional)
                </span>
                <input
                  type="text"
                  value={state.aws.cloudFrontDomain}
                  onChange={(e) =>
                    setOverview((prev) =>
                      prev
                        ? {
                            ...prev,
                            state: {
                              ...prev.state,
                              aws: { ...prev.state.aws, cloudFrontDomain: e.target.value },
                            },
                          }
                        : prev
                    )
                  }
                  className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                  Remetente Amazon SES
                </span>
                <input
                  type="email"
                  value={state.aws.sesSender}
                  onChange={(e) =>
                    setOverview((prev) =>
                      prev
                        ? {
                            ...prev,
                            state: {
                              ...prev.state,
                              aws: { ...prev.state.aws, sesSender: e.target.value },
                            },
                          }
                        : prev
                    )
                  }
                  className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                />
              </label>

              <label className="block space-y-1 sm:col-span-2">
                <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                  URL do Servidor Node S3 (opcional — para sites estáticos ou Express externo)
                </span>
                <input
                  type="url"
                  value={s3ApiUrlInput}
                  onChange={(e) => setS3ApiUrlInput(e.target.value)}
                  placeholder="http://localhost:3000 ou https://api-s3.seudominio.com"
                  className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 font-mono text-xs text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                />
              </label>
            </div>

            {/* AWS Service Toggles */}
            <div className="grid grid-cols-2 gap-2 pt-1">
              {[
                { key: 's3Enabled' as const, label: 'Armazenamento S3 Mídia' },
                { key: 'cloudFrontEnabled' as const, label: 'CloudFront CDN' },
                { key: 'sesEnabled' as const, label: 'Amazon SES E-mail' },
                { key: 'rekognitionEnabled' as const, label: 'Moderação Rekognition' },
              ].map((svc) => (
                <label
                  key={svc.key}
                  className="flex cursor-pointer items-center justify-between rounded-xl border border-zinc-200 px-3 py-2.5 text-xs font-medium text-zinc-800 dark:border-zinc-800 dark:text-zinc-200"
                >
                  <span>{svc.label}</span>
                  <input
                    type="checkbox"
                    checked={state.aws[svc.key]}
                    onChange={(e) =>
                      setOverview((prev) =>
                        prev
                          ? {
                              ...prev,
                              state: {
                                ...prev.state,
                                aws: { ...prev.state.aws, [svc.key]: e.target.checked },
                              },
                            }
                          : prev
                      )
                    }
                    className="h-4 w-4 accent-sky-600"
                  />
                </label>
              ))}
            </div>

            <div className="space-y-1.5 rounded-xl border border-zinc-200 bg-zinc-50/70 px-3.5 py-2.5 text-xs leading-relaxed text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900/50 dark:text-zinc-400">
              <p>
                Vídeos dos Reels e mídias são enviados para{' '}
                <code className="font-mono text-zinc-900 dark:text-zinc-200">
                  {state.aws.endpoint
                    ? `${state.aws.endpoint.replace(/\/+$/, '')}/${state.aws.bucket}/`
                    : `s3://${state.aws.bucket}/reels/`}
                </code>
                . Defina{' '}
                <code className="font-mono text-zinc-900 dark:text-zinc-200">AWS_ACCESS_KEY_ID</code>{' '}
                (ID da chave S3) e{' '}
                <code className="font-mono text-zinc-900 dark:text-zinc-200">AWS_SECRET_ACCESS_KEY</code>{' '}
                (Chave secreta S3) nos Segredos do servidor para autenticar o protocolo S3.
              </p>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {state.aws.endpoint && /storage\.supabase\.co/i.test(state.aws.endpoint)
                  ? 'No Supabase Storage S3, os envios passam automaticamente pelo servidor Node (/api/media/upload) sem exigir regra CORS no bucket.'
                  : 'Para envio direto do navegador ao Amazon S3, cole a regra "CORS S3 (.json)" em Permissões > CORS no Console AWS (se o CORS bloquear, a Lumina envia via servidor Node automaticamente).'}
              </p>
            </div>

            {awsTestStatus && (
              <p className="rounded-xl bg-zinc-100 px-3 py-2 text-xs text-zinc-800 dark:bg-zinc-900 dark:text-zinc-200">
                {awsTestStatus}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => saveIntegrations({ aws: state.aws })}
                className="h-10 rounded-xl bg-zinc-950 px-4 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950"
              >
                Salvar S3
              </button>
              <button
                type="button"
                onClick={() => {
                  const refMatch = state.supabase.projectUrl.match(
                    /^https:\/\/([a-z0-9-]+)\.supabase\.co/i
                  );
                  const sbRef = refMatch?.[1] || 'jpllpvfunpsqexnvjgdt';
                  const sbEndpoint = `https://${sbRef}.storage.supabase.co/storage/v1/s3`;
                  const nextAws = {
                    ...state.aws,
                    region: 'us-east-2',
                    endpoint: sbEndpoint,
                    s3Enabled: true,
                    cloudFrontEnabled: false,
                  };
                  setOverview((prev) =>
                    prev ? { ...prev, state: { ...prev.state, aws: nextAws } } : prev
                  );
                  void saveIntegrations({ aws: nextAws });
                }}
                className="h-10 rounded-xl border border-sky-200 bg-sky-50 px-3.5 text-xs font-semibold text-sky-700 hover:bg-sky-100 dark:border-sky-800/60 dark:bg-sky-950/40 dark:text-sky-300 dark:hover:bg-sky-950/70"
              >
                Aplicar Supabase S3 (us-east-2)
              </button>
              <button
                type="button"
                disabled={testingKey === 'aws'}
                onClick={() => testIntegration('aws')}
                className="h-10 rounded-xl border border-zinc-200 px-4 text-xs font-semibold text-zinc-800 hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-900"
              >
                {testingKey === 'aws' ? 'Verificando...' : 'Testar integração'}
              </button>
              <button
                type="button"
                onClick={handleDownloadAwsPolicy}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-zinc-200 px-3.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Política IAM (.json)</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadAwsCors}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-zinc-200 px-3.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
              >
                <Download className="h-3.5 w-3.5" />
                <span>CORS S3 (.json)</span>
              </button>
              <button
                type="button"
                onClick={() => void handleCopyAwsCors()}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-zinc-200 px-3.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
              >
                <Copy className="h-3.5 w-3.5" />
                <span>Copiar CORS</span>
              </button>
            </div>
          </section>

          {/* ShardCloud Hosting CDN Fallback Card (10 GB) */}
          {(() => {
            const cdnCfg = state.hostingCdn || DEFAULT_LOCAL_STATE.hostingCdn!;
            const stats = overview?.hostingCdnStats;
            const maxStorageGB = cdnCfg.maxStorageGB || stats?.maxStorageGB || 10;
            const usedBytes = stats?.usedBytes || 0;
            const maxBytes = stats?.maxBytes || maxStorageGB * 1024 * 1024 * 1024;
            const remainingBytes = Math.max(0, maxBytes - usedBytes);
            const usedPercent = Math.min(100, Number(((usedBytes / maxBytes) * 100).toFixed(2)));
            const usedDisplay =
              usedBytes >= 1024 * 1024 * 1024
                ? `${(usedBytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
                : `${(usedBytes / (1024 * 1024)).toFixed(1)} MB`;
            const remainingGB = (remainingBytes / (1024 * 1024 * 1024)).toFixed(2);
            const fileCount = stats?.fileCount || 0;

            return (
              <section className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
                <div className="flex items-start justify-between gap-3 border-b border-zinc-100 pb-4 dark:border-zinc-900">
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400">
                      <HardDrive className="h-5 w-5" />
                    </span>
                    <div>
                      <h2 className="text-base font-bold text-zinc-950 dark:text-white">
                        CDN da Hospedagem · ShardCloud ({maxStorageGB} GB)
                      </h2>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        Armazenamento automático de contingência quando o Supabase S3 falhar · HTTP 206 streaming
                      </p>
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                      cdnCfg.enabled
                        ? cdnCfg.fallbackOnS3Failure
                          ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                          : 'bg-sky-500/10 text-sky-700 dark:text-sky-400'
                        : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400'
                    }`}
                  >
                    {cdnCfg.enabled
                      ? cdnCfg.fallbackOnS3Failure
                        ? 'Fallback S3 ativo'
                        : 'CDN ativo'
                      : 'Desativado'}
                  </span>
                </div>

                {/* 10 GB Quota Meter */}
                <div className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 dark:border-zinc-800 dark:bg-zinc-900/50">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                      Espaço em disco na ShardCloud
                    </span>
                    <span className="font-mono font-semibold text-zinc-700 tabular-nums dark:text-zinc-300">
                      {usedDisplay} / {maxStorageGB} GB ({usedPercent.toFixed(1)}%)
                    </span>
                  </div>
                  <div
                    role="progressbar"
                    aria-label="Uso de armazenamento do CDN da ShardCloud"
                    aria-valuenow={usedPercent}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    className="h-2.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800"
                  >
                    <div
                      className={`h-full rounded-full transition-[width] duration-300 ${
                        usedPercent >= 90
                          ? 'bg-rose-600 dark:bg-rose-500'
                          : usedPercent >= 75
                          ? 'bg-amber-500'
                          : 'bg-emerald-600 dark:bg-emerald-500'
                      }`}
                      style={{ width: `${Math.min(100, Math.max(usedBytes > 0 ? 2 : 0, usedPercent))}%` }}
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                    <span>
                      {fileCount} arquivo{fileCount === 1 ? '' : 's'} hospedado{fileCount === 1 ? '' : 's'}
                    </span>
                    <span>{remainingGB} GB livres disponíveis</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <label className="block space-y-1 sm:col-span-2">
                    <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                      URL pública do CDN ShardCloud (opcional — deixe vazio para origem atual)
                    </span>
                    <input
                      type="url"
                      value={cdnCfg.cdnBaseUrl || ''}
                      onChange={(e) =>
                        setOverview((prev) =>
                          prev
                            ? {
                                ...prev,
                                state: {
                                  ...prev.state,
                                  hostingCdn: {
                                    ...(prev.state.hostingCdn || DEFAULT_LOCAL_STATE.hostingCdn!),
                                    cdnBaseUrl: e.target.value,
                                  },
                                },
                              }
                            : prev
                        )
                      }
                      placeholder="https://lumina.shardweb.app"
                      className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 font-mono text-xs text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                      Capacidade (GB)
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={cdnCfg.maxStorageGB}
                      onChange={(e) => {
                        const val = Math.min(100, Math.max(1, Number(e.target.value) || 10));
                        setOverview((prev) =>
                          prev
                            ? {
                                ...prev,
                                state: {
                                  ...prev.state,
                                  hostingCdn: {
                                    ...(prev.state.hostingCdn || DEFAULT_LOCAL_STATE.hostingCdn!),
                                    maxStorageGB: val,
                                  },
                                },
                              }
                            : prev
                        );
                      }}
                      className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 font-mono text-sm text-zinc-950 tabular-nums dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-2 rounded-xl border border-zinc-200 px-3 py-2.5 text-xs font-medium text-zinc-800 dark:border-zinc-800 dark:text-zinc-200">
                    <span>Ativar CDN da ShardCloud para mídias</span>
                    <input
                      type="checkbox"
                      checked={cdnCfg.enabled}
                      onChange={(e) =>
                        setOverview((prev) =>
                          prev
                            ? {
                                ...prev,
                                state: {
                                  ...prev.state,
                                  hostingCdn: {
                                    ...(prev.state.hostingCdn || DEFAULT_LOCAL_STATE.hostingCdn!),
                                    enabled: e.target.checked,
                                  },
                                },
                              }
                            : prev
                        )
                      }
                      className="h-4 w-4 accent-sky-600"
                    />
                  </label>

                  <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-2 rounded-xl border border-zinc-200 px-3 py-2.5 text-xs font-medium text-zinc-800 dark:border-zinc-800 dark:text-zinc-200">
                    <span>Usar automaticamente se Supabase S3 falhar</span>
                    <input
                      type="checkbox"
                      checked={cdnCfg.fallbackOnS3Failure}
                      onChange={(e) =>
                        setOverview((prev) =>
                          prev
                            ? {
                                ...prev,
                                state: {
                                  ...prev.state,
                                  hostingCdn: {
                                    ...(prev.state.hostingCdn || DEFAULT_LOCAL_STATE.hostingCdn!),
                                    fallbackOnS3Failure: e.target.checked,
                                  },
                                },
                              }
                            : prev
                        )
                      }
                      className="h-4 w-4 accent-sky-600"
                    />
                  </label>
                </div>

                {hostingCdnStatusMsg && (
                  <p className="rounded-xl bg-zinc-100 px-3 py-2 text-xs text-zinc-800 dark:bg-zinc-900 dark:text-zinc-200">
                    {hostingCdnStatusMsg}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => saveIntegrations({ hostingCdn: cdnCfg })}
                    className="min-h-[44px] rounded-xl bg-zinc-950 px-4 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950"
                  >
                    Salvar CDN ShardCloud
                  </button>
                  <button
                    type="button"
                    disabled={refreshingHostingCdn}
                    onClick={refreshHostingCdnStats}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-zinc-200 px-4 text-xs font-semibold text-zinc-800 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-900"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${refreshingHostingCdn ? 'animate-spin' : ''}`} />
                    <span>{refreshingHostingCdn ? 'Atualizando...' : 'Atualizar uso'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={cleaningHostingCdn}
                    onClick={handleCleanupHostingCdn}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-zinc-200 px-3.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>{cleaningHostingCdn ? 'Limpando...' : 'Limpar temporários'}</span>
                  </button>
                </div>
              </section>
            );
          })()}

          {/* Supabase Card */}
          {(() => {
            const supabaseRef =
              state.supabase.projectUrl.match(/^https:\/\/([a-z0-9-]+)\.supabase\.co/i)?.[1] ||
              'jpllpvfunpsqexnvjgdt';
            const hasAnonOrEnv = Boolean(
              overview?.envStatus.supabaseKeysEnv || state.supabase.anonKey?.trim()
            );
            const isMissingKeyState = !hasAnonOrEnv;
            const statusText =
              state.supabase.lastStatus === 'Online (Sem chave anon)'
                ? 'Falta chave pública (anon)'
                : state.supabase.lastStatus ||
                  (hasAnonOrEnv ? 'Chave configurada' : 'Falta chave pública (anon)');
            return (
              <section className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
                <div className="flex items-start justify-between gap-3 border-b border-zinc-100 pb-4 dark:border-zinc-900">
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                      <Database className="h-5 w-5" />
                    </span>
                    <div>
                      <h2 className="text-base font-bold text-zinc-950 dark:text-white">
                        Banco de Dados Supabase
                      </h2>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        PostgreSQL · Row Level Security · Sincronização REST
                      </p>
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                      state.supabase.lastStatus === 'Conectado (Pronto)'
                        ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                        : isMissingKeyState
                        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        : 'bg-zinc-100 text-zinc-700 dark:bg-zinc-900 dark:text-zinc-300'
                    }`}
                  >
                    {statusText}
                  </span>
                </div>

                <div className="space-y-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                      URL do Projeto Supabase
                    </span>
                    <input
                      type="url"
                      value={state.supabase.projectUrl}
                      onChange={(e) =>
                        setOverview((prev) =>
                          prev
                            ? {
                                ...prev,
                                state: {
                                  ...prev.state,
                                  supabase: {
                                    ...prev.state.supabase,
                                    projectUrl: e.target.value,
                                  },
                                },
                              }
                            : prev
                        )
                      }
                      placeholder="https://seu-projeto.supabase.co"
                      className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                      Chave Pública Supabase (anon / publishable)
                    </span>
                    <div
                      className={`flex items-center gap-2 rounded-xl border px-3 ${
                        isMissingKeyState
                          ? 'border-amber-400/70 bg-amber-50/50 dark:border-amber-500/40 dark:bg-amber-950/20'
                          : 'border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900'
                      }`}
                    >
                      <KeyRound className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                      <input
                        type={showSupabaseAnonKey ? 'text' : 'password'}
                        value={state.supabase.anonKey || ''}
                        onChange={(e) =>
                          setOverview((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  state: {
                                    ...prev.state,
                                    supabase: {
                                      ...prev.state.supabase,
                                      anonKey: e.target.value,
                                    },
                                  },
                                }
                              : prev
                          )
                        }
                        placeholder="Cole aqui sua chave sb_publishable_... ou eyJ..."
                        className="h-10 w-full bg-transparent font-mono text-xs text-zinc-950 focus:outline-none dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={() => setShowSupabaseAnonKey((v) => !v)}
                        aria-label={showSupabaseAnonKey ? 'Ocultar chave' : 'Mostrar chave'}
                        className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                      >
                        {showSupabaseAnonKey ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                    <span className="block text-[11px] text-zinc-500 dark:text-zinc-400">
                      Cole aqui a chave pública <strong>anon / publishable</strong> (nunca{' '}
                      <code className="font-mono">service_role</code> ou{' '}
                      <code className="font-mono">sb_secret_</code>). Para ativar para todos os
                      visitantes em hospedagem estática, defina também{' '}
                      <code className="font-mono">VITE_SUPABASE_ANON_KEY</code> no build do site.
                    </span>
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                      Schema PostgreSQL <span className="font-normal text-zinc-400">(padrão: public)</span>
                    </span>
                    <input
                      type="text"
                      value={state.supabase.schemaName}
                      onChange={(e) => {
                        const val = e.target.value;
                        const trimmed = val.trim();
                        if (isSupabaseApiKeyLike(trimmed)) {
                          if (isServiceRoleOrSecretKey(trimmed)) {
                            const warn =
                              'Você colou uma chave secreta (service_role/sb_secret) no campo Schema! Use apenas a chave pública no campo acima.';
                            setSupabaseTestStatus(warn);
                            showToast(warn);
                            return;
                          }
                          setOverview((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  state: {
                                    ...prev.state,
                                    supabase: {
                                      ...prev.state.supabase,
                                      schemaName: 'public',
                                      anonKey: trimmed,
                                    },
                                  },
                                }
                              : prev
                          );
                          showToast(
                            'Chave pública movida automaticamente para o campo "Chave Pública Supabase"!'
                          );
                          return;
                        }
                        setOverview((prev) =>
                          prev
                            ? {
                                ...prev,
                                state: {
                                  ...prev.state,
                                  supabase: {
                                    ...prev.state.supabase,
                                    schemaName: val,
                                  },
                                },
                              }
                            : prev
                        );
                      }}
                      placeholder="public"
                      className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                    />
                    <span className="block text-[11px] text-zinc-500 dark:text-zinc-400">
                      Deixe como <code className="font-mono">public</code> — não cole chaves de API aqui.
                    </span>
                  </label>
                </div>

                {isMissingKeyState && (
                  <div className="space-y-2.5 rounded-xl border border-amber-300/70 bg-amber-50/70 p-3.5 text-xs text-amber-950 dark:border-amber-500/30 dark:bg-amber-950/30 dark:text-amber-100">
                    <p className="font-semibold">
                      Seu Supabase está online! Faltam 2 passos rápidos para gravar usuários reais:
                    </p>
                    <ol className="list-inside list-decimal space-y-1 text-[11px] text-amber-900 dark:text-amber-200">
                      <li>
                        Abra as chaves do projeto <code className="font-mono">{supabaseRef}</code>,
                        copie a chave <strong>anon / public</strong> (ou <strong>Publishable</strong>)
                        e cole no campo acima.
                      </li>
                      <li>
                        Clique em <strong>Salvar Supabase</strong> → <strong>Copiar SQL</strong> e
                        execute no <strong>SQL Editor</strong> do Supabase.
                      </li>
                    </ol>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <a
                        href={`https://supabase.com/dashboard/project/${supabaseRef}/settings/api`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-amber-900 px-3 text-[11px] font-semibold text-white hover:bg-amber-800 dark:bg-amber-400 dark:text-zinc-950 dark:hover:bg-amber-300"
                      >
                        <span>1. Pegar Chave anon no Supabase</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                      <a
                        href={`https://supabase.com/dashboard/project/${supabaseRef}/sql/new`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-amber-800/30 bg-white/80 px-3 text-[11px] font-semibold text-amber-950 hover:bg-white dark:border-amber-400/30 dark:bg-zinc-900/80 dark:text-amber-100"
                      >
                        <span>2. Abrir SQL Editor</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {[
                    { key: 'autoSyncUsers' as const, label: 'Sincronizar usuários' },
                    { key: 'autoSyncPosts' as const, label: 'Sincronizar posts' },
                    { key: 'rlsEnforced' as const, label: 'Exigir RLS' },
                  ].map((opt) => (
                    <label
                      key={opt.key}
                      className="flex cursor-pointer items-center justify-between rounded-xl border border-zinc-200 px-3 py-2.5 text-xs font-medium text-zinc-800 dark:border-zinc-800 dark:text-zinc-200"
                    >
                      <span>{opt.label}</span>
                      <input
                        type="checkbox"
                        checked={state.supabase[opt.key]}
                        onChange={(e) =>
                          setOverview((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  state: {
                                    ...prev.state,
                                    supabase: {
                                      ...prev.state.supabase,
                                      [opt.key]: e.target.checked,
                                    },
                                  },
                                }
                              : prev
                          )
                        }
                        className="h-4 w-4 accent-emerald-600"
                      />
                    </label>
                  ))}
                </div>

                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  {hasAnonOrEnv ? (
                    <span className="font-medium text-emerald-600 dark:text-emerald-400">
                      Chave Supabase configurada! Novos usuários reais são gravados em{' '}
                      <code className="font-mono">{state.supabase.schemaName}.lumina_users</code>.
                      Se cadastros não aparecerem na tabela, clique em <strong>Copiar SQL</strong>,
                      execute no SQL Editor e clique em <strong>Sincronizar usuários</strong>.
                    </span>
                  ) : (
                    <>
                      Aguardando sua <strong>Chave Pública (anon / publishable)</strong> acima para
                      ativar o cadastro direto no projeto{' '}
                      <code className="font-mono">{supabaseRef}</code>.
                    </>
                  )}
                </p>

                {supabaseTestStatus && (
                  <p className="rounded-xl bg-zinc-100 px-3 py-2 text-xs text-zinc-800 dark:bg-zinc-900 dark:text-zinc-200">
                    {supabaseTestStatus}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => saveIntegrations({ supabase: state.supabase })}
                    className="h-10 rounded-xl bg-zinc-950 px-4 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950"
                  >
                    Salvar Supabase
                  </button>
                  <button
                    type="button"
                    disabled={testingKey === 'supabase' || !state.supabase.projectUrl.trim()}
                    onClick={() => testIntegration('supabase', state.supabase.projectUrl)}
                    className="h-10 rounded-xl border border-zinc-200 px-4 text-xs font-semibold text-zinc-800 hover:bg-zinc-50 disabled:opacity-45 dark:border-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-900"
                  >
                    {testingKey === 'supabase' ? 'Testando...' : 'Testar conexão'}
                  </button>
                  <button
                    type="button"
                    disabled={syncingSupabase || !state.supabase.projectUrl.trim()}
                    onClick={() => void syncSupabaseNow()}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-45"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${syncingSupabase ? 'animate-spin' : ''}`} />
                    <span>{syncingSupabase ? 'Sincronizando...' : 'Sincronizar usuários'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopySupabaseSql()}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-zinc-200 px-3.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copiar SQL</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadSupabaseSql}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-zinc-200 px-3.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Baixar SQL + RLS</span>
                  </button>
                  {hasAnonOrEnv && (
                    <button
                      type="button"
                      onClick={async () => {
                        const urlVal = (state.supabase.projectUrl || DEFAULT_SUPABASE_URL).trim();
                        const anonVal = (state.supabase.anonKey || '').trim();
                        const envLines = [
                          `VITE_SUPABASE_URL=${urlVal}`,
                          ...(anonVal && !isServiceRoleOrSecretKey(anonVal)
                            ? [`VITE_SUPABASE_ANON_KEY=${anonVal}`]
                            : []),
                        ].join('\n');
                        try {
                          await navigator.clipboard.writeText(envLines);
                          showToast('Variáveis VITE_SUPABASE_* copiadas para o build da hospedagem estática');
                        } catch {
                          setSupabaseTestStatus(envLines);
                        }
                      }}
                      className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-zinc-200 px-3.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copiar .env estático</span>
                    </button>
                  )}
                </div>

                {/* Detailed Supabase Sync Log & Cache/ID Disparity Auditor (Admin Only) */}
                <div className="mt-4 space-y-3 rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 dark:border-zinc-800 dark:bg-zinc-900/40">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                        Log de Depuração &amp; Auditoria de IDs (Supabase vs Cache Local)
                      </h3>
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        Detecta disparidades de IDs/UIDs, campos obrigatórios ausentes e falhas HTTP de persistência.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={runningSbAudit}
                        onClick={async () => {
                          setRunningSbAudit(true);
                          try {
                            const cfg = {
                              projectUrl:
                                state.supabase.projectUrl || DEFAULT_SUPABASE_URL,
                              schemaName: sanitizeSupabaseSchemaName(
                                state.supabase.schemaName
                              ),
                              anonKey:
                                (state.supabase.anonKey || '').trim() ||
                                getBrowserSupabaseConfig().anonKey,
                              autoSyncUsers: state.supabase.autoSyncUsers,
                            };
                            const remoteUsers = cfg.anonKey
                              ? await fetchPublicUsersFromSupabaseBrowser(cfg)
                              : [];
                            const audit = auditRealUsersVsSupabaseCache(
                              allUsers,
                              remoteUsers as unknown as typeof allUsers
                            );
                            setSbAuditResult(audit);
                            showToast(
                              audit.issues.length === 0
                                ? 'Auditoria concluída: nenhuma disparidade encontrada.'
                                : `Auditoria concluída: ${audit.issues.length} alerta(s) detectado(s).`
                            );
                          } finally {
                            setRunningSbAudit(false);
                          }
                        }}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-900 px-3 text-[11px] font-semibold text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-950"
                      >
                        <Search className="h-3.5 w-3.5" />
                        <span>
                          {runningSbAudit ? 'Auditando...' : 'Executar auditoria (IDs e campos)'}
                        </span>
                      </button>
                      {sbSyncLogs.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            clearSupabaseSyncLogs();
                            showToast('Log de sincronização limpo');
                          }}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-zinc-200 px-2.5 text-[11px] font-semibold text-zinc-600 hover:bg-white dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>Limpar log</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {sbAuditResult && (
                    <div className="space-y-2 rounded-lg border border-zinc-200 bg-white p-3 text-xs dark:border-zinc-800 dark:bg-zinc-950">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                          Resultado da auditoria ({formatRelativeTime(sbAuditResult.ranAt)})
                        </span>
                        <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          {sbAuditResult.checkedLocal} local(is) · {sbAuditResult.checkedRemote} no Supabase ·{' '}
                          <strong
                            className={
                              sbAuditResult.issues.length > 0
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }
                          >
                            {sbAuditResult.issues.length} divergência(s)
                          </strong>
                        </span>
                      </div>

                      {sbAuditResult.issues.length === 0 ? (
                        <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                          Todos os usuários reais locais e remotos estão consistentes em ID, auth_uid e campos obrigatórios.
                        </p>
                      ) : (
                        <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
                          {sbAuditResult.issues.map((issue, idx) => (
                            <div
                              key={`${issue.type}-${issue.userId || issue.username || idx}`}
                              className={`rounded-lg border px-2.5 py-2 text-[11px] ${
                                issue.severity === 'error'
                                  ? 'border-rose-200 bg-rose-50/70 text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200'
                                  : 'border-amber-200 bg-amber-50/70 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200'
                              }`}
                            >
                              <p className="font-semibold">{issue.summary}</p>
                              <p className="mt-0.5 opacity-85">{issue.details}</p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {sbSyncLogs.length === 0 ? (
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      Nenhum evento ou erro de sincronização registrado neste navegador.
                    </p>
                  ) : (
                    <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                      {sbSyncLogs.slice(0, 40).map((log) => (
                        <div
                          key={log.id}
                          className={`rounded-lg border px-2.5 py-2 text-[11px] ${
                            log.level === 'error'
                              ? 'border-rose-200 bg-rose-50/60 text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/25 dark:text-rose-200'
                              : log.level === 'warn'
                              ? 'border-amber-200 bg-amber-50/60 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/25 dark:text-amber-200'
                              : 'border-zinc-200 bg-white text-zinc-700 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-mono font-semibold uppercase">
                              [{log.category}]
                              {log.httpStatus ? ` HTTP ${log.httpStatus}` : ''}
                              {log.username ? ` · @${log.username}` : ''}
                            </span>
                            <span className="text-[10px] opacity-75">
                              {formatRelativeTime(log.timestamp)}
                            </span>
                          </div>
                          <p className="mt-0.5 font-medium">{log.summary}</p>
                          {log.details && (
                            <p className="mt-0.5 break-all font-mono text-[10px] opacity-80">
                              {log.details}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </section>
            );
          })()}
        </div>
      )}

      {/* TAB 3: SITE UPDATES (CHECK, DOWNLOAD CODE, UPLOAD UPDATE FILE) */}
      {activeTab === 'updates' && state && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {/* Left 2 Columns: Check, Download Source Code, Upload Update */}
          <div className="space-y-6 lg:col-span-2">
            {/* Version & Automated Update Channel */}
            <section className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                    Versão instalada no site
                  </p>
                  <div className="mt-1 flex flex-wrap items-baseline gap-2.5 text-xs text-zinc-500 dark:text-zinc-400">
                    <span className="font-mono text-2xl font-bold text-zinc-950 tabular-nums dark:text-white">
                      v{state.site.version}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      Canal {state.site.channel === 'beta' ? 'Beta' : 'Estável'}
                    </span>
                    {updateCheck?.checkedAt && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          Verificado {formatRelativeTime(updateCheck.checkedAt)}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={checkingUpdates}
                    onClick={handleCheckUpdates}
                    className="inline-flex h-10 items-center gap-2 rounded-xl bg-zinc-950 px-4 text-xs font-semibold text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-white dark:text-zinc-950"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${checkingUpdates ? 'animate-spin' : ''}`}
                    />
                    <span>Verificar agora</span>
                  </button>

                  <button
                    type="button"
                    disabled={downloadingCode}
                    onClick={() =>
                      handleDownloadProtected(
                        `/api/admin/updates/download-code${includeDistInDownload ? '?includeDist=1' : ''}`,
                        `lumina-source-v${state.site.version}.zip`
                      )
                    }
                    className="inline-flex h-10 items-center gap-2 rounded-xl border border-zinc-200 px-4 text-xs font-semibold text-zinc-800 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-900"
                  >
                    <FileCode2 className="h-4 w-4" />
                    <span>
                      {downloadingCode ? 'Compactando...' : 'Baixar o código (.zip)'}
                    </span>
                  </button>

                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-zinc-200 px-3 py-2 text-[11px] font-medium text-zinc-600 dark:border-zinc-800 dark:text-zinc-400">
                    <input
                      type="checkbox"
                      checked={includeDistInDownload}
                      onChange={(e) => setIncludeDistInDownload(e.target.checked)}
                      className="h-3.5 w-3.5 accent-sky-600"
                    />
                    <span>Incluir dist/</span>
                  </label>

                  <button
                    type="button"
                    onClick={handleDownloadEnvFile}
                    className="inline-flex h-10 items-center gap-2 rounded-xl border border-zinc-200 px-4 text-xs font-semibold text-zinc-800 hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-900"
                  >
                    <Download className="h-4 w-4" />
                    <span>Baixar .env</span>
                  </button>
                </div>
              </div>

              {updateCheck && (
                <div
                  className={`mt-5 rounded-xl border p-4 ${
                    updateCheck.hasUpdate
                      ? 'border-sky-500/40 bg-sky-50/75 dark:border-sky-500/35 dark:bg-sky-950/25'
                      : 'border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/60'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <CheckCircle2
                          className={`h-4 w-4 shrink-0 ${
                            updateCheck.hasUpdate
                              ? 'text-sky-600 dark:text-sky-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        />
                        <span className="text-sm font-bold text-zinc-950 dark:text-white">
                          {updateCheck.hasUpdate
                            ? 'Nova atualização disponível'
                            : `Site atualizado (v${updateCheck.currentVersion})`}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
                        {updateCheck.hasUpdate ? (
                          <>
                            <span className="font-mono font-semibold text-zinc-900 tabular-nums dark:text-zinc-100">
                              v{updateCheck.currentVersion} → v{updateCheck.latestVersion}
                            </span>
                            {' · '}
                            <span>{updateCheck.title || `Versão ${updateCheck.latestVersion}`}</span>
                            {' · '}
                            <span className="tabular-nums">{updateCheck.releaseDate}</span>
                          </>
                        ) : (
                          <>
                            Nenhuma atualização pendente no canal{' '}
                            {updateCheck.channel === 'beta' ? 'Beta' : 'Estável'} (
                            <span className="font-mono">{updateCheck.channelName}</span>)
                          </>
                        )}
                      </p>
                    </div>
                    {updateCheck.hasUpdate && (
                      <button
                        type="button"
                        disabled={applyingUpdate}
                        onClick={handleApplyRemoteUpdate}
                        className="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl bg-sky-600 px-4 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                      >
                        <ArrowDownToLine className="h-3.5 w-3.5" />
                        <span>
                          {applyingUpdate
                            ? 'Aplicando...'
                            : `Atualizar para v${updateCheck.latestVersion}`}
                        </span>
                      </button>
                    )}
                  </div>
                  {updateCheck.error && (
                    <p className="mt-2 text-xs font-medium text-rose-600 dark:text-rose-400">
                      {updateCheck.error}
                    </p>
                  )}
                  <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-zinc-700 dark:text-zinc-300">
                    {updateCheck.changelog.map((line, i) => (
                      <li key={i}>{line}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Site Update Channel Settings & Release Feed */}
              <div className="mt-5 space-y-4 border-t border-zinc-100 pt-5 dark:border-zinc-800/80">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-zinc-950 dark:text-white">
                      Canal de Atualização do Site
                    </h3>
                    <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                      Sempre que uma nova versão for publicada no canal escolhido, ela aparecerá automaticamente aqui como Nova atualização disponível.
                    </p>
                  </div>

                  <div className="inline-flex rounded-xl bg-zinc-100 p-1 dark:bg-zinc-900">
                    {(
                      [
                        { id: 'stable' as const, label: 'Estável' },
                        { id: 'beta' as const, label: 'Beta' },
                      ] as const
                    ).map((ch) => {
                      const selected = (state.site.channel || 'stable') === ch.id;
                      return (
                        <button
                          key={ch.id}
                          type="button"
                          onClick={() => handleSwitchUpdateChannel(ch.id)}
                          className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                            selected
                              ? 'bg-white text-zinc-950 shadow-xs dark:bg-zinc-800 dark:text-white'
                              : 'text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white'
                          }`}
                        >
                          {ch.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-zinc-200 px-3.5 py-2.5 text-xs font-medium text-zinc-800 dark:border-zinc-800 dark:text-zinc-200">
                  <span>Verificar atualizações automaticamente ao abrir o Painel ADM</span>
                  <input
                    type="checkbox"
                    checked={state.site.autoCheckUpdates !== false}
                    onChange={(e) =>
                      persistSiteRulesAndFlags({ autoCheckUpdates: e.target.checked })
                    }
                    className="h-4 w-4 accent-sky-600"
                  />
                </label>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                    URL do manifesto do canal de atualizações (opcional)
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="text"
                      value={updateChannelUrlInput}
                      onChange={(e) => setUpdateChannelUrlInput(e.target.value)}
                      placeholder={`Padrão integrado (${DEFAULT_PUBLIC_CHANNEL_PATH}) ou https://.../lumina-updates-channel.json`}
                      className="h-10 min-w-[220px] flex-1 rounded-xl border border-zinc-200 bg-zinc-50 px-3 font-mono text-xs text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={() => handleSaveUpdateChannelUrl()}
                      className="h-10 rounded-xl bg-zinc-950 px-4 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950"
                    >
                      Salvar canal
                    </button>
                    {updateChannelUrlInput.trim() && (
                      <button
                        type="button"
                        onClick={() => handleSaveUpdateChannelUrl('')}
                        className="h-10 rounded-xl border border-zinc-200 px-3 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
                      >
                        Restaurar padrão
                      </button>
                    )}
                  </div>
                  {envUpdateChannelUrl && (
                    <p className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                      Canal via ambiente (VITE_UPDATE_CHANNEL_URL): {envUpdateChannelUrl}
                    </p>
                  )}
                </div>

                {updateCheck && updateCheck.availableReleases.length > 0 && (
                  <div className="space-y-2 pt-1">
                    <p className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                      Versões disponíveis no canal
                    </p>
                    <div className="divide-y divide-zinc-100 rounded-xl border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
                      {updateCheck.availableReleases.map((rel) => {
                        const cmp = compareSemver(rel.version, state.site.version);
                        const isInstalled = cmp === 0;
                        const isNewer = cmp > 0;
                        return (
                          <div
                            key={`${rel.channel}:${rel.version}`}
                            className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2 text-xs">
                                <span className="font-mono font-bold text-zinc-950 tabular-nums dark:text-white">
                                  v{rel.version}
                                </span>
                                <span aria-hidden="true" className="text-zinc-400">
                                  ·
                                </span>
                                <span className="text-zinc-500 dark:text-zinc-400">
                                  {rel.channel === 'beta' ? 'Beta' : 'Estável'}
                                </span>
                                <span aria-hidden="true" className="text-zinc-400">
                                  ·
                                </span>
                                <span className="text-zinc-500 tabular-nums dark:text-zinc-400">
                                  {rel.releaseDate}
                                </span>
                                {isNewer && (
                                  <>
                                    <span aria-hidden="true" className="text-zinc-400">
                                      ·
                                    </span>
                                    <span className="font-semibold text-sky-600 dark:text-sky-400">
                                      Nova atualização disponível
                                    </span>
                                  </>
                                )}
                                {isInstalled && (
                                  <>
                                    <span aria-hidden="true" className="text-zinc-400">
                                      ·
                                    </span>
                                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                                      Instalada
                                    </span>
                                  </>
                                )}
                              </div>
                              <p className="mt-0.5 truncate text-xs text-zinc-600 dark:text-zinc-400">
                                {rel.title || rel.notes[0]}
                              </p>
                            </div>

                            {!isInstalled && (
                              <button
                                type="button"
                                disabled={applyingUpdate}
                                onClick={() => handleApplyChannelRelease(rel)}
                                className={`h-8 shrink-0 rounded-lg px-3 text-xs font-semibold disabled:opacity-50 ${
                                  isNewer
                                    ? 'bg-sky-600 text-white hover:bg-sky-700'
                                    : 'border border-zinc-200 text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900'
                                }`}
                              >
                                {isNewer ? 'Atualizar' : 'Aplicar'}
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* Full-Site ZIP Upload & Direct Hosting Replacement */}
            <section className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400">
                    <Archive className="h-5 w-5" />
                  </span>
                  <div>
                    <h2 className="text-base font-bold text-zinc-950 dark:text-white">
                      Atualizar Todos os Arquivos do Site via .ZIP (Hospedagem)
                    </h2>
                    <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                      Envie um arquivo <code className="font-mono">.zip</code> completo com os arquivos
                      do site (<code className="font-mono">src/</code>,{' '}
                      <code className="font-mono">server/</code>,{' '}
                      <code className="font-mono">public/</code>,{' '}
                      <code className="font-mono">dist/</code>,{' '}
                      <code className="font-mono">server.ts</code>) para atualizar os arquivos
                      diretamente na hospedagem preservando <code className="font-mono">.env</code> e
                      dados do painel.
                    </p>
                  </div>
                </div>
              </div>

              {!authStatus.serverAvailable && (
                <div className="mt-4 rounded-xl border border-amber-300/70 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
                  Para aplicar um arquivo .zip diretamente nos arquivos da hospedagem, acesse o painel
                  com o servidor Node.js ativo (<code className="font-mono">npm start</code>).
                </div>
              )}

              <div className="mt-4 flex flex-col items-center justify-center rounded-2xl border border-dashed border-sky-300 bg-sky-50/40 px-6 py-7 text-center dark:border-sky-800/70 dark:bg-sky-950/15">
                <Archive className="mb-2 h-6 w-6 text-sky-600 dark:text-sky-400" />
                <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  {zipInspecting
                    ? 'Analisando conteúdo do arquivo .zip...'
                    : zipUpdateFile
                    ? `Selecionado: ${zipUpdateFile.name} (${(zipUpdateFile.size / (1024 * 1024)).toFixed(2)} MB)`
                    : 'Enviar pacote .zip completo do site'}
                </p>
                <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                  Aceita <code className="font-mono">lumina-source-*.zip</code>, ZIP do GitHub ou
                  pasta <code className="font-mono">dist.zip</code> até 80 MB
                </p>
                <input
                  ref={zipFileInputRef}
                  type="file"
                  accept=".zip,application/zip,application/x-zip-compressed"
                  onChange={handleSelectZipUpdateFile}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={zipInspecting || applyingUpdate || !authStatus.serverAvailable}
                  onClick={() => zipFileInputRef.current?.click()}
                  className="mt-4 inline-flex h-10 items-center gap-2 rounded-xl bg-sky-600 px-5 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                >
                  <Upload className="h-4 w-4" />
                  <span>
                    {zipInspecting
                      ? 'Lendo .zip...'
                      : zipUpdateFile
                      ? 'Escolher outro .zip'
                      : 'Selecionar arquivo .zip completo'}
                  </span>
                </button>
              </div>

              {zipInspection && (
                <div className="mt-4 space-y-4 rounded-xl border border-zinc-200 bg-zinc-50/80 p-4 dark:border-zinc-800 dark:bg-zinc-900/50">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-zinc-950 dark:text-white">
                        Prévia da atualização na hospedagem
                      </p>
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        {zipInspection.writableCount} arquivos serão gravados (
                        {(zipInspection.totalUncompressedBytes / (1024 * 1024)).toFixed(2)} MB
                        descompactados)
                        {zipInspection.skippedCount > 0 &&
                          ` · ${zipInspection.skippedCount} protegidos preservados`}
                      </p>
                    </div>
                    {zipInspection.detectedVersion && (
                      <span className="rounded-lg bg-sky-500/10 px-2.5 py-1 font-mono text-xs font-semibold text-sky-700 dark:text-sky-300">
                        Detectada v{zipInspection.detectedVersion}
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-5">
                    {[
                      { label: 'Frontend (src/)', count: zipInspection.categoryCounts.src },
                      { label: 'Backend (server)', count: zipInspection.categoryCounts.server },
                      { label: 'Público (public/)', count: zipInspection.categoryCounts.public },
                      { label: 'Build (dist/)', count: zipInspection.categoryCounts.dist },
                      { label: 'Raiz / Config', count: zipInspection.categoryCounts.config },
                    ].map((cat) => (
                      <div
                        key={cat.label}
                        className="rounded-lg border border-zinc-200 bg-white px-2.5 py-2 dark:border-zinc-800 dark:bg-zinc-950"
                      >
                        <p className="text-[10px] text-zinc-500 dark:text-zinc-400">{cat.label}</p>
                        <p className="mt-0.5 font-mono font-bold text-zinc-950 tabular-nums dark:text-white">
                          {cat.count}
                        </p>
                      </div>
                    ))}
                  </div>

                  {zipInspection.samplePaths.length > 0 && (
                    <div className="max-h-28 overflow-y-auto rounded-lg border border-zinc-200 bg-white p-2.5 font-mono text-[11px] text-zinc-600 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400">
                      {zipInspection.samplePaths.map((p) => (
                        <div key={p} className="truncate">
                          {p}
                        </div>
                      ))}
                      {zipInspection.writableCount > zipInspection.samplePaths.length && (
                        <div className="mt-1 text-zinc-400">
                          + {zipInspection.writableCount - zipInspection.samplePaths.length}{' '}
                          outros arquivos...
                        </div>
                      )}
                    </div>
                  )}

                  <div className="grid gap-2.5 sm:grid-cols-[160px_1fr]">
                    <label className="block space-y-1">
                      <span className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-400">
                        Versão após aplicar
                      </span>
                      <input
                        type="text"
                        value={zipTargetVersion}
                        onChange={(e) => setZipTargetVersion(e.target.value)}
                        placeholder={suggestNextPatchVersion(state.site.version)}
                        className="h-9 w-full rounded-xl border border-zinc-200 bg-white px-3 font-mono text-xs text-zinc-950 dark:border-zinc-800 dark:bg-zinc-950 dark:text-white"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-400">
                        Descrição da atualização (opcional)
                      </span>
                      <input
                        type="text"
                        value={zipCustomNote}
                        onChange={(e) => setZipCustomNote(e.target.value)}
                        placeholder="Ex: Novo layout do Reels e correções na hospedagem"
                        className="h-9 w-full rounded-xl border border-zinc-200 bg-white px-3 text-xs text-zinc-950 dark:border-zinc-800 dark:bg-zinc-950 dark:text-white"
                      />
                    </label>
                  </div>

                  <div className="space-y-2 text-xs text-zinc-700 dark:text-zinc-300">
                    <label className="flex cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={zipCreateBackup}
                        onChange={(e) => setZipCreateBackup(e.target.checked)}
                        className="h-4 w-4 accent-sky-600"
                      />
                      <span>Criar backup automático dos arquivos antes de substituir</span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={zipAutoRebuild}
                        onChange={(e) => setZipAutoRebuild(e.target.checked)}
                        className="h-4 w-4 accent-sky-600"
                      />
                      <span>
                        Recompilar build de produção (<code className="font-mono">dist/</code>) se{' '}
                        <code className="font-mono">src/</code> mudar
                      </span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={zipPurgeCloudflare}
                        onChange={(e) => setZipPurgeCloudflare(e.target.checked)}
                        className="h-4 w-4 accent-sky-600"
                      />
                      <span>Limpar cache da Cloudflare e navegadores após aplicar</span>
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={applyingUpdate}
                      onClick={() => void handleApplyZipUpdate()}
                      className="inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-600 px-5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <ArrowDownToLine className="h-4 w-4" />
                      <span>
                        {applyingUpdate
                          ? 'Gravando arquivos e aplicando...'
                          : 'Aplicar todos os arquivos (.zip) na hospedagem'}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={applyingUpdate}
                      onClick={() => {
                        setZipUpdateFile(null);
                        setZipInspection(null);
                      }}
                      className="inline-flex h-10 items-center rounded-xl border border-zinc-200 px-4 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              )}

              {zipApplyResult && (
                <div className="mt-4 space-y-2 rounded-xl border border-emerald-300/70 bg-emerald-50/75 p-4 text-xs text-emerald-950 dark:border-emerald-800/60 dark:bg-emerald-950/30 dark:text-emerald-100">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-bold">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                      <span>
                        Atualização v{zipApplyResult.version} aplicada na hospedagem!
                      </span>
                    </div>
                    {zipApplyResult.cloudflarePurged && (
                      <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                        Cache Cloudflare limpo
                      </span>
                    )}
                  </div>
                  <p>
                    {zipApplyResult.filesWritten} arquivos substituídos/criados
                    {zipApplyResult.filesSkipped > 0
                      ? ` · ${zipApplyResult.filesSkipped} arquivos protegidos preservados`
                      : ''}
                    . {zipApplyResult.rebuildStatus}
                  </p>
                  {zipApplyResult.backendChanged && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300/70 bg-amber-50 px-3 py-2 text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
                      <span>
                        Arquivos do servidor (<code className="font-mono">server.ts</code> /{' '}
                        <code className="font-mono">server/</code>) foram atualizados. Reinicie o
                        processo Node.js para ativar o novo backend.
                      </span>
                      <button
                        type="button"
                        disabled={restartingServer}
                        onClick={() => void handleRestartServerNode()}
                        className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-amber-600 px-3 text-[11px] font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                      >
                        <RefreshCw className={`h-3 w-3 ${restartingServer ? 'animate-spin' : ''}`} />
                        <span>{restartingServer ? 'Reiniciando...' : 'Reiniciar servidor Node.js'}</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {hostingBackups.length > 0 && (
                <div className="mt-4 space-y-2 border-t border-zinc-100 pt-4 dark:border-zinc-800/80">
                  <p className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                    Backups recentes na hospedagem (reverter se necessário)
                  </p>
                  <div className="divide-y divide-zinc-100 rounded-xl border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
                    {hostingBackups.map((bk) => (
                      <div
                        key={bk.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                      >
                        <div>
                          <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                            v{bk.versionBefore} → v{bk.versionAfter}
                          </span>
                          <span className="ml-2 text-zinc-500 dark:text-zinc-400">
                            {bk.overwrittenFiles.length} arquivos salvos ·{' '}
                            {formatRelativeTime(bk.createdAt)}
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={restoringBackupId === bk.id || applyingUpdate}
                          onClick={() => void handleRollbackBackup(bk.id)}
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900"
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>
                            {restoringBackupId === bk.id ? 'Restaurando...' : 'Restaurar backup'}
                          </span>
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>

            {/* Upload & Export JSON Update Package */}
            <section className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-zinc-950 dark:text-white">
                    Atualizar via pacote de configuração (.json)
                  </h2>
                  <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                    Gere um pacote <code className="font-mono">.json</code> com a versão e todas
                    as configurações atuais do site ou selecione um arquivo existente para aplicar.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    handleDownloadProtected(
                      `/api/admin/updates/sample-package?version=${encodeURIComponent(
                        state.site.version
                      )}`,
                      `lumina-update-${state.site.version}.json`
                    )
                  }
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Baixar lumina-update-{state.site.version}.json</span>
                </button>
              </div>

              {/* Generate a new incremented update package with current site edits */}
              <div className="mt-4 space-y-3 rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 dark:border-zinc-800 dark:bg-zinc-900/50">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                    Gerar novo pacote com as melhorias atuais (v{state.site.version} → v
                    {exportPackageVersion || suggestNextPatchVersion(state.site.version)})
                  </p>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-[150px_1fr_auto]">
                  <input
                    type="text"
                    value={exportPackageVersion}
                    onChange={(e) => setExportPackageVersion(e.target.value)}
                    placeholder={suggestNextPatchVersion(state.site.version)}
                    aria-label="Versão do novo pacote de atualização"
                    className="h-10 rounded-xl border border-zinc-200 bg-white px-3 font-mono text-xs text-zinc-950 focus:border-zinc-400 focus:outline-none dark:border-zinc-800 dark:bg-zinc-950 dark:text-white"
                  />
                  <input
                    type="text"
                    value={exportPackageNote}
                    onChange={(e) => setExportPackageNote(e.target.value)}
                    placeholder="Resumo das alterações no site (opcional)"
                    aria-label="Notas da nova versão"
                    className="h-10 rounded-xl border border-zinc-200 bg-white px-3 text-xs text-zinc-950 focus:border-zinc-400 focus:outline-none dark:border-zinc-800 dark:bg-zinc-950 dark:text-white"
                  />
                  <button
                    type="button"
                    disabled={downloadingCode}
                    onClick={() => void handleGenerateCustomUpdatePackage()}
                    className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-zinc-950 px-4 text-xs font-semibold text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Gerar v{exportPackageVersion.trim() || suggestNextPatchVersion(state.site.version)}</span>
                  </button>
                </div>
              </div>

              <div className="mt-4 flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-300 bg-zinc-50/60 px-6 py-8 text-center dark:border-zinc-700 dark:bg-zinc-900/40">
                <Upload className="mb-2 h-6 w-6 text-zinc-500" />
                <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Inserir arquivo de atualização (.json)
                </p>
                <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                  Aceita pacotes <code className="font-mono">lumina-update-*.json</code> com
                  versão semântica e notas da versão
                </p>
                <input
                  ref={updateFileRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleUploadUpdateFile}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={applyingUpdate}
                  onClick={() => updateFileRef.current?.click()}
                  className="mt-4 inline-flex h-10 items-center gap-2 rounded-xl bg-zinc-950 px-5 text-xs font-semibold text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-white dark:text-zinc-950"
                >
                  <Upload className="h-4 w-4" />
                  <span>
                    {applyingUpdate ? 'Instalando...' : 'Selecionar arquivo .json e atualizar'}
                  </span>
                </button>
              </div>
            </section>
          </div>

          {/* Right Column: Global Flags + History */}
          <div className="space-y-6">
            <section className="space-y-3 rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
              <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                Controles de Publicação do Site
              </h2>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                  Aviso global no topo do feed
                </span>
                <input
                  type="text"
                  value={state.site.announcementBanner}
                  onChange={(e) =>
                    setOverview((prev) =>
                      prev
                        ? {
                            ...prev,
                            state: {
                              ...prev.state,
                              site: {
                                ...prev.state.site,
                                announcementBanner: e.target.value,
                              },
                            },
                          }
                        : prev
                    )
                  }
                  placeholder="Deixe vazio para ocultar"
                  className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-zinc-200 px-3 py-2.5 text-xs font-medium text-zinc-800 dark:border-zinc-800 dark:text-zinc-200">
                <span>Modo manutenção no feed</span>
                <input
                  type="checkbox"
                  checked={state.site.maintenanceMode}
                  onChange={(e) =>
                    setOverview((prev) =>
                      prev
                        ? {
                            ...prev,
                            state: {
                              ...prev.state,
                              site: {
                                ...prev.state.site,
                                maintenanceMode: e.target.checked,
                              },
                            },
                          }
                        : prev
                    )
                  }
                  className="h-4 w-4 accent-amber-600"
                />
              </label>

              <div className="space-y-2 pt-1">
                <p className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                  Recursos dinâmicos ativos no site
                </p>
                {[
                  { key: 'showSuggestions' as const, label: 'Sugestões para Você na barra lateral' },
                  { key: 'enableTextPosts' as const, label: 'Publicações de texto no feed' },
                  { key: 'enableStoryMusic' as const, label: 'Música MP3 nos Stories' },
                  { key: 'enableStoryTemplates' as const, label: 'Templates coloridos nos Stories' },
                  { key: 'enableCalls' as const, label: 'Chamadas de áudio e vídeo no bate-papo' },
                  { key: 'showVersionBadge' as const, label: 'Selo de versão e novidades no rodapé' },
                ].map((feat) => {
                  const activeFeatures = state.site.features || DEFAULT_SITE_FEATURES;
                  return (
                    <label
                      key={feat.key}
                      className="flex cursor-pointer items-center justify-between rounded-xl border border-zinc-200 px-3 py-2 text-xs font-medium text-zinc-800 dark:border-zinc-800 dark:text-zinc-200"
                    >
                      <span>{feat.label}</span>
                      <input
                        type="checkbox"
                        checked={activeFeatures[feat.key] !== false}
                        onChange={(e) =>
                          setOverview((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  state: {
                                    ...prev.state,
                                    site: {
                                      ...prev.state.site,
                                      features: {
                                        ...DEFAULT_SITE_FEATURES,
                                        ...(prev.state.site.features || {}),
                                        [feat.key]: e.target.checked,
                                      },
                                    },
                                  },
                                }
                              : prev
                          )
                        }
                        className="h-4 w-4 accent-sky-600"
                      />
                    </label>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() =>
                  persistSiteRulesAndFlags({
                    announcementBanner: state.site.announcementBanner,
                    maintenanceMode: state.site.maintenanceMode,
                    features: state.site.features || DEFAULT_SITE_FEATURES,
                  })
                }
                className="h-10 w-full rounded-xl bg-zinc-950 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950"
              >
                Aplicar no site
              </button>
            </section>

            {/* Content Moderation Controls */}
            {(() => {
              const activeModeration = normalizeContentModeration(state.site.contentModeration);
              const updateModerationState = (patch: Partial<ContentModerationConfig>) => {
                setOverview((prev) =>
                  prev
                    ? {
                        ...prev,
                        state: {
                          ...prev.state,
                          site: {
                            ...prev.state.site,
                            contentModeration: normalizeContentModeration({
                              ...(prev.state.site.contentModeration || DEFAULT_CONTENT_MODERATION),
                              ...patch,
                            }),
                          },
                        },
                      }
                    : prev
                );
              };

              return (
                <section className="space-y-3.5 rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
                  <div className="flex items-start gap-2.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400">
                      <Shield className="h-4 w-4" />
                    </span>
                    <div>
                      <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                        Controle de Conteúdo & Moderação
                      </h2>
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        Bloqueios automáticos aplicados em publicações, stories e comentários.
                      </p>
                    </div>
                  </div>

                  {/* Permanent Zero-Tolerance CSAM Lock */}
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50/80 px-3 py-2.5 dark:border-rose-900/50 dark:bg-rose-950/30">
                    <div>
                      <p className="text-xs font-semibold text-rose-900 dark:text-rose-200">
                        Pornografia infantil (CSAM)
                      </p>
                      <p className="text-[11px] text-rose-700 dark:text-rose-300">
                        Bloqueio permanente e obrigatório sem exceções.
                      </p>
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-rose-600 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                      <Lock className="h-3 w-3" />
                      Sempre ativo
                    </span>
                  </div>

                  <div className="space-y-2">
                    {[
                      {
                        key: 'blockPornography' as const,
                        label: 'Bloquear pornografia e conteúdo adulto',
                      },
                      {
                        key: 'blockProfanityComments' as const,
                        label: 'Bloquear comentários com palavrões',
                      },
                      {
                        key: 'blockPornComments' as const,
                        label: 'Bloquear comentários com temática pornográfica',
                      },
                    ].map((item) => (
                      <label
                        key={item.key}
                        className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-zinc-200 px-3 py-2 text-xs font-medium text-zinc-800 dark:border-zinc-800 dark:text-zinc-200"
                      >
                        <span>{item.label}</span>
                        <input
                          type="checkbox"
                          checked={activeModeration[item.key]}
                          onChange={(e) =>
                            updateModerationState({ [item.key]: e.target.checked })
                          }
                          className="h-4 w-4 accent-sky-600"
                        />
                      </label>
                    ))}
                  </div>

                  <div>
                    <p className="mb-1.5 text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                      Conteúdo violento / gráfico
                    </p>
                    <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-900">
                      {(
                        [
                          { id: 'cover' as ViolentContentMode, label: 'Cobrir aviso' },
                          { id: 'block' as ViolentContentMode, label: 'Bloquear' },
                          { id: 'allow' as ViolentContentMode, label: 'Permitir' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            updateModerationState({ violentContentMode: opt.id })
                          }
                          className={`rounded-lg py-1.5 text-[11px] font-semibold transition-colors ${
                            activeModeration.violentContentMode === opt.id
                              ? 'bg-white text-zinc-950 shadow-xs dark:bg-zinc-800 dark:text-white'
                              : 'text-zinc-600 dark:text-zinc-400'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                      Termos extras bloqueados (vírgula ou linha)
                    </label>
                    <textarea
                      rows={2}
                      value={
                        customTermsDraft ??
                        (activeModeration.customBlockedTerms || []).join(', ')
                      }
                      onChange={(e) => {
                        const raw = e.target.value;
                        setCustomTermsDraft(raw);
                        const terms = raw
                          .split(/[,;\n]+/)
                          .map((t) => t.trim().toLowerCase())
                          .filter((t) => t.length >= 2 && t.length <= 64);
                        updateModerationState({ customBlockedTerms: terms });
                      }}
                      onBlur={() => setCustomTermsDraft(null)}
                      placeholder="Ex: palavra1, palavra2..."
                      className="w-full resize-none rounded-xl border border-zinc-200 bg-zinc-50 p-2.5 text-xs text-zinc-900 focus:border-zinc-400 focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setCustomTermsDraft(null);
                      void persistSiteRulesAndFlags({
                        contentModeration: activeModeration,
                      });
                    }}
                    className="h-10 w-full rounded-xl bg-rose-600 text-xs font-semibold text-white hover:bg-rose-700"
                  >
                    Salvar moderação
                  </button>
                </section>
              );
            })()}

            {!authStatus.envConfigured && (
              <section className="space-y-3 rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                      Senha Administrativa ({ADMIN_EMAIL})
                    </h2>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      Gere ou altere a senha de acesso ao painel para esta conta.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const generated = generateStrongPasscode();
                      setNewAdminPasscode(generated);
                      setShowNewAdminPasscode(true);
                      showToast('Nova senha gerada. Clique em Salvar nova senha.');
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-zinc-100 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-900 hover:bg-zinc-200 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Gerar senha</span>
                  </button>
                </div>

                <form onSubmit={handleRotateAdminPasscode} className="space-y-2.5">
                  <div className="flex items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 px-3 dark:border-zinc-800 dark:bg-zinc-900">
                    <KeyRound className="h-4 w-4 text-zinc-400" />
                    <input
                      type={showNewAdminPasscode ? 'text' : 'password'}
                      value={newAdminPasscode}
                      onChange={(e) => setNewAdminPasscode(e.target.value)}
                      placeholder="Nova senha de ADM (mín. 6 caracteres)"
                      className="h-10 flex-1 bg-transparent font-mono text-xs text-zinc-950 focus:outline-none dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewAdminPasscode((v) => !v)}
                      className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                    >
                      {showNewAdminPasscode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                    {newAdminPasscode && (
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(newAdminPasscode);
                          showToast('Senha copiada');
                        }}
                        className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                      >
                        <Copy className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                  <button
                    type="submit"
                    disabled={updatingAdminPasscode}
                    className="h-10 w-full rounded-xl bg-sky-600 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                  >
                    {updatingAdminPasscode ? 'Salvando...' : 'Salvar nova senha de ADM'}
                  </button>
                </form>
              </section>
            )}

            <section className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
              <h2 className="mb-3 text-sm font-bold text-zinc-950 dark:text-white">
                Histórico de versões
              </h2>
              <div className="space-y-3">
                {state.site.updateHistory.map((item) => (
                  <div
                    key={item.id}
                    className="border-b border-zinc-100 pb-3 last:border-0 last:pb-0 dark:border-zinc-900"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono font-semibold text-zinc-950 dark:text-white">
                        v{item.version}
                      </span>
                      <span className="text-zinc-400">
                        {item.source === 'zip'
                          ? 'Pacote .zip'
                          : item.source === 'upload'
                          ? 'Arquivo local'
                          : 'Remoto'}{' '}
                        · {formatRelativeTime(item.appliedAt)}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
                      {item.notes[0]}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* TAB 4: SELF-HOSTED WORDPRESS FULL CONTROL */}
      {activeTab === 'wordpress' && state && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <section className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950 lg:col-span-2">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-100 pb-4 dark:border-zinc-900">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400">
                  <Globe className="h-5 w-5" />
                </span>
                <div>
                  <h2 className="text-base font-bold text-zinc-950 dark:text-white">
                    WordPress Auto-Hospedado (Controle Total)
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Gere Docker, Nginx, wp-config.php, plugin Bridge e exporte seu conteúdo
                    WXR para rodar em servidor próprio.
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                  Domínio / URL do WordPress
                </span>
                <input
                  type="url"
                  value={state.wordpress.siteUrl}
                  onChange={(e) =>
                    setOverview((prev) =>
                      prev
                        ? {
                            ...prev,
                            state: {
                              ...prev.state,
                              wordpress: {
                                ...prev.state.wordpress,
                                siteUrl: e.target.value,
                              },
                            },
                          }
                        : prev
                    )
                  }
                  placeholder="https://meudominio.com.br"
                  className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                  Título da Instância
                </span>
                <input
                  type="text"
                  value={state.wordpress.siteTitle}
                  onChange={(e) =>
                    setOverview((prev) =>
                      prev
                        ? {
                            ...prev,
                            state: {
                              ...prev.state,
                              wordpress: {
                                ...prev.state.wordpress,
                                siteTitle: e.target.value,
                              },
                            },
                          }
                        : prev
                    )
                  }
                  className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                  Banco de Dados
                </span>
                <select
                  value={state.wordpress.dbEngine}
                  onChange={(e) =>
                    setOverview((prev) =>
                      prev
                        ? {
                            ...prev,
                            state: {
                              ...prev.state,
                              wordpress: {
                                ...prev.state.wordpress,
                                dbEngine:
                                  e.target.value === 'mysql-8' ? 'mysql-8' : 'mariadb-11',
                              },
                            },
                          }
                        : prev
                    )
                  }
                  className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                >
                  <option value="mariadb-11">MariaDB 11.4</option>
                  <option value="mysql-8">MySQL 8.4</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                  Versão do PHP
                </span>
                <select
                  value={state.wordpress.phpVersion}
                  onChange={(e) =>
                    setOverview((prev) =>
                      prev
                        ? {
                            ...prev,
                            state: {
                              ...prev.state,
                              wordpress: {
                                ...prev.state.wordpress,
                                phpVersion: e.target.value === '8.2' ? '8.2' : '8.3',
                              },
                            },
                          }
                        : prev
                    )
                  }
                  className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                >
                  <option value="8.3">PHP 8.3 FPM</option>
                  <option value="8.2">PHP 8.2 FPM</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                  Nome do Banco
                </span>
                <input
                  type="text"
                  value={state.wordpress.dbName}
                  onChange={(e) =>
                    setOverview((prev) =>
                      prev
                        ? {
                            ...prev,
                            state: {
                              ...prev.state,
                              wordpress: {
                                ...prev.state.wordpress,
                                dbName: e.target.value,
                              },
                            },
                          }
                        : prev
                    )
                  }
                  className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                  Prefixo das Tabelas
                </span>
                <input
                  type="text"
                  value={state.wordpress.tablePrefix}
                  onChange={(e) =>
                    setOverview((prev) =>
                      prev
                        ? {
                            ...prev,
                            state: {
                              ...prev.state,
                              wordpress: {
                                ...prev.state.wordpress,
                                tablePrefix: e.target.value,
                              },
                            },
                          }
                        : prev
                    )
                  }
                  className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                />
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                Estrutura de Links Permanentes
              </span>
              <select
                value={state.wordpress.permalinks}
                onChange={(e) =>
                  setOverview((prev) =>
                    prev
                      ? {
                          ...prev,
                          state: {
                            ...prev.state,
                            wordpress: {
                              ...prev.state.wordpress,
                              permalinks: e.target.value,
                            },
                          },
                        }
                      : prev
                  )
                }
                className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
              >
                <option value="/%postname%/">Nome do post (/%postname%/)</option>
                <option value="/%year%/%monthnum%/%postname%/">
                  Data e nome (/%year%/%monthnum%/%postname%/)
                </option>
                <option value="/archives/%post_id%">Numérico (/archives/%post_id%)</option>
              </select>
            </label>

            {/* Infrastructure Control Toggles */}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                { key: 'sslEnabled' as const, label: 'SSL / HTTPS' },
                { key: 'redisCache' as const, label: 'Cache Redis' },
                { key: 'disableXmlRpc' as const, label: 'Bloquear XML-RPC' },
                { key: 'maintenanceMode' as const, label: 'Manutenção WP' },
              ].map((opt) => (
                <label
                  key={opt.key}
                  className="flex cursor-pointer items-center justify-between rounded-xl border border-zinc-200 px-3 py-2.5 text-xs font-medium text-zinc-800 dark:border-zinc-800 dark:text-zinc-200"
                >
                  <span>{opt.label}</span>
                  <input
                    type="checkbox"
                    checked={state.wordpress[opt.key]}
                    onChange={(e) =>
                      setOverview((prev) =>
                        prev
                          ? {
                              ...prev,
                              state: {
                                ...prev.state,
                                wordpress: {
                                  ...prev.state.wordpress,
                                  [opt.key]: e.target.checked,
                                },
                              },
                            }
                          : prev
                      )
                    }
                    className="h-4 w-4 accent-sky-600"
                  />
                </label>
              ))}
            </div>

            {wpTestStatus && (
              <p className="rounded-xl bg-zinc-100 px-3 py-2 text-xs text-zinc-800 dark:bg-zinc-900 dark:text-zinc-200">
                {wpTestStatus}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => saveIntegrations({ wordpress: state.wordpress })}
                className="h-10 rounded-xl bg-zinc-950 px-4 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950"
              >
                Salvar configuração
              </button>

              <button
                type="button"
                disabled={downloadingCode}
                onClick={() =>
                  handleDownloadProtected(
                    '/api/admin/wordpress/download-kit',
                    'lumina-wordpress-selfhosted.zip'
                  )
                }
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-sky-600 px-4 text-xs font-semibold text-white hover:bg-sky-700"
              >
                <Download className="h-4 w-4" />
                <span>Baixar Kit Servidor Docker (.zip)</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadWordPressPluginZip}
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-4 text-xs font-semibold text-sky-800 hover:bg-sky-100 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-300 dark:hover:bg-sky-950"
              >
                <Download className="h-4 w-4" />
                <span>Baixar Plugin Bridge (.zip)</span>
              </button>

              <button
                type="button"
                onClick={handleExportWordPressWxr}
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-zinc-200 px-4 text-xs font-semibold text-zinc-800 hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-900"
              >
                <Download className="h-4 w-4" />
                <span>Exportar Posts WXR (.xml)</span>
              </button>

              <button
                type="button"
                disabled={testingKey === 'wordpress' || !state.wordpress.siteUrl.trim()}
                onClick={() => testIntegration('wordpress', state.wordpress.siteUrl)}
                className="h-10 rounded-xl border border-zinc-200 px-4 text-xs font-semibold text-zinc-800 hover:bg-zinc-50 disabled:opacity-45 dark:border-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-900"
              >
                {testingKey === 'wordpress' ? 'Conectando...' : 'Testar WP REST API'}
              </button>
            </div>
          </section>

          {/* Right Column: Included Kit Files & Synced WP Posts */}
          <div className="space-y-6">
            <section className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
              <h3 className="mb-3 text-sm font-bold text-zinc-950 dark:text-white">
                Onde usar cada arquivo no WordPress
              </h3>
              <ul className="space-y-2 text-xs text-zinc-600 dark:text-zinc-400">
                <li>
                  <strong className="font-mono text-zinc-900 dark:text-zinc-200">
                    lumina-wordpress-wxr.xml
                  </strong>{' '}
                  — Envie em <strong>Ferramentas &gt; Importar &gt; WordPress</strong> para
                  importar suas publicações.
                </li>
                <li>
                  <strong className="font-mono text-zinc-900 dark:text-zinc-200">
                    lumina-bridge-plugin.zip
                  </strong>{' '}
                  — Envie em <strong>Plugins &gt; Adicionar novo &gt; Enviar plugin</strong> (ativa{' '}
                  <code className="font-mono">[lumina_feed]</code> e{' '}
                  <code className="font-mono">/wp-json/lumina/v1/health</code>).
                </li>
                <li>
                  <strong className="font-mono text-zinc-900 dark:text-zinc-200">
                    lumina-wordpress-selfhosted.zip
                  </strong>{' '}
                  — Apenas para subir seu servidor próprio via Docker (<code className="font-mono">docker compose up -d</code>);{' '}
                  <strong>não envie este .zip no importador do WordPress</strong>.
                </li>
                <li>
                  <strong className="font-mono text-zinc-900 dark:text-zinc-200">
                    Stack do Kit
                  </strong>{' '}
                  — PHP {state.wordpress.phpVersion}, {state.wordpress.dbEngine}, Nginx
                  {state.wordpress.redisCache ? ', Redis' : ''}, prefixo{' '}
                  <code className="font-mono">{state.wordpress.tablePrefix}</code>.
                </li>
              </ul>
            </section>

            <section className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
              <h3 className="mb-2 text-sm font-bold text-zinc-950 dark:text-white">
                Posts sincronizados via REST API
              </h3>
              {wpSyncedPosts.length === 0 ? (
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Informe a URL do seu WordPress auto-hospedado e clique em &ldquo;Testar WP
                  REST API&rdquo; para listar publicações remotas.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {wpSyncedPosts.map((wpPost) => (
                    <div
                      key={wpPost.id}
                      className="border-b border-zinc-100 pb-2 last:border-0 last:pb-0 dark:border-zinc-900"
                    >
                      <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        {wpPost.title}
                      </p>
                      <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                        {wpPost.link}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {siteMetaNotice(state?.site.maintenanceMode)}
    </div>
  );
}

function siteMetaNotice(maintenanceMode?: boolean) {
  if (!maintenanceMode) return null;
  return (
    <div className="mt-6 flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
      <AlertTriangle className="h-4 w-4 shrink-0" />
      <span>
        O modo manutenção está ativo para visitantes no feed; você continua com acesso total ao
        Painel Administrativo.
      </span>
    </div>
  );
}
