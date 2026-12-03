import type {
  CallNetworkStats,
  CallQualityMode,
  CallSignalPayload,
  CallType,
  DirectMessage,
  NotificationItem,
} from '../types';

export type RealtimeServerEvent =
  | { type: 'call_signal'; signal: CallSignalPayload & { resolvedToIds?: string[] } }
  | {
      type: 'chat_message';
      threadId: string;
      senderId: string;
      recipientId: string;
      message?: DirectMessage;
      threadUpdatedAt?: number;
    }
  | {
      type: 'chat_typing';
      fromUserId: string;
      fromUid?: string;
      toUserId: string;
      toUid?: string;
      threadId?: string;
      isTyping: boolean;
    }
  | { type: 'chat_read'; threadId: string; readerIds: string[] }
  | {
      type: 'chat_message_updated';
      threadId: string;
      messageId: string;
      scope: 'me' | 'everyone';
      deletedFor?: string[];
      deletedForAll?: boolean;
      deletedAt?: number;
      deletedBy?: string;
    }
  | {
      type: 'notification_new';
      notifications: NotificationItem[];
    }
  | { type: 'social_update'; scope: 'posts' | 'stories' | 'users' | 'all'; updatedAt?: number }
  | { type: 'site_meta_update'; updatedAt?: number; version?: string; clearCaches?: boolean }
  | { type: 'pong'; ts?: number }
  | {
      type: 'presence_update';
      userId: string;
      uid?: string;
      isOnline: boolean;
      lastActiveAtMs: number;
    };

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

let cachedIceServers: RTCIceServer[] | null = null;
let icePreloadPromise: Promise<void> | null = null;

export function preloadCallIceServers(): Promise<void> {
  if (icePreloadPromise) return icePreloadPromise;
  if (typeof window === 'undefined') return Promise.resolve();
  icePreloadPromise = fetch('/api/social/calls/ice-config', { cache: 'no-store' })
    .then(async (res) => {
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (!res.ok || !ct.includes('application/json')) return;
      const data = (await res.json().catch(() => null)) as { iceServers?: RTCIceServer[] } | null;
      if (Array.isArray(data?.iceServers) && data.iceServers.length > 0) {
        cachedIceServers = data.iceServers;
      }
    })
    .catch(() => {
      // Keep default low-latency STUN servers
    });
  return icePreloadPromise;
}

export function getActiveIceServers(): RTCIceServer[] {
  return cachedIceServers && cachedIceServers.length > 0 ? cachedIceServers : DEFAULT_ICE_SERVERS;
}

export interface CallVideoProfile {
  widthIdeal: number;
  widthMax: number;
  heightIdeal: number;
  heightMax: number;
  frameRateIdeal: number;
  frameRateMax: number;
  maxVideoBitrateBps: number;
  minVideoBitrateBps: number;
  audioJitterTargetMs: number;
  videoJitterTargetMs: number;
}

export const CALL_QUALITY_PROFILES: Record<CallQualityMode, CallVideoProfile> = {
  'low-latency': {
    widthIdeal: 960,
    widthMax: 1280,
    heightIdeal: 540,
    heightMax: 720,
    frameRateIdeal: 30,
    frameRateMax: 30,
    maxVideoBitrateBps: 950_000,
    minVideoBitrateBps: 220_000,
    audioJitterTargetMs: 35,
    videoJitterTargetMs: 55,
  },
  hd: {
    widthIdeal: 1280,
    widthMax: 1280,
    heightIdeal: 720,
    heightMax: 720,
    frameRateIdeal: 30,
    frameRateMax: 30,
    maxVideoBitrateBps: 1_650_000,
    minVideoBitrateBps: 350_000,
    audioJitterTargetMs: 45,
    videoJitterTargetMs: 75,
  },
  saver: {
    widthIdeal: 640,
    widthMax: 640,
    heightIdeal: 360,
    heightMax: 360,
    frameRateIdeal: 24,
    frameRateMax: 24,
    maxVideoBitrateBps: 360_000,
    minVideoBitrateBps: 120_000,
    audioJitterTargetMs: 50,
    videoJitterTargetMs: 70,
  },
};

