import type { UserProfile } from '../types';

export interface BirthDateParts {
  year: number;
  month: number;
  day: number;
  iso: string;
}

export interface UpcomingBirthdayEntry {
  user: UserProfile;
  birthDate: string;
  daysUntil: number;
  dayMonthLabel: string;
  countdownLabel: string;
  targetYear: number;
}

const PT_BR_MONTHS = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];

const BIRTHDAY_SEEN_STORAGE_KEY = 'lumina_birthday_seen_v1';
export const BIRTHDAY_SEEN_EVENT = 'lumina:birthday-seen-change';

export function getTodayIsoDateLocal(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseBirthDateParts(
  raw: unknown,
  now: Date = new Date()
): BirthDateParts | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const currentYear = now.getFullYear();

  if (year < 1900 || year > currentYear) return null;
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > 31) return null;

  const candidate = new Date(year, month - 1, day);
  if (
    candidate.getFullYear() !== year ||
    candidate.getMonth() !== month - 1 ||
    candidate.getDate() !== day
  ) {
    return null;
  }

  const endOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    23,
    59,
    59,
    999
  );
  if (candidate.getTime() > endOfToday.getTime()) {
    return null;
  }

  return {
    year,
    month,
    day,
    iso: trimmed,
  };
}

export function sanitizeBirthDate(raw: unknown): string | undefined {
  const parsed = parseBirthDateParts(raw);
  return parsed ? parsed.iso : undefined;
}

function resolveBirthdayDateForYear(year: number, month: number, day: number): Date {
  const daysInMonth = new Date(year, month, 0).getDate();
  const safeDay = Math.min(day, daysInMonth);
  return new Date(year, month - 1, safeDay);
}

export function getNextBirthdayTarget(
  birthDate?: string,
  now: Date = new Date()
): { daysUntil: number; targetYear: number } | null {
  const parts = parseBirthDateParts(birthDate, now);
  if (!parts) return null;

  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let targetYear = now.getFullYear();
  let nextDate = resolveBirthdayDateForYear(targetYear, parts.month, parts.day);

  if (nextDate.getTime() < todayMidnight.getTime()) {
    targetYear += 1;
    nextDate = resolveBirthdayDateForYear(targetYear, parts.month, parts.day);
  }

  const diffDays = Math.round(
    (nextDate.getTime() - todayMidnight.getTime()) / 86_400_000
  );
  return {
    daysUntil: Math.max(0, diffDays),
    targetYear,
  };
}

export function getDaysUntilBirthday(
  birthDate?: string,
  now: Date = new Date()
): number | null {
  const target = getNextBirthdayTarget(birthDate, now);
  return target ? target.daysUntil : null;
}

export function formatBirthDateDayMonth(birthDate?: string): string {
  const parts = parseBirthDateParts(birthDate);
  if (!parts) return '';
  const monthName = PT_BR_MONTHS[parts.month - 1] || '';
  const dayStr = String(parts.day).padStart(2, '0');
  return `${dayStr} de ${monthName}`;
}

export function formatBirthdayCountdownLabel(daysUntil: number): string {
  if (daysUntil <= 0) return 'Faz aniversário hoje! 🎂';
  if (daysUntil === 1) return 'Faz aniversário amanhã 🎂';
  return `Aniversário em ${daysUntil} dias`;
}

export function getUpcomingFollowedBirthdays(
  users: UserProfile[],
  currentUser: UserProfile,
  windowDays = 7,
  now: Date = new Date()
): UpcomingBirthdayEntry[] {
  if (!currentUser || !Array.isArray(currentUser.following) || currentUser.following.length === 0) {
    return [];
  }

  const followedSet = new Set(
    currentUser.following
      .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      .map((id) => id.trim())
  );
  if (followedSet.size === 0) return [];

  const entries: UpcomingBirthdayEntry[] = [];
  const seenUserIds = new Set<string>();

  for (const user of users) {
    if (!user || user.restricted) continue;
    if (user.id === currentUser.id) continue;
    if (currentUser.uid && user.uid && user.uid === currentUser.uid) continue;
    if (seenUserIds.has(user.id)) continue;

    const isFollowed =
      followedSet.has(user.id) || (user.uid ? followedSet.has(user.uid) : false);
    if (!isFollowed) continue;

    const cleanBirthDate = sanitizeBirthDate(user.birthDate);
    if (!cleanBirthDate) continue;

    const target = getNextBirthdayTarget(cleanBirthDate, now);
    if (!target) continue;
    if (target.daysUntil < 0 || target.daysUntil > windowDays) continue;

    seenUserIds.add(user.id);
    entries.push({
      user,
      birthDate: cleanBirthDate,
      daysUntil: target.daysUntil,
      targetYear: target.targetYear,
      dayMonthLabel: formatBirthDateDayMonth(cleanBirthDate),
      countdownLabel: formatBirthdayCountdownLabel(target.daysUntil),
    });
  }

  entries.sort((a, b) => {
    if (a.daysUntil !== b.daysUntil) return a.daysUntil - b.daysUntil;
    return (a.user.displayName || a.user.username).localeCompare(
      b.user.displayName || b.user.username,
      'pt-BR'
    );
  });

  return entries;
}

export function getBirthdayReminderKey(userId: string, targetYear: number): string {
  return `${userId}:${targetYear}`;
}

export function loadSeenBirthdayKeys(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(BIRTHDAY_SEEN_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((item): item is string => typeof item === 'string'));
  } catch {
    return new Set();
  }
}

function saveSeenBirthdayKeys(keys: Set<string>): void {
  if (typeof window === 'undefined') return;
  try {
    const capped = Array.from(keys).slice(-300);
    window.localStorage.setItem(BIRTHDAY_SEEN_STORAGE_KEY, JSON.stringify(capped));
    window.dispatchEvent(new CustomEvent(BIRTHDAY_SEEN_EVENT));
  } catch {
    // Ignore localStorage quota / privacy errors
  }
}

export function markBirthdayReminderSeen(userId: string, targetYear: number): Set<string> {
  const keys = loadSeenBirthdayKeys();
  keys.add(getBirthdayReminderKey(userId, targetYear));
  saveSeenBirthdayKeys(keys);
  return keys;
}

export function markAllBirthdayRemindersSeen(
  entries: Array<{ userId: string; targetYear: number }>
): Set<string> {
  const keys = loadSeenBirthdayKeys();
  for (const entry of entries) {
    keys.add(getBirthdayReminderKey(entry.userId, entry.targetYear));
  }
  saveSeenBirthdayKeys(keys);
  return keys;
}
