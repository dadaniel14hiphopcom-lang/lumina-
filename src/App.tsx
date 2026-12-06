import { AlertTriangle, ArrowDownToLine, RefreshCw, Shield, Sparkles, Type, X } from 'lucide-react';
import { Component, ErrorInfo, ReactNode, useEffect, useMemo, useState } from 'react';
import { AdminPanelView } from './components/AdminPanelView';
import { AuthView } from './components/AuthView';
import { BirthdayRemindersCard } from './components/BirthdayRemindersCard';
import { CallOverlay } from './components/CallOverlay';
import { CreateModal } from './components/CreateModal';
import { ExploreView } from './components/ExploreView';
import { InviteRegisterModal } from './components/InviteRegisterModal';
import { MessagesView } from './components/MessagesView';
import { Navigation } from './components/Navigation';
import { NotificationsView } from './components/NotificationsView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PostCard } from './components/PostCard';
import { PostDetailModal } from './components/PostDetailModal';
import { ProfileView } from './components/ProfileView';
import { ReelsView } from './components/ReelsView';
import { RightSidebar } from './components/RightSidebar';
import { SetupWizardView } from './components/SetupWizardView';
import { ShareSheetModal } from './components/ShareSheetModal';
import { StoryBar } from './components/StoryBar';
import { StoryViewer } from './components/StoryViewer';
import { SocialProvider, useSocial } from './context/SocialContext';
import { rankPostsForUser } from './utils/recommendations';

function FeedStage({
  onAddStory,
  onWriteTextPost,
}: {
  onAddStory: () => void;
  onWriteTextPost: () => void;
}) {
  const { posts, currentUser, users, isAuthenticated, siteMeta } = useSocial();
  const [feedFilter, setFeedFilter] = useState<'all' | 'following'>('all');

  const { visiblePosts, topInterests } = useMemo(() => {
    if (feedFilter === 'following') {
      const myIds = new Set([currentUser.id, currentUser.uid || ''].filter(Boolean));
      const followingSet = new Set(currentUser.following);
      const filtered = posts.filter(
        (p) =>
          myIds.has(p.authorId) ||
          followingSet.has(p.authorId) ||
          (p.authorUid ? followingSet.has(p.authorUid) : false)
      );
      const boostedIds = new Set<string>();
      for (const u of users) {
        if (!u.boosted) continue;
        boostedIds.add(u.id);
        if (u.uid) boostedIds.add(u.uid);
      }
      const sorted = [...filtered].sort((a, b) => {
        const aBoost =
          boostedIds.has(a.authorId) || (a.authorUid && boostedIds.has(a.authorUid)) ? 1 : 0;
        const bBoost =
          boostedIds.has(b.authorId) || (b.authorUid && boostedIds.has(b.authorUid)) ? 1 : 0;
        if (aBoost !== bBoost) return bBoost - aBoost;
        return b.createdAt - a.createdAt;
      });
      return { visiblePosts: sorted, topInterests: [] as string[] };
    }

    const { rankedPosts, profile } = rankPostsForUser(posts, posts, currentUser, users);
    return {
      visiblePosts: rankedPosts,
      topInterests: profile.totalSignals > 0 ? profile.topTopicLabels : [],
    };
  }, [posts, feedFilter, currentUser, users]);

  return (
    <div className="mx-auto flex w-full max-w-5xl justify-center gap-12 px-0 py-0 sm:px-6 sm:py-6">
      <div className="w-full max-w-[540px] space-y-5">
        <StoryBar onAddStory={onAddStory} />

        {isAuthenticated && siteMeta.features?.enableTextPosts !== false && (
          <div className="px-3 sm:px-0">
            <button
              type="button"
              onClick={onWriteTextPost}
              className="flex w-full items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white px-4 py-3 text-left transition-colors hover:border-zinc-300 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-950 dark:hover:border-zinc-700 dark:hover:bg-zinc-900"
            >
              <span className="text-sm text-zinc-500 dark:text-zinc-400">
                No que você está pensando? Escrever texto no feed...
              </span>
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-white dark:bg-white dark:text-zinc-950">
                <Type className="h-3.5 w-3.5" />
                <span>Texto</span>
              </span>
            </button>
          </div>
        )}

        {isAuthenticated && <BirthdayRemindersCard variant="feed" />}

        {/* Subtle Feed Scope Switch */}
        <div className="space-y-1.5 px-3 sm:px-0">
          <div className="flex items-center justify-between">
            <div className="inline-flex items-center gap-1 rounded-lg bg-zinc-100 p-1 dark:bg-zinc-900">
              <button
                type="button"
                onClick={() => setFeedFilter('all')}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  feedFilter === 'all'
                    ? 'bg-white text-zinc-950 shadow-xs dark:bg-zinc-800 dark:text-white'
                    : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400'
                }`}
              >
                Para você
              </button>
              <button
                type="button"
                onClick={() => setFeedFilter('following')}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  feedFilter === 'following'
                    ? 'bg-white text-zinc-950 shadow-xs dark:bg-zinc-800 dark:text-white'
                    : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400'
                }`}
              >
                Seguindo
              </button>
            </div>
            <span className="text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
              {visiblePosts.length}{' '}
              {visiblePosts.length === 1 ? 'publicação' : 'publicações'}
            </span>
          </div>
          {feedFilter === 'all' && topInterests.length > 0 && (
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Recomendado com base no que você curte: {topInterests.join(', ')}
            </p>
          )}
        </div>

        {/* Feed Posts */}
        {visiblePosts.length === 0 ? (
          <div className="rounded-xl border border-zinc-200 bg-white py-14 text-center dark:border-zinc-800 dark:bg-zinc-950">
            <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Nenhuma publicação de quem você segue
            </p>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Siga novos perfis ou alterne para &ldquo;Para você&rdquo;.
            </p>
          </div>
        ) : (
          <div className="space-y-4 sm:space-y-6">
            {visiblePosts.map((post) => (
              <PostCard key={post.id} post={post} />
            ))}
          </div>
        )}
      </div>

      <RightSidebar />
    </div>
  );
}