export function getLowLatencyMediaConstraints(
  callType: CallType,
  facing: 'user' | 'environment',
  qualityMode: CallQualityMode = 'low-latency'
): MediaStreamConstraints {
  const profile = CALL_QUALITY_PROFILES[qualityMode] || CALL_QUALITY_PROFILES['low-latency'];
  const audioConstraints: MediaTrackConstraints = {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
    channelCount: 1,
    sampleRate: { ideal: 48000 },
  };
  if (callType !== 'video') {
    return { audio: audioConstraints };
  }
  return {
    audio: audioConstraints,
    video: {
      facingMode: facing,
      width: { ideal: profile.widthIdeal, max: profile.widthMax },
      height: { ideal: profile.heightIdeal, max: profile.heightMax },
      frameRate: { ideal: profile.frameRateIdeal, max: profile.frameRateMax },
    },
  };
}

export function tagMediaStreamLowLatencyHints(stream: MediaStream): void {
  for (const track of stream.getTracks()) {
    try {
      const hintable = track as MediaStreamTrack & { contentHint?: string };
      if (track.kind === 'video') {
        hintable.contentHint = 'motion';
      } else if (track.kind === 'audio') {
        hintable.contentHint = 'speech';
      }
    } catch {
      // Ignore unsupported contentHint browsers
    }
  }
}

export function configureReceiverLowLatency(
  receiver: RTCRtpReceiver,
  kind: 'audio' | 'video',
  qualityMode: CallQualityMode = 'low-latency'
): void {
  const profile = CALL_QUALITY_PROFILES[qualityMode] || CALL_QUALITY_PROFILES['low-latency'];
  const targetMs = kind === 'audio' ? profile.audioJitterTargetMs : profile.videoJitterTargetMs;
  const r = receiver as RTCRtpReceiver & {
    jitterBufferTarget?: number | null;
    playoutDelayHint?: number;
  };
  try {
    if ('jitterBufferTarget' in r) {
      r.jitterBufferTarget = targetMs;
    }
  } catch {
    // Ignore unsupported jitterBufferTarget
  }
  try {
    if ('playoutDelayHint' in r) {
      r.playoutDelayHint = Number((targetMs / 1000).toFixed(3));
    }
  } catch {
    // Ignore unsupported playoutDelayHint
  }
}

export function preferLowLatencyVideoCodecs(pc: RTCPeerConnection): void {
  try {
    if (typeof RTCRtpSender === 'undefined' || typeof RTCRtpSender.getCapabilities !== 'function') {
      return;
    }
    const videoCaps = RTCRtpSender.getCapabilities('video');
    if (!videoCaps?.codecs?.length) return;

    const scoreCodec = (mimeType: string, sdpFmtpLine?: string): number => {
      const mime = mimeType.toLowerCase();
      if (mime === 'video/vp8') return 0;
      if (mime === 'video/h264') {
        // Prefer Constrained Baseline (42e01f / 42001f) for lowest mobile/desktop encode delay
        const fmtp = (sdpFmtpLine || '').toLowerCase();
        if (fmtp.includes('42e01f') || fmtp.includes('42001f')) return 1;
        return 2;
      }
      if (mime === 'video/vp9') return 3;
      if (mime === 'video/av1') return 4;
      return 5;
    };

    const sortedCodecs = [...videoCaps.codecs].sort(
      (a, b) => scoreCodec(a.mimeType, a.sdpFmtpLine) - scoreCodec(b.mimeType, b.sdpFmtpLine)
    );

    for (const transceiver of pc.getTransceivers()) {
      const kind = transceiver.sender?.track?.kind || transceiver.receiver?.track?.kind;
      if (kind === 'video' && typeof transceiver.setCodecPreferences === 'function') {
        try {
          transceiver.setCodecPreferences(sortedCodecs);
        } catch {
          // Ignore browser-specific codec preference rejection
        }
      }
    }
  } catch {
    // Ignore capability lookup errors
  }
}

