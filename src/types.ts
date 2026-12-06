export type NavSection =
  | 'feed'
  | 'explore'
  | 'reels'
  | 'messages'
  | 'notifications'
  | 'profile'
  | 'admin';

export type PostCategory =
  | 'Fotografia'
  | 'Arquitetura'
  | 'Gastronomia'
  | 'Viagem'
  | 'Design'
  | 'Arte'
  | 'Esporte'
  | 'Música'
  | 'Tecnologia'
  | 'Entretenimento';

export interface UserProfile {
  id: string;
  uid?: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  coverUrl?: string;
  bio: string;
  email?: string;
  website?: string;
  birthDate?: string;
  location?: string;
  latitude?: number;
  longitude?: number;
  verified?: boolean;
  isOnline?: boolean;
  lastActiveAtMs?: number;
  isDemoSeed?: boolean;
  restricted?: boolean;
  boosted?: boolean;
  followers: string[];
  following: string[];
}

export interface VideoRulesConfig {
  maxVideoSizeMB: number;
  maxReelDurationSec: number;
  allowVideoReels: boolean;
}

export interface StoryVideoRulesConfig {
  maxStoryVideoSizeMB: number;
  maxStoryVideoDurationSec: number;
  allowVideoStories: boolean;
}

export interface InviteRecord {
  id: string;
  code: string;
  email: string;
  invitedName?: string;
  grantVerified: boolean;
  status: 'pending' | 'accepted' | 'revoked';
  createdAt: number;
  expiresAt: number;
  acceptedByUserId?: string;
}

export interface SiteFeaturesConfig {
  showSuggestions: boolean;
  enableTextPosts: boolean;
  enableStoryMusic: boolean;
  enableStoryTemplates: boolean;
  enableCalls: boolean;
  showVersionBadge: boolean;
}

export type ViolentContentMode = 'allow' | 'cover' | 'block';

export interface ContentModerationConfig {
  blockChildExploitation: boolean;
  blockPornography: boolean;
  violentContentMode: ViolentContentMode;
  blockProfanityComments: boolean;
  blockPornComments: boolean;
  customBlockedTerms?: string[];
}

export interface SiteMeta {
  version: string;
  channel?: 'stable' | 'beta';
  releaseNotes?: string[];
  updatedAt?: number;
  announcementBanner: string;
  maintenanceMode: boolean;
  realUsersOnly: boolean;
  videoRules: VideoRulesConfig;
  storyVideoRules?: StoryVideoRulesConfig;
  features?: SiteFeaturesConfig;
  contentModeration?: ContentModerationConfig;
  fcmVapidKey?: string;
  cloudflare?: {
    enabled: boolean;
    siteDomain: string;
    cdnMediaDomain: string;
    pagesProjectName: string;
  };
}

export interface CommentReply {
  id: string;
  userId: string;
  replyToUserId?: string;
  replyToUsername?: string;
  text: string;
  createdAt: number;
  editedAt?: number;
  likes: string[];
}

export interface PostComment {
  id: string;
  userId: string;
  text: string;
  createdAt: number;
  editedAt?: number;
  likes: string[];
  replies: CommentReply[];
}

export interface MediaAsset {
  id: string;
  url: string;
  alt: string;
  filterCss?: string;
  mediaType?: 'image' | 'video';
  durationSec?: number;
}

export type TextPostStyle =
  | 'clean'
  | 'warm'
  | 'slate'
  | 'rose'
  | 'emerald'
  | 'sky'
  | 'cobalt'
  | 'sunset'
  | 'violet'
  | 'emerald_vivid'
  | 'fuchsia'
  | 'amber_vivid'
  | 'crimson'
  | 'teal_vivid';

export interface Post {
  id: string;
  authorId: string;
  authorUid?: string;
  media: MediaAsset[];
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
  sensitiveReason?: string;
  likes: string[];
  savedBy: string[];
  comments: PostComment[];
  views?: string[];
  createdAt: number;
}

export interface StoryItem {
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
  sensitiveContent?: boolean;
  sensitiveReason?: string;
  createdAt: number;
  viewedBy: string[];
  reactions: { userId: string; emoji: string }[];
}

export type CallType = 'audio' | 'video';

export type CallStatus = 'ringing' | 'connecting' | 'connected' | 'ended';

export type CallQualityMode = 'low-latency' | 'hd' | 'saver';

export interface CallNetworkStats {
  rttMs?: number;
  packetLossPct?: number;
  quality: 'excellent' | 'good' | 'fair' | 'poor';
  adaptingVideo: boolean;
}

export interface CallSignalPayload {
  callId: string;
  type:
    | 'call:invite'
    | 'call:answer'
    | 'call:ice'
    | 'call:reject'
    | 'call:end'
    | 'call:busy'
    | 'call:media-state';
  fromUserId: string;
  fromUid?: string;
  fromUsername?: string;
  fromDisplayName?: string;
  fromAvatarUrl?: string;
  toUserId: string;
  toUid?: string;
  callType?: CallType;
  threadId?: string;
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
  reason?: string;
  micMuted?: boolean;
  camOff?: boolean;
  createdAt: number;
}

export interface ActiveCallSession {
  callId: string;
  threadId?: string;
  peerId: string;
  peerUid?: string;
  direction: 'outgoing' | 'incoming';
  callType: CallType;
  status: CallStatus;
  startedAt?: number;
  remoteMicMuted?: boolean;
  remoteCamOff?: boolean;
  minimized?: boolean;
}

export interface DirectMessage {
  id: string;
  senderId: string;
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
  isCallLog?: boolean;
  callType?: CallType;
  callStatus?: 'completed' | 'missed' | 'rejected';
  callDurationSec?: number;
  deliveryStatus?: 'sending' | 'sent' | 'error';
  deletedFor?: string[];
  deletedForAll?: boolean;
  deletedAt?: number;
  deletedBy?: string;
  createdAt: number;
}

export interface DirectThread {
  id: string;
  participantIds: string[];
  messages: DirectMessage[];
  unreadBy: string[];
  lastReadBy?: Record<string, number>;
  updatedAt: number;
}

export interface NotificationItem {
  id: string;
  recipientId: string;
  actorId: string;
  type: 'like' | 'comment' | 'follow' | 'mention';
  postId?: string;
  text?: string;
  createdAt: number;
  read: boolean;
}

export interface WebPushPreferences {
  follows: boolean;
  likes: boolean;
  comments: boolean;
  mentions: boolean;
  messages: boolean;
}

export type FilterPresetId =
  | 'normal'
  | 'clarendon'
  | 'gingham'
  | 'moon'
  | 'lark'
  | 'reyes'
  | 'juno'
  | 'aden';

export interface StudioAdjustments {
  preset: FilterPresetId;
  brightness: number; // 50..150, default 100
  contrast: number; // 50..150, default 100
  saturate: number; // 0..200, default 100
  warmth: number; // -30..30 sepia/hue, default 0
}