function LuminaShell() {
  const {
    activeNav,
    setActiveNav,
    isCreateOpen,
    setIsCreateOpen,
    toastMessage,
    siteMeta,
    isAuthenticated,
    guestBrowsing,
    isExclusiveAdmin,
    setupState,
    handlePushNavigationUrl,
    availableSiteUpdate,
    siteUpdateDismissedVersion,
    dismissSiteUpdateNotice,
    setAdminRequestedTab,
  } = useSocial();
  const canSeeAdminEntry = isExclusiveAdmin;
  const [createMode, setCreateMode] = useState<'post' | 'text' | 'story' | 'reel'>('post');
  const [changelogOpen, setChangelogOpen] = useState(false);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const onSwMessage = (event: MessageEvent) => {
      const payload = event.data as { type?: string; url?: string } | null;
      if (payload?.type === 'LUMINA_OPEN_URL' && typeof payload.url === 'string') {
        handlePushNavigationUrl(payload.url);
      }
    };
    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', onSwMessage);
    };
  }, [handlePushNavigationUrl]);

  const openCreateWithMode = (mode: 'post' | 'text' | 'story' | 'reel') => {
    setCreateMode(mode);
    setIsCreateOpen(true);
  };

  if (setupState.checking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-50 px-4 text-zinc-950 dark:bg-[#050505] dark:text-zinc-100">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
            <Shield className="h-5 w-5 text-zinc-700 dark:text-zinc-300" />
          </div>
          <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
            Verificando configuração da Lumina...
          </p>
        </div>
      </div>
    );
  }

  if (setupState.setupRequired) {
    return (
      <>
        <SetupWizardView />
        {toastMessage && (
          <div
            role="status"
            className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-zinc-900 px-4 py-2.5 text-xs font-medium text-white shadow-lg dark:bg-zinc-100 dark:text-zinc-950"
          >
            {toastMessage}
          </div>
        )}
      </>
    );
  }

  if (!isAuthenticated && !guestBrowsing && !canSeeAdminEntry) {
    return (
      <>
        <AuthView />
        <InviteRegisterModal />
        {toastMessage && (
          <div
            role="status"
            className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-zinc-900 px-4 py-2.5 text-xs font-medium text-white shadow-lg dark:bg-zinc-100 dark:text-zinc-950"
          >
            {toastMessage}
          </div>
        )}
      </>
    );
  }

  const isMessagesView = activeNav === 'messages';
  const isReelsView = activeNav === 'reels';

  return (
    <div
      className={`bg-zinc-50/40 text-zinc-950 dark:bg-[#050505] dark:text-zinc-100 lg:pl-20 xl:pl-64 ${
        isReelsView
          ? 'h-[100dvh] overflow-hidden pb-0'
          : isMessagesView
          ? 'flex h-[100dvh] flex-col overflow-hidden pb-14 lg:block lg:h-auto lg:min-h-screen lg:overflow-visible lg:pb-0'
          : 'min-h-screen pb-16 lg:pb-0'
      }`}
    >
      <Navigation onOpenCreate={() => openCreateWithMode('post')} />

      <OfflineIndicator />

      {canSeeAdminEntry &&
        availableSiteUpdate?.hasUpdate &&
        siteUpdateDismissedVersion !== availableSiteUpdate.latestVersion && (
          <div
            role="status"
            className="shrink-0 border-b border-sky-200 bg-sky-50/90 px-4 py-2 dark:border-sky-900/50 dark:bg-sky-950/35"
          >
            <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 text-xs text-sky-950 dark:text-sky-100">
              <div className="flex min-w-0 items-center gap-2">
                <ArrowDownToLine className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
                <p className="truncate font-medium">
                  <span className="font-semibold">Nova atualização disponível</span>
                  <span className="mx-1.5 text-sky-400 dark:text-sky-600" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-mono tabular-nums">
                    v{siteMeta.version} → v{availableSiteUpdate.latestVersion}
                  </span>
                  <span
                    className="mx-1.5 hidden text-sky-400 sm:inline dark:text-sky-600"
                    aria-hidden="true"
                  >
                    ·
                  </span>
                  <span className="hidden text-sky-700 sm:inline dark:text-sky-300">
                    Canal {availableSiteUpdate.channel === 'beta' ? 'Beta' : 'Estável'}
                  </span>
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAdminRequestedTab('updates');
                    setActiveNav('admin');
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-sky-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-sky-700 dark:bg-sky-500 dark:text-zinc-950 dark:hover:bg-sky-400"
                >
                  <span>Ver atualização</span>
                </button>
                <button
                  type="button"
                  onClick={() => dismissSiteUpdateNotice(availableSiteUpdate.latestVersion)}
                  aria-label="Dispensar aviso de nova versão"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-sky-700 transition-colors hover:bg-sky-100 dark:text-sky-300 dark:hover:bg-sky-900/50"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}

      {siteMeta.announcementBanner.trim().length > 0 && (
        <div className="shrink-0 border-b border-zinc-200 bg-white px-4 py-2 text-center text-xs font-medium text-zinc-700 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300">
          <span>{siteMeta.announcementBanner}</span>
          <span className="mx-2 text-zinc-400" aria-hidden="true">·</span>
          <span className="font-mono text-[11px] text-zinc-500">v{siteMeta.version}</span>
          {(siteMeta.releaseNotes?.length ?? 0) > 0 && (
            <>
              <span className="mx-2 text-zinc-400" aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => setChangelogOpen(true)}
                className="font-semibold text-sky-600 hover:underline dark:text-sky-400"
              >
                Novidades
              </button>
            </>
          )}
        </div>
      )}

      {siteMeta.maintenanceMode && activeNav !== 'admin' && (
        <div className="shrink-0 border-b border-amber-200 bg-amber-50 px-4 py-2.5 dark:border-amber-900/50 dark:bg-amber-950/30">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                Modo de manutenção ativo no painel administrativo. A visualização pública está sinalizada.
              </span>
            </div>
            {canSeeAdminEntry && (
              <button
                type="button"
                onClick={() => setActiveNav('admin')}
                className="inline-flex items-center gap-1.5 font-semibold underline hover:opacity-80"
              >
                <Shield className="h-3.5 w-3.5" />
                <span>Gerenciar no Painel Admin</span>
              </button>
            )}
          </div>
        </div>
      )}

      <main
        className={
          isReelsView
            ? 'h-[100dvh] overflow-hidden'
            : isMessagesView
            ? 'min-h-0 flex-1 overflow-hidden lg:min-h-screen lg:overflow-visible'
            : 'min-h-screen'
        }
      >
        {activeNav === 'feed' && (
          <FeedStage
            onAddStory={() => openCreateWithMode('story')}
            onWriteTextPost={() => openCreateWithMode('text')}
          />
        )}
        {activeNav === 'explore' && <ExploreView />}
        {activeNav === 'reels' && <ReelsView />}
        {activeNav === 'messages' && <MessagesView />}
        {activeNav === 'notifications' && <NotificationsView />}
        {activeNav === 'profile' && <ProfileView />}
        {activeNav === 'admin' && (
          canSeeAdminEntry ? (
            <AdminPanelView />
          ) : (
            <FeedStage
              onAddStory={() => openCreateWithMode('story')}
              onWriteTextPost={() => openCreateWithMode('text')}
            />
          )
        )}
      </main>

      {/* Modals & Real-time Call Overlay */}
      <CallOverlay />
      <StoryViewer />
      <PostDetailModal />
      <ShareSheetModal />
      <InviteRegisterModal />
      {isCreateOpen && <CreateModal key={createMode} initialMode={createMode} />}

      {/* Subtle Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-zinc-900 px-4 py-2.5 text-xs font-medium text-white shadow-lg dark:bg-zinc-100 dark:text-zinc-950 lg:bottom-6"
        >
          {toastMessage}
        </div>
      )}

      {/* Release Notes Modal */}
      {changelogOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onClick={() => setChangelogOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-5 shadow-xl dark:border-zinc-800 dark:bg-zinc-950"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-zinc-100 pb-3 dark:border-zinc-900">
              <div>
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-sky-500" />
                  <h3 className="text-sm font-bold text-zinc-950 dark:text-white">
                    Novidades da Lumina v{siteMeta.version}
                  </h3>
                </div>
                <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                  Canal {siteMeta.channel === 'beta' ? 'Beta' : 'Estável'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setChangelogOpen(false)}
                aria-label="Fechar novidades"
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-900 dark:hover:text-zinc-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {siteMeta.announcementBanner.trim().length > 0 && (
              <p className="mt-3 rounded-xl bg-zinc-50 px-3 py-2 text-xs font-medium text-zinc-700 dark:bg-zinc-900 dark:text-zinc-300">
                {siteMeta.announcementBanner}
              </p>
            )}

            <div className="mt-3 max-h-64 space-y-2 overflow-y-auto pr-1">
              {(siteMeta.releaseNotes && siteMeta.releaseNotes.length > 0
                ? siteMeta.releaseNotes
                : ['Atualização de estabilidade e melhorias gerais na plataforma.']
              ).map((note, idx) => (
                <div
                  key={`${idx}_${note.slice(0, 12)}`}
                  className="flex items-start gap-2 text-xs leading-relaxed text-zinc-700 dark:text-zinc-300"
                >
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-sky-500" />
                  <span>{note}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

class LuminaErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return {
      hasError: true,
      message: error?.message || 'Erro inesperado na renderização.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[Lumina ErrorBoundary]', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-zinc-50 px-4 text-zinc-950 dark:bg-[#050505] dark:text-zinc-100">
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-zinc-200 bg-white p-6 text-center shadow-lg dark:border-zinc-800 dark:bg-zinc-950">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-bold">Algo inesperado aconteceu na Lumina</h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Recarregue a página para restaurar a sessão com segurança.
              </p>
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-zinc-950 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950"
            >
              <RefreshCw className="h-4 w-4" />
              <span>Recarregar página</span>
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <LuminaErrorBoundary>
      <SocialProvider>
        <LuminaShell />
      </SocialProvider>
    </LuminaErrorBoundary>
  );
}