export async function applyLowLatencyCallTuning(
  pc: RTCPeerConnection,
  qualityMode: CallQualityMode = 'low-latency',
  scaleDownOverride?: number,
  maxBitrateOverride?: number
): Promise<void> {
  const profile = CALL_QUALITY_PROFILES[qualityMode] || CALL_QUALITY_PROFILES['low-latency'];
  const effectiveVideoBitrate = maxBitrateOverride ?? profile.maxVideoBitrateBps;
  const effectiveScale = scaleDownOverride ?? 1;

  for (const receiver of pc.getReceivers()) {
    const kind = receiver.track?.kind === 'video' ? 'video' : 'audio';
    configureReceiverLowLatency(receiver, kind, qualityMode);
  }

  for (const sender of pc.getSenders()) {
    const kind = sender.track?.kind;
    if (!kind) continue;
    try {
      const params = sender.getParameters() as RTCRtpSendParameters & {
        degradationPreference?: string;
      };
      if (!params.encodings || params.encodings.length === 0) {
        params.encodings = [{}];
      }
      const enc = params.encodings[0] as RTCRtpEncodingParameters & {
        priority?: 'very-low' | 'low' | 'medium' | 'high';
        networkPriority?: 'very-low' | 'low' | 'medium' | 'high';
      };

      if (kind === 'audio') {
        enc.maxBitrate = 48_000;
        enc.priority = 'high';
        enc.networkPriority = 'high';
      } else if (kind === 'video') {
        // Maintain framerate so calls remain fluid even when bandwidth fluctuates
        params.degradationPreference = 'maintain-framerate';
        enc.maxBitrate = effectiveVideoBitrate;
        enc.maxFramerate = profile.frameRateMax;
        enc.scaleResolutionDownBy = Math.max(1, effectiveScale);
        enc.priority = 'medium';
        enc.networkPriority = 'medium';
      }

      await sender.setParameters(params);
    } catch {
      // Ignore browsers that restrict specific RTCRtpSendParameters fields
    }
  }
}

