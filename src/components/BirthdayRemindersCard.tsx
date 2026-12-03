import { BadgeCheck, Cake, Check, MessageCircle, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { isUserEffectivelyOnline, useSocial } from '../context/SocialContext';
import {
  BIRTHDAY_SEEN_EVENT,
  formatBirthDateDayMonth,
  getBirthdayReminderKey,
  getDaysUntilBirthday,
  getUpcomingFollowedBirthdays,
  loadSeenBirthdayKeys,
  markAllBirthdayRemindersSeen,
  markBirthdayReminderSeen,
  sanitizeBirthDate,
  type UpcomingBirthdayEntry,
} from '../utils/birthday';
import { AvatarRing } from './AvatarRing';

export function useUpcomingBirthdayReminders(windowDays = 7) {
  const { users, currentUser, isAuthenticated } = useSocial();
  const [seenKeys, setSeenKeys] = useState<Set<string>>(() => loadSeenBirthdayKeys());

  useEffect(() => {
    const syncSeen = () => setSeenKeys(loadSeenBirthdayKeys());
    window.addEventListener(BIRTHDAY_SEEN_EVENT, syncSeen);
    window.addEventListener('storage', syncSeen);
    return () => {
      window.removeEventListener(BIRTHDAY_SEEN_EVENT, syncSeen);
      window.removeEventListener('storage', syncSeen);
    };
  }, []);

  const upcoming = useMemo(() => {
    if (!isAuthenticated || !currentUser || currentUser.isDemoSeed) return [];
    return getUpcomingFollowedBirthdays(users, currentUser, windowDays);
  }, [users, currentUser, isAuthenticated, windowDays]);

  const unseenEntries = useMemo(
    () =>
      upcoming.filter(
        (entry) =>
          !seenKeys.has(getBirthdayReminderKey(entry.user.id, entry.targetYear))
      ),
    [upcoming, seenKeys]
  );

  const isOwnBirthdayToday = useMemo(() => {
    if (!isAuthenticated || !currentUser) return false;
    const clean = sanitizeBirthDate(currentUser.birthDate);
    if (!clean) return false;
    return getDaysUntilBirthday(clean) === 0;
  }, [isAuthenticated, currentUser]);

  const markSeen = (entry: UpcomingBirthdayEntry) => {
    setSeenKeys(markBirthdayReminderSeen(entry.user.id, entry.targetYear));
  };

  const markAllSeen = () => {
    setSeenKeys(
      markAllBirthdayRemindersSeen(
        upcoming.map((e) => ({ userId: e.user.id, targetYear: e.targetYear }))
      )
    );
  };

  return {
    upcoming,
    unseenEntries,
    unseenCount: unseenEntries.length,
    seenKeys,
    isOwnBirthdayToday,
    markSeen,
    markAllSeen,
  };
}

interface BirthdayRemindersCardProps {
  variant: 'feed' | 'sidebar' | 'notifications';
}

export function BirthdayRemindersCard({ variant }: BirthdayRemindersCardProps) {
  const { currentUser, openProfile, openChatWithUser, setActiveNav } = useSocial();
  const {
    upcoming,
    unseenEntries,
    seenKeys,
    isOwnBirthdayToday,
    markSeen,
    markAllSeen,
  } = useUpcomingBirthdayReminders(7);

  if (variant === 'feed') {
    if (!isOwnBirthdayToday && unseenEntries.length === 0) return null;
    const firstName = (currentUser.displayName || currentUser.username).split(' ')[0];

    return (
      <div className="space-y-3 px-3 sm:px-0">
        {isOwnBirthdayToday && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-gradient-to-r from-amber-50 to-rose-50 px-4 py-3 dark:border-amber-900/50 dark:from-amber-950/35 dark:to-rose-950/30">
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-300">
                <Cake className="h-5 w-5" />
              </span>
              <div>
                <p className="text-sm font-bold text-zinc-950 dark:text-white">
                  Feliz aniversário, {firstName}! 🎂
                </p>
                <p className="text-xs text-zinc-600 dark:text-zinc-300">
                  A Lumina deseja um dia incrível — seus seguidores estão sendo lembrados hoje!
                </p>
              </div>
            </div>
          </div>
        )}

        {unseenEntries.length > 0 && (
          <section className="rounded-xl border border-amber-200/80 bg-white p-3.5 dark:border-amber-900/40 dark:bg-zinc-950">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Cake className="h-4 w-4 text-amber-500" />
                <h2 className="text-xs font-bold tracking-wide text-zinc-900 uppercase dark:text-zinc-100">
                  Aniversários próximos 🎂
                </h2>
              </div>
              {upcoming.length > 2 && (
                <button
                  type="button"
                  onClick={() => setActiveNav('notifications')}
                  className="text-xs font-semibold text-sky-600 hover:underline dark:text-sky-400"
                >
                  Ver todos ({upcoming.length})
                </button>
              )}
            </div>

            <div className="space-y-2.5">
              {unseenEntries.slice(0, 3).map((entry) => {
                const isToday = entry.daysUntil === 0;
                return (
                  <div
                    key={entry.user.id}
                    className={`flex items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 ${
                      isToday
                        ? 'bg-amber-50/90 dark:bg-amber-950/30'
                        : 'bg-zinc-50 dark:bg-zinc-900/60'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => openProfile(entry.user.id)}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                    >
                      <AvatarRing
                        src={entry.user.avatarUrl}
                        alt={entry.user.username}
                        size="sm"
                        showOnlineIndicator={isUserEffectivelyOnline(entry.user, currentUser.id)}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1">
                          <span className="truncate text-sm font-semibold text-zinc-950 hover:underline dark:text-zinc-100">
                            {entry.user.displayName || entry.user.username}
                          </span>
                          {entry.user.verified && (
                            <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-sky-500" />
                          )}
                        </div>
                        <p
                          className={`truncate text-xs ${
                            isToday
                              ? 'font-semibold text-amber-700 dark:text-amber-300'
                              : 'text-zinc-500 dark:text-zinc-400'
                          }`}
                        >
                          {entry.countdownLabel} · {entry.dayMonthLabel}
                        </p>
                      </div>
                    </button>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          markSeen(entry);
                          openChatWithUser(entry.user.id);
                        }}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-amber-500 px-2.5 text-xs font-semibold text-white transition-colors hover:bg-amber-600"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        <span>Parabéns</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => markSeen(entry)}
                        aria-label={`Dispensar lembrete de ${entry.user.username}`}
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-200/70 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>
    );
  }

  if (variant === 'sidebar') {
    if (upcoming.length === 0) return null;

    return (
      <section className="rounded-2xl border border-zinc-200/90 bg-white p-3.5 dark:border-zinc-800 dark:bg-zinc-950">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            <Cake className="h-4 w-4 text-amber-500" />
            <span>Aniversários próximos</span>
          </h2>
          {upcoming.length > 3 && (
            <button
              type="button"
              onClick={() => setActiveNav('notifications')}
              className="text-[11px] font-semibold text-sky-600 hover:underline dark:text-sky-400"
            >
              Ver todos
            </button>
          )}
        </div>

        <div className="space-y-3">
          {upcoming.slice(0, 4).map((entry) => {
            const isToday = entry.daysUntil === 0;
            return (
              <div key={entry.user.id} className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => openProfile(entry.user.id)}
                  className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                >
                  <AvatarRing
                    src={entry.user.avatarUrl}
                    alt={entry.user.username}
                    size="sm"
                    showOnlineIndicator={isUserEffectivelyOnline(entry.user, currentUser.id)}
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1">
                      <span className="truncate text-sm font-semibold text-zinc-950 hover:underline dark:text-zinc-100">
                        {entry.user.username}
                      </span>
                      {entry.user.verified && (
                        <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-sky-500" />
                      )}
                    </div>
                    <p
                      className={`truncate text-[11px] ${
                        isToday
                          ? 'font-semibold text-amber-600 dark:text-amber-300'
                          : 'text-zinc-500 dark:text-zinc-400'
                      }`}
                    >
                      {entry.countdownLabel} · {entry.dayMonthLabel}
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    markSeen(entry);
                    openChatWithUser(entry.user.id);
                  }}
                  className="shrink-0 rounded-lg bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-800 transition-colors hover:bg-amber-500/25 dark:text-amber-200"
                >
                  Parabéns
                </button>
              </div>
            );
          })}
        </div>
      </section>
    );
  }

  // variant === 'notifications'
  if (!isOwnBirthdayToday && upcoming.length === 0) return null;

  return (
    <section className="mb-6 space-y-3 rounded-2xl border border-amber-200/80 bg-amber-50/40 p-4 dark:border-amber-900/40 dark:bg-amber-950/15">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-300">
            <Cake className="h-4.5 w-4.5" />
          </span>
          <div>
            <h2 className="text-sm font-bold text-zinc-950 dark:text-zinc-100">
              Lembretes de Aniversário 🎂
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Pessoas que você segue com aniversário hoje ou nos próximos 7 dias
            </p>
          </div>
        </div>

        {unseenEntries.length > 0 && (
          <button
            type="button"
            onClick={markAllSeen}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-amber-300/70 bg-white px-2.5 text-xs font-semibold text-amber-800 hover:bg-amber-50 dark:border-amber-800/60 dark:bg-zinc-950 dark:text-amber-200 dark:hover:bg-amber-950/40"
          >
            <Check className="h-3.5 w-3.5" />
            <span>Marcar vistos</span>
          </button>
        )}
      </div>

      {isOwnBirthdayToday && (
        <div className="rounded-xl border border-amber-200 bg-white px-3.5 py-2.5 text-xs text-zinc-700 dark:border-amber-900/50 dark:bg-zinc-950 dark:text-zinc-200">
          🎉 Hoje é o seu aniversário (
          {formatBirthDateDayMonth(sanitizeBirthDate(currentUser.birthDate))})! Feliz aniversário da equipe Lumina.
        </div>
      )}

      {upcoming.length > 0 && (
        <div className="space-y-2">
          {upcoming.map((entry) => {
            const isSeen = seenKeys.has(
              getBirthdayReminderKey(entry.user.id, entry.targetYear)
            );
            const isToday = entry.daysUntil === 0;
            return (
              <div
                key={entry.user.id}
                className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3 py-2.5 ${
                  !isSeen
                    ? 'border-amber-300/80 bg-white dark:border-amber-800/60 dark:bg-zinc-950'
                    : 'border-zinc-200/80 bg-white/70 dark:border-zinc-800 dark:bg-zinc-950/60'
                }`}
              >
                <button
                  type="button"
                  onClick={() => openProfile(entry.user.id)}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left"
                >
                  <AvatarRing
                    src={entry.user.avatarUrl}
                    alt={entry.user.username}
                    size="sm"
                    showOnlineIndicator={isUserEffectivelyOnline(entry.user, currentUser.id)}
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-semibold text-zinc-950 hover:underline dark:text-zinc-100">
                        {entry.user.displayName || entry.user.username}
                      </span>
                      {entry.user.verified && (
                        <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-sky-500" />
                      )}
                      {!isSeen && (
                        <span className="h-2 w-2 shrink-0 rounded-full bg-amber-500" />
                      )}
                    </div>
                    <p
                      className={`truncate text-xs ${
                        isToday
                          ? 'font-semibold text-amber-700 dark:text-amber-300'
                          : 'text-zinc-500 dark:text-zinc-400'
                      }`}
                    >
                      @{entry.user.username} · {entry.countdownLabel} ({entry.dayMonthLabel})
                    </p>
                  </div>
                </button>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      markSeen(entry);
                      openChatWithUser(entry.user.id);
                    }}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-amber-500 px-3 text-xs font-semibold text-white transition-colors hover:bg-amber-600"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    <span>Dar os parabéns 🎂</span>
                  </button>
                  {!isSeen && (
                    <button
                      type="button"
                      onClick={() => markSeen(entry)}
                      title="Marcar lembrete como visto"
                      aria-label="Marcar lembrete como visto"
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 text-zinc-500 hover:bg-zinc-100 dark:border-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-900"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
