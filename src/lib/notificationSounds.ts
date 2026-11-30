import { NotificationItem } from '../types';

const SOUND_PREF_KEY = 'lumina_notif_sound_enabled_v1';

let sharedAudioCtx: AudioContext | null = null;
let lastPlayedAtMs = 0;

function getAudioContextClass():
  | (typeof AudioContext)
  | undefined {
  if (typeof window === 'undefined') return undefined;
  const win = window as Window & {
    webkitAudioContext?: typeof AudioContext;
  };
  return window.AudioContext || win.webkitAudioContext;
}

function getOrCreateAudioContext(): AudioContext | null {
  const AudioCtx = getAudioContextClass();
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new AudioCtx();
    } catch {
      return null;
    }
  }
  return sharedAudioCtx;
}

export function isNotificationSoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(SOUND_PREF_KEY);
    if (raw === null) return true;
    return raw !== 'false' && raw !== '0';
  } catch {
    return true;
  }
}

export function setNotificationSoundEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SOUND_PREF_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage quota errors
  }
}

export async function unlockNotificationAudio(): Promise<void> {
  const ctx = getOrCreateAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    try {
      await ctx.resume();
    } catch {
      // Browser may require direct gesture
    }
  }
}

function scheduleTone(
  ctx: AudioContext,
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  peakGain: number,
  type: OscillatorType = 'sine'
) {
  const now = ctx.currentTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationSec + 0.02);
}

/**
 * Plays a distinct synthesized notification chime using Web Audio API:
 * - mention: bright ascending 3-note chime (E5 -> G#5 -> B5)
 * - comment: warm 2-note bubble pop (C5 -> E5)
 * - like: soft percussive pop (A5 -> C#6)
 * - follow: gentle rising two-tone (D5 -> A5)
 */
export async function playNotificationSound(
  type: NotificationItem['type'],
  options?: { force?: boolean }
): Promise<boolean> {
  if (!options?.force && !isNotificationSoundEnabled()) return false;

  const nowMs = Date.now();
  if (!options?.force && nowMs - lastPlayedAtMs < 350) {
    return false;
  }
  lastPlayedAtMs = nowMs;

  const ctx = getOrCreateAudioContext();
  if (!ctx) return false;

  if (ctx.state === 'suspended') {
    try {
      await ctx.resume();
    } catch {
      return false;
    }
  }
  if (ctx.state !== 'running') return false;

  try {
    if (type === 'mention') {
      scheduleTone(ctx, 659.25, 0, 0.14, 0.14, 'triangle');
      scheduleTone(ctx, 830.61, 0.08, 0.14, 0.13, 'triangle');
      scheduleTone(ctx, 987.77, 0.16, 0.24, 0.12, 'sine');
    } else if (type === 'comment') {
      scheduleTone(ctx, 523.25, 0, 0.12, 0.13, 'sine');
      scheduleTone(ctx, 659.25, 0.09, 0.2, 0.14, 'triangle');
    } else if (type === 'like') {
      scheduleTone(ctx, 880.0, 0, 0.09, 0.11, 'sine');
      scheduleTone(ctx, 1108.73, 0.055, 0.12, 0.09, 'sine');
    } else {
      scheduleTone(ctx, 587.33, 0, 0.12, 0.12, 'sine');
      scheduleTone(ctx, 880.0, 0.1, 0.22, 0.11, 'sine');
    }
    return true;
  } catch {
    return false;
  }
}