export function optimizeSdpForLowLatency(
  desc: RTCSessionDescriptionInit,
  qualityMode: CallQualityMode = 'low-latency'
): RTCSessionDescriptionInit {
  if (!desc.sdp) return desc;
  const profile = CALL_QUALITY_PROFILES[qualityMode] || CALL_QUALITY_PROFILES['low-latency'];
  const startKbps = Math.round(Math.min(750, profile.maxVideoBitrateBps * 0.65) / 1000);
  const minKbps = Math.round(profile.minVideoBitrateBps / 1000);
  const maxKbps = Math.round(profile.maxVideoBitrateBps / 1000);

  const lines = desc.sdp.split('\r\n');
  let opusPayload: string | null = null;
  const videoPayloads: string[] = [];

  for (const line of lines) {
    const opusMatch = line.match(/^a=rtpmap:(\d+)\s+opus\/48000/i);
    if (opusMatch) {
      opusPayload = opusMatch[1];
    }
    const vidMatch = line.match(/^a=rtpmap:(\d+)\s+(VP8|VP9|H264)\//i);
    if (vidMatch) {
      videoPayloads.push(vidMatch[1]);
    }
  }

  let updatedOpusFmtp = false;
  const updatedLines = lines.map((line) => {
    if (opusPayload && line.startsWith(`a=fmtp:${opusPayload} `)) {
      updatedOpusFmtp = true;
      let fmtp = line.slice(`a=fmtp:${opusPayload} `.length);
      const setParam = (key: string, val: string) => {
        const re = new RegExp(`(^|;)${key}=[^;]*`, 'i');
        if (re.test(fmtp)) {
          fmtp = fmtp.replace(re, `$1${key}=${val}`);
        } else {
          fmtp = fmtp ? `${fmtp};${key}=${val}` : `${key}=${val}`;
        }
      };
      // 10ms minimum packetization + in-band FEC recovery + DTX silence saving
      setParam('minptime', '10');
      setParam('useinbandfec', '1');
      setParam('usedtx', '1');
      setParam('maxaveragebitrate', '48000');
      return `a=fmtp:${opusPayload} ${fmtp}`;
    }

    for (const pt of videoPayloads) {
      if (line.startsWith(`a=fmtp:${pt} `)) {
        let fmtp = line.slice(`a=fmtp:${pt} `.length);
        if (!/x-google-start-bitrate=/i.test(fmtp)) {
          fmtp += `;x-google-start-bitrate=${startKbps}`;
        }
        if (!/x-google-min-bitrate=/i.test(fmtp)) {
          fmtp += `;x-google-min-bitrate=${minKbps}`;
        }
        if (!/x-google-max-bitrate=/i.test(fmtp)) {
          fmtp += `;x-google-max-bitrate=${maxKbps}`;
        }
        return `a=fmtp:${pt} ${fmtp}`;
      }
    }
    return line;
  });

  if (opusPayload && !updatedOpusFmtp) {
    const rtpmapIdx = updatedLines.findIndex((l) => l.startsWith(`a=rtpmap:${opusPayload} `));
    if (rtpmapIdx !== -1) {
      updatedLines.splice(
        rtpmapIdx + 1,
        0,
        `a=fmtp:${opusPayload} minptime=10;useinbandfec=1;usedtx=1;maxaveragebitrate=48000`
      );
    }
  }

  return {
    type: desc.type,
    sdp: updatedLines.join('\r\n'),
  };
}

export function startCallAdaptiveController(params: {
  pc: RTCPeerConnection;
  getQualityMode: () => CallQualityMode;
  onStats: (stats: CallNetworkStats) => void;
}): () => void {
  let stopped = false;
  let prevPacketsLost = 0;
  let prevPacketsReceived = 0;
  let currentScale = 1;
  let goodStreak = 0;

  const poll = async () => {
    if (stopped || params.pc.connectionState === 'closed') return;
    try {
      const report = await params.pc.getStats();
      let rttMs: number | undefined;
      let totalLost = 0;
      let totalReceived = 0;

      report.forEach((stat) => {
        if (stat.type === 'candidate-pair') {
          const pair = stat as RTCIceCandidatePairStats & { nominated?: boolean };
          if (
            (pair.state === 'succeeded' || pair.nominated) &&
            typeof pair.currentRoundTripTime === 'number'
          ) {
            rttMs = Math.round(pair.currentRoundTripTime * 1000);
          }
        } else if (stat.type === 'inbound-rtp') {
          const inbound = stat as RTCInboundRtpStreamStats;
          if (typeof inbound.packetsLost === 'number') totalLost += Math.max(0, inbound.packetsLost);
          if (typeof inbound.packetsReceived === 'number') {
            totalReceived += Math.max(0, inbound.packetsReceived);
          }
        }
      });

      const deltaLost = Math.max(0, totalLost - prevPacketsLost);
      const deltaRecv = Math.max(0, totalReceived - prevPacketsReceived);
      prevPacketsLost = totalLost;
      prevPacketsReceived = totalReceived;

      const totalDelta = deltaLost + deltaRecv;
      const packetLossPct =
        totalDelta >= 10 ? Number(((deltaLost / totalDelta) * 100).toFixed(1)) : 0;

      const mode = params.getQualityMode();
      const profile = CALL_QUALITY_PROFILES[mode] || CALL_QUALITY_PROFILES['low-latency'];

      let quality: CallNetworkStats['quality'] = 'excellent';
      if ((rttMs !== undefined && rttMs > 280) || packetLossPct >= 5) {
        quality = 'poor';
      } else if ((rttMs !== undefined && rttMs > 170) || packetLossPct >= 2.5) {
        quality = 'fair';
      } else if ((rttMs !== undefined && rttMs > 95) || packetLossPct >= 0.8) {
        quality = 'good';
      }

      // Dynamic video adaptation while always protecting high-priority Opus audio
      let nextScale = currentScale;
      let targetBitrate = profile.maxVideoBitrateBps;

      if (quality === 'poor') {
        goodStreak = 0;
        nextScale = mode === 'saver' ? 1.5 : 2;
        targetBitrate = Math.max(profile.minVideoBitrateBps, Math.round(profile.maxVideoBitrateBps * 0.35));
      } else if (quality === 'fair') {
        goodStreak = 0;
        nextScale = 1.5;
        targetBitrate = Math.max(profile.minVideoBitrateBps, Math.round(profile.maxVideoBitrateBps * 0.6));
      } else {
        goodStreak += 1;
        if (goodStreak >= 2 && currentScale > 1) {
          nextScale = 1;
        }
      }

      if (nextScale !== currentScale || quality === 'poor' || quality === 'fair') {
        currentScale = nextScale;
        await applyLowLatencyCallTuning(params.pc, mode, currentScale, targetBitrate);
      }

      if (!stopped) {
        params.onStats({
          rttMs,
          packetLossPct,
          quality,
          adaptingVideo: currentScale > 1,
        });
      }
    } catch {
      // Ignore transient getStats error during call teardown
    }
  };

  const intervalId = window.setInterval(() => {
    void poll();
  }, 1800);
  void poll();

  return () => {
    stopped = true;
    window.clearInterval(intervalId);
  };
}

export function createCallPeerConnection(handlers: {
  qualityMode?: CallQualityMode;
  onIceCandidate: (candidate: RTCIceCandidateInit) => void;
  onRemoteTrack: (stream: MediaStream) => void;
  onConnectionStateChange: (state: RTCPeerConnectionState) => void;
  onIceDisconnectedTimeout?: () => void;
}): RTCPeerConnection {
  const qualityMode = handlers.qualityMode || 'low-latency';
  const pc = new RTCPeerConnection({
    iceServers: getActiveIceServers(),
    iceCandidatePoolSize: 6,
    bundlePolicy: 'max-bundle',
    rtcpMuxPolicy: 'require',
  });

  // Maintain a single aggregated remote MediaStream so audio + video tracks
  // arriving in separate `ontrack` events never overwrite each other, and always
  // emit a new MediaStream reference so React state updates trigger <audio>/<video> sync.
  const aggregatedRemoteStream = new MediaStream();
  let disconnectRecoveryTimer: number | null = null;

  const clearDisconnectTimer = () => {
    if (disconnectRecoveryTimer !== null) {
      window.clearTimeout(disconnectRecoveryTimer);
      disconnectRecoveryTimer = null;
    }
  };

  const emitRemoteStream = () => {
    const liveTracks = aggregatedRemoteStream
      .getTracks()
      .filter((t) => t.readyState !== 'ended');
    handlers.onRemoteTrack(new MediaStream(liveTracks));
  };

  pc.onicecandidate = (event) => {
    if (event.candidate) {
      handlers.onIceCandidate(event.candidate.toJSON());
    }
  };

  pc.ontrack = (event) => {
    const incomingTracks =
      event.streams && event.streams.length > 0
        ? event.streams.flatMap((s) => s.getTracks())
        : [event.track];

    if (event.receiver) {
      const kind = event.track.kind === 'video' ? 'video' : 'audio';
      configureReceiverLowLatency(event.receiver, kind, qualityMode);
    }

    for (const track of incomingTracks) {
      const existing = aggregatedRemoteStream
        .getTracks()
        .find((t) => t.id === track.id);
      if (!existing) {
        aggregatedRemoteStream.addTrack(track);
        track.onunmute = () => emitRemoteStream();
        track.onmute = () => emitRemoteStream();
        track.onended = () => {
          try {
            aggregatedRemoteStream.removeTrack(track);
          } catch {
            // Ignore removeTrack error
          }
          emitRemoteStream();
        };
      }
    }

    emitRemoteStream();
  };

  pc.oniceconnectionstatechange = () => {
    const iceState = pc.iceConnectionState;
    if (iceState === 'connected' || iceState === 'completed') {
      clearDisconnectTimer();
      handlers.onConnectionStateChange('connected');
    } else if (iceState === 'disconnected') {
      if (disconnectRecoveryTimer === null && handlers.onIceDisconnectedTimeout) {
        disconnectRecoveryTimer = window.setTimeout(() => {
          disconnectRecoveryTimer = null;
          if (pc.iceConnectionState === 'disconnected' || pc.iceConnectionState === 'failed') {
            handlers.onIceDisconnectedTimeout?.();
          }
        }, 3500);
      }
    } else if (iceState === 'failed') {
      clearDisconnectTimer();
      if (handlers.onIceDisconnectedTimeout) {
        handlers.onIceDisconnectedTimeout();
      } else {
        handlers.onConnectionStateChange('failed');
      }
    } else if (iceState === 'closed') {
      clearDisconnectTimer();
    }
  };

  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'connected' || pc.connectionState === 'closed') {
      clearDisconnectTimer();
    }
    handlers.onConnectionStateChange(pc.connectionState);
  };

  return pc;
}

