import { Bell, BellOff, BellRing, Check, CheckCheck, Send, Trash2, Volume2, VolumeX } from 'lucide-react';
import { useState } from 'react';
import { isUserEffectivelyOnline, useSocial } from '../context/SocialContext';
import { formatRelativeTime } from '../utils/time';
import { AvatarRing } from './AvatarRing';
import { BirthdayRemindersCard } from './BirthdayRemindersCard';
import { MediaImage } from './MediaImage';
import { ProfileHoverCard } from './ProfileHoverCard';

export function NotificationsView() {
  const {
    notifications,
    currentUser,
    posts,
    getUserById,
    toggleFollow,
    setSelectedPostId,
    openProfile,
    markNotificationsRead,
    toggleNotificationRead,
    clearNotifications,
    notificationSoundEnabled,
    toggleNotificationSound,
    testNotificationSound,
    isAuthenticated,
    webPushState,
    enableWebPush,
    disableWebPush,
    updateWebPushPreferences,
    sendTestWebPush,
  } = useSocial();
  const [testingPush, setTestingPush] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const myIds = new Set([currentUser.id, currentUser.uid || ''].filter(Boolean));

  const myNotifs = notifications.filter((n) => myIds.has(n.recipientId));
  const unreadCount = myNotifs.filter((n) => !n.read).length;
  const hasUnread = unreadCount > 0;

  const pushPrefsItems: Array<{
    key: keyof typeof webPushState.preferences;
    label: string;
  }> = [
    { key: 'follows', label: 'Novos seguidores' },
    { key: 'likes', label: 'Curtidas' },
    { key: 'comments', label: 'Comentários e respostas' },
    { key: 'mentions', label: 'Menções' },
    { key: 'messages', label: 'Mensagens diretas' },
  ];

  const handleTestPush = async () => {
    setTestingPush(true);
    try {
      await sendTestWebPush();
    } finally {
      setTestingPush(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-5 sm:py-8">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h1 className="text-xl font-bold text-zinc-950 dark:text-zinc-100">
            Notificações
          </h1>
          {hasUnread && (
            <span className="rounded-full bg-sky-600 px-2.5 py-0.5 text-xs font-semibold text-white tabular-nums">
              {unreadCount} {unreadCount === 1 ? 'não lida' : 'não lidas'}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={toggleNotificationSound}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
              notificationSoundEnabled
                ? 'border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:bg-zinc-900'
                : 'border-zinc-200 bg-zinc-100 text-zinc-500 hover:bg-zinc-200 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400'
            }`}
          >
            {notificationSoundEnabled ? (
              <Volume2 className="h-3.5 w-3.5 text-sky-500" />
            ) : (
              <VolumeX className="h-3.5 w-3.5" />
            )}
            <span>{notificationSoundEnabled ? 'Sons ativos' : 'Sons silenciados'}</span>
          </button>

          {notificationSoundEnabled && (
            <button
              type="button"
              onClick={testNotificationSound}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:bg-zinc-900"
            >
              Testar som
            </button>
          )}

          {myNotifs.length > 0 && (
            <>
              <button
                type="button"
                disabled={!hasUnread}
                onClick={markNotificationsRead}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-zinc-900 px-3 text-xs font-semibold text-white transition-colors hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                <span>Marcar todas como lidas</span>
              </button>

              {confirmClear ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      clearNotifications();
                      setConfirmClear(false);
                    }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-rose-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-rose-700"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Confirmar limpeza</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="inline-flex h-9 items-center rounded-lg border border-zinc-200 px-2.5 text-xs font-medium text-zinc-600 hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
                  >
                    Cancelar
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-100 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300 dark:hover:bg-rose-950/60"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Limpar notificações</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Lembretes de Aniversário */}
      <BirthdayRemindersCard variant="notifications" />

      {/* Web Push (Firebase Cloud Messaging) Card */}
      <section className="mb-6 space-y-3.5 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span
              className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                webPushState.enabled
                  ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                  : 'bg-sky-500/10 text-sky-600 dark:text-sky-400'
              }`}
            >
              {webPushState.enabled ? (
                <BellRing className="h-4.5 w-4.5" />
              ) : webPushState.permission === 'denied' ? (
                <BellOff className="h-4.5 w-4.5" />
              ) : (
                <Bell className="h-4.5 w-4.5" />
              )}
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-zinc-950 dark:text-zinc-100">
                  Notificações Web Push (Firebase)
                </h2>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    !webPushState.supported
                      ? 'bg-zinc-100 text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400'
                      : webPushState.permission === 'denied'
                      ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                      : webPushState.enabled
                      ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                      : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  }`}
                >
                  {!webPushState.supported
                    ? 'Indisponível'
                    : webPushState.permission === 'denied'
                    ? 'Bloqueado'
                    : webPushState.enabled
                    ? 'Ativo'
                    : 'Desativado'}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                Receba alertas de novos seguidores e interações neste navegador mesmo com o site fechado.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {webPushState.enabled ? (
              <>
                <button
                  type="button"
                  disabled={testingPush || webPushState.loading}
                  onClick={() => void handleTestPush()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-zinc-200 px-3 text-xs font-semibold text-zinc-800 transition-colors hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-900"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>{testingPush ? 'Enviando...' : 'Testar push'}</span>
                </button>
                <button
                  type="button"
                  disabled={webPushState.loading}
                  onClick={() => void disableWebPush()}
                  className="h-9 rounded-xl bg-zinc-100 px-3.5 text-xs font-semibold text-zinc-800 transition-colors hover:bg-zinc-200 disabled:opacity-50 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  {webPushState.loading ? 'Atualizando...' : 'Desativar'}
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={
                  webPushState.loading ||
                  !webPushState.supported ||
                  !isAuthenticated ||
                  currentUser.isDemoSeed
                }
                onClick={() => void enableWebPush()}
                className="h-9 rounded-xl bg-sky-600 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {webPushState.loading ? 'Ativando...' : 'Ativar notificações push'}
              </button>
            )}
          </div>
        </div>

        {/* Category Preferences */}
        <div className="grid grid-cols-2 gap-2 border-t border-zinc-100 pt-3 sm:grid-cols-3 dark:border-zinc-900">
          {pushPrefsItems.map((pref) => (
            <label
              key={pref.key}
              className="flex cursor-pointer items-center gap-2 rounded-xl border border-zinc-200 px-2.5 py-2 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900/60"
            >
              <input
                type="checkbox"
                checked={webPushState.preferences[pref.key]}
                onChange={(e) =>
                  void updateWebPushPreferences({ [pref.key]: e.target.checked })
                }
                className="h-3.5 w-3.5 rounded accent-sky-600"
              />
              <span>{pref.label}</span>
            </label>
          ))}
        </div>

        {/* Contextual Hints */}
        {!webPushState.supported && (
          <p className="rounded-xl bg-zinc-100 px-3 py-2 text-xs text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400">
            Este navegador ou contexto de iframe não permite registro de notificações em segundo plano. Abra a Lumina em uma guia normal com HTTPS.
          </p>
        )}
        {webPushState.supported && webPushState.permission === 'denied' && (
          <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">
            As notificações estão bloqueadas nas permissões do navegador. Clique no cadeado da barra de endereço e permita notificações para ativar.
          </p>
        )}
        {webPushState.supported &&
          webPushState.permission !== 'denied' &&
          !webPushState.vapidConfigured && (
            <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
              Aguardando configuração da chave pública Web Push (VAPID) do Firebase Cloud Messaging no Painel ADM (aba Integrações).
            </p>
          )}
        {webPushState.enabled && !webPushState.serverSenderReady && (
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
            Dispositivo registrado. Para disparo com o site totalmente fechado, defina a conta de serviço GCP nas variáveis do servidor.
          </p>
        )}
        {webPushState.error && (
          <div className="space-y-2 rounded-xl bg-rose-50 px-3 py-2.5 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">
            <p className="font-medium leading-relaxed">{webPushState.error}</p>
            {webPushState.diagnosticDetails && (
              <details className="border-t border-rose-200/70 pt-2 dark:border-rose-900/60">
                <summary className="cursor-pointer select-none font-semibold text-rose-800 hover:underline dark:text-rose-200">
                  Ver diagnóstico técnico (OAuth 2 / FCM)
                </summary>
                <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-all rounded-lg bg-white/80 p-2.5 font-mono text-[11px] leading-relaxed text-zinc-800 dark:bg-zinc-950/80 dark:text-zinc-200">
                  {webPushState.diagnosticDetails}
                </pre>
              </details>
            )}
          </div>
        )}
      </section>

      {myNotifs.length === 0 ? (
        <div className="rounded-2xl border border-zinc-200 py-14 text-center dark:border-zinc-800">
          <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            Nenhuma atividade recente
          </p>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            Curtidas, comentários, menções e novos seguidores aparecerão aqui.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-zinc-100 overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:divide-zinc-900 dark:border-zinc-800 dark:bg-zinc-950">
          {myNotifs.map((item) => {
            const actor = getUserById(item.actorId);
            if (!actor) return null;
            const post = item.postId
              ? posts.find((p) => p.id === item.postId)
              : undefined;
            const isFollowing = currentUser.following.includes(actor.id);

            return (
              <div
                key={item.id}
                className={`flex items-center justify-between gap-3 px-4 py-3.5 transition-colors ${
                  !item.read
                    ? 'bg-sky-50/60 dark:bg-sky-950/20'
                    : ''
                }`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    aria-hidden="true"
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      !item.read ? 'bg-sky-500' : 'bg-transparent'
                    }`}
                  />
                  <ProfileHoverCard userId={actor.id}>
                    <AvatarRing
                      src={actor.avatarUrl}
                      alt={actor.username}
                      size="md"
                      showOnlineIndicator={isUserEffectivelyOnline(actor, currentUser.id)}
                      onClick={() => openProfile(actor.id)}
                    />
                  </ProfileHoverCard>
                  <div className="min-w-0 text-sm leading-snug text-zinc-900 dark:text-zinc-100">
                    <ProfileHoverCard userId={actor.id}>
                      <button
                        type="button"
                        onClick={() => openProfile(actor.id)}
                        className="mr-1.5 font-semibold hover:underline"
                      >
                        {actor.username}
                      </button>
                    </ProfileHoverCard>
                    <span className="text-zinc-700 dark:text-zinc-300">
                      {item.type === 'like' && 'curtiu sua publicação.'}
                      {item.type === 'comment' &&
                        `comentou: "${item.text || ''}"`}
                      {item.type === 'follow' && 'começou a seguir você.'}
                      {item.type === 'mention' &&
                        (item.postId
                          ? item.text
                            ? `mencionou você: "${item.text}"`
                            : 'mencionou você em uma publicação.'
                          : item.text
                          ? `enviou mensagem: "${item.text}"`
                          : 'mencionou você.')}
                    </span>{' '}
                    <span className="text-xs text-zinc-400">
                      · {formatRelativeTime(item.createdAt)}
                    </span>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => toggleNotificationRead(item.id)}
                    title={item.read ? 'Marcar como não lida' : 'Marcar como lida'}
                    className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-semibold transition-colors ${
                      item.read
                        ? 'border-zinc-200 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800 dark:border-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-200'
                        : 'border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-100 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-300 dark:hover:bg-sky-950/70'
                    }`}
                  >
                    <Check className="h-3 w-3" />
                    <span className="hidden sm:inline">
                      {item.read ? 'Não lida' : 'Marcar lida'}
                    </span>
                  </button>

                  {item.type === 'follow' ? (
                    <button
                      type="button"
                      onClick={() => toggleFollow(actor.id)}
                      className={`shrink-0 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                        isFollowing
                          ? 'bg-zinc-100 text-zinc-800 hover:bg-zinc-200 dark:bg-zinc-900 dark:text-zinc-200'
                          : 'bg-sky-600 text-white hover:bg-sky-700'
                      }`}
                    >
                      {isFollowing ? 'Seguindo' : 'Seguir de volta'}
                    </button>
                  ) : (
                    post && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!item.read) toggleNotificationRead(item.id, true);
                          setSelectedPostId(post.id);
                        }}
                        className="h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-zinc-100 dark:bg-zinc-900"
                      >
                        <MediaImage
                          src={post.media[0]?.url}
                          alt={post.caption}
                          className="h-full w-full object-cover"
                        />
                      </button>
                    )
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