// Gentle Web Audio API ringtone/ringback synthesizer (zero external audio asset dependencies)
let ringtoneTimer: number | null = null;
let ringAudioCtx: AudioContext | null = null;

export function stopCallRingtone(): void {
  if (ringtoneTimer !== null) {
    window.clearInterval(ringtoneTimer);
    ringtoneTimer = null;
  }
  if (ringAudioCtx) {
    try {
      void ringAudioCtx.close();
    } catch {
      // Ignore AudioContext close error
    }
    ringAudioCtx = null;
  }
}

export function startCallRingtone(mode: 'incoming' | 'outgoing'): void {
  stopCallRingtone();
  if (typeof window === 'undefined') return;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;

  try {
    const ctx = new AudioCtx();
    ringAudioCtx = ctx;

    const playBurst = () => {
      if (!ringAudioCtx || ringAudioCtx.state === 'closed') return;
      if (ringAudioCtx.state === 'suspended') {
        void ringAudioCtx.resume().catch(() => {});
      }
      const now = ctx.currentTime;
      const notes = mode === 'incoming' ? [659.25, 880] : [440, 480];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.16);
        gain.gain.setValueAtTime(0.001, now + idx * 0.16);
        gain.gain.exponentialRampToValueAtTime(
          mode === 'incoming' ? 0.08 : 0.035,
          now + idx * 0.16 + 0.03
        );
        gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.16 + 0.35);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.16);
        osc.stop(now + idx * 0.16 + 0.38);
      });
    };

    playBurst();
    ringtoneTimer = window.setInterval(playBurst, mode === 'incoming' ? 2100 : 2800);
  } catch {
    // Browser autoplay policy may prevent ringing before user gesture; safe no-op
  }
}

export interface RealtimeSocketHandle {
  send: (payload: Record<string, unknown>) => boolean;
  isOpen: () => boolean;
  close: () => void;
}

export function connectRealtimeSocket(
  userIds: string[],
  onEvent: (event: RealtimeServerEvent) => void,
  onStatusChange?: (connected: boolean) => void
): RealtimeSocketHandle {
  let ws: WebSocket | null = null;
  let closed = false;
  let reconnectTimer: number | null = null;
  let heartbeatTimer: number | null = null;
  let lastPongAt = Date.now();
  let backoffMs = 1000;

  const cleanIds = Array.from(new Set(userIds.map((s) => s.trim()).filter(Boolean))).slice(0, 4);

  const stopHeartbeat = () => {
    if (heartbeatTimer !== null) {
      window.clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
  };

  const openSocket = () => {
    if (closed || cleanIds.length === 0 || typeof window === 'undefined') return;
    stopHeartbeat();
    try {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const qs = encodeURIComponent(cleanIds.join(','));
      const socket = new WebSocket(`${proto}//${window.location.host}/ws/realtime?userIds=${qs}`);
      ws = socket;

      socket.onopen = () => {
        backoffMs = 1000;
        lastPongAt = Date.now();
        onStatusChange?.(true);
        heartbeatTimer = window.setInterval(() => {
          if (ws !== socket || socket.readyState !== WebSocket.OPEN) return;
          if (Date.now() - lastPongAt > 48_000) {
            try {
              socket.close();
            } catch {
              // Force reconnect on stale half-open proxy connection
            }
            return;
          }
          try {
            socket.send(JSON.stringify({ type: 'ping', ts: Date.now() }));
          } catch {
            try {
              socket.close();
            } catch {
              // Ignore
            }
          }
        }, 20_000);
      };

      socket.onmessage = (evt) => {
        lastPongAt = Date.now();
        try {
          const parsed = JSON.parse(String(evt.data || '')) as RealtimeServerEvent;
          if (parsed && typeof parsed.type === 'string') {
            if (parsed.type === 'pong') return;
            onEvent(parsed);
          }
        } catch {
          // Ignore malformed WS frame
        }
      };

      socket.onclose = () => {
        stopHeartbeat();
        onStatusChange?.(false);
        if (ws === socket) ws = null;
        if (!closed) {
          reconnectTimer = window.setTimeout(() => {
            backoffMs = Math.min(8000, backoffMs * 1.5);
            openSocket();
          }, backoffMs);
        }
      };

      socket.onerror = () => {
        try {
          socket.close();
        } catch {
          // Ignore close error
        }
      };
    } catch {
      onStatusChange?.(false);
    }
  };

  openSocket();

  return {
    send: (payload) => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify(payload));
          return true;
        } catch {
          return false;
        }
      }
      return false;
    },
    isOpen: () => Boolean(ws && ws.readyState === WebSocket.OPEN),
    close: () => {
      closed = true;
      stopHeartbeat();
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (ws) {
        try {
          ws.close();
        } catch {
          // Ignore
        }
        ws = null;
      }
      onStatusChange?.(false);
    },
  };
}
