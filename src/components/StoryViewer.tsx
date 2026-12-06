import { ChevronLeft, ChevronRight, Eye, Loader2, Music, Pause, Play, Send, Volume2, VolumeX, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSocial } from '../context/SocialContext';
import {
  diagnoseVideoPlaybackError,
  isVideoAsset,
  resolvePlayableMediaUrl,
} from '../utils/media';
import { shouldCoverStory } from '../utils/contentModeration';
import { getStoryTemplateById, parseStoryTemplateMarker } from '../utils/storyTemplates';
import { formatRelativeTime } from '../utils/time';
import { AvatarRing } from './AvatarRing';
import { MediaImage } from './MediaImage';
import { SensitiveContentCover } from './SensitiveContentCover';

const STORY_DURATION_MS = 5500;
const QUICK_EMOJIS = ['❤️', '🔥', '👏', '😍'];

export function StoryViewer() {
  const {
    activeStoryAuthorId,
    setActiveStoryAuthorId,
    stories,
    getUserById,
    currentUser,
    markStoryViewed,
    reactToStory,
    sendMessage,
    showToast,
    openProfile,
    siteMeta,
  } = useSocial();

  const activeStories = useMemo(() => {
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    return stories.filter((s) => s.createdAt >= cutoff);
  }, [stories]);

  const resolveCanonicalAuthorId = (story: { authorId: string; authorUid?: string }) =>
    getUserById(story.authorId)?.id ||
    (story.authorUid ? getUserById(story.authorUid)?.id : undefined) ||
    story.authorId;

  const authorGroups = useMemo(() => {
    const order: string[] = [];
    for (const s of activeStories) {
      const canonicalId = resolveCanonicalAuthorId(s);
      if (!order.includes(canonicalId)) order.push(canonicalId);
    }
    return order;
  }, [activeStories, getUserById]);

  const [slideIndex, setSlideIndex] = useState(0);
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [storyMuted, setStoryMuted] = useState(false);
  const [musicBlocked, setMusicBlocked] = useState(false);
  const [showViewersModal, setShowViewersModal] = useState(false);
  const [storyVideoError, setStoryVideoError] = useState(false);
  const [storyVideoErrorMsg, setStoryVideoErrorMsg] = useState('');
  const [storyVideoBuffering, setStoryVideoBuffering] = useState(false);
  const [storyVideoRetryKey, setStoryVideoRetryKey] = useState(0);
  const [revealedStories, setRevealedStories] = useState<Record<string, boolean>>({});
  const storyMusicRef = useRef<HTMLAudioElement | null>(null);
  const storyVideoRef = useRef<HTMLVideoElement | null>(null);

  const author = activeStoryAuthorId ? getUserById(activeStoryAuthorId) : undefined;
  const canonicalTargetId = author?.id || activeStoryAuthorId;

  const authorStories = useMemo(
    () =>
      canonicalTargetId
        ? activeStories.filter((s) => {
            const cId = resolveCanonicalAuthorId(s);
            return (
              cId === canonicalTargetId ||
              s.authorId === canonicalTargetId ||
              (author?.uid ? s.authorId === author.uid || s.authorUid === author.uid : false)
            );
          })
        : [],
    [activeStories, canonicalTargetId, author?.uid, getUserById]
  );

  const currentStory = authorStories[slideIndex];
  const storyCoverCheck = currentStory
    ? shouldCoverStory(currentStory, siteMeta.contentModeration)
    : { cover: false, reason: '' };
  const isStoryCovered = storyCoverCheck.cover;
  const isStoryRevealed = currentStory ? Boolean(revealedStories[currentStory.id]) : false;
  const effectivePaused = paused || showViewersModal || (isStoryCovered && !isStoryRevealed);

  useEffect(() => {
    setSlideIndex(0);
    setProgress(0);
    setPaused(false);
    setMusicBlocked(false);
    setShowViewersModal(false);
    setStoryVideoError(false);
  }, [activeStoryAuthorId]);

  useEffect(() => {
    setStoryVideoError(false);
    setStoryVideoErrorMsg('');
    setStoryVideoBuffering(false);
    setShowViewersModal(false);
    if (currentStory) {
      markStoryViewed(currentStory.id);
    }
  }, [currentStory?.id]);

  // Synchronized Story MP3 audio playback
  useEffect(() => {
    const audio = storyMusicRef.current;
    if (!audio) return;

    const rawMusic = currentStory?.musicUrl?.trim();
    if (!activeStoryAuthorId || !rawMusic) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      setMusicBlocked(false);
      return;
    }

    const playable = resolvePlayableMediaUrl(rawMusic);
    if (audio.dataset.loadedSrc !== playable) {
      audio.dataset.loadedSrc = playable;
      audio.src = playable;
      audio.currentTime = 0;
    }
    audio.muted = storyMuted;

    if (effectivePaused) {
      audio.pause();
      return;
    }

    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise
        .then(() => {
          setMusicBlocked(false);
        })
        .catch(() => {
          setMusicBlocked(true);
        });
    }
  }, [activeStoryAuthorId, currentStory?.id, currentStory?.musicUrl, effectivePaused, storyMuted]);

  const goNext = () => {
    if (slideIndex < authorStories.length - 1) {
      setSlideIndex((i) => i + 1);
      setProgress(0);
    } else if (canonicalTargetId) {
      const currGroupIdx = authorGroups.indexOf(canonicalTargetId);
      if (currGroupIdx >= 0 && currGroupIdx < authorGroups.length - 1) {
        setActiveStoryAuthorId(authorGroups[currGroupIdx + 1]);
      } else {
        setActiveStoryAuthorId(null);
      }
    }
  };

  const goPrev = () => {
    if (slideIndex > 0) {
      setSlideIndex((i) => i - 1);
      setProgress(0);
    } else if (canonicalTargetId) {
      const currGroupIdx = authorGroups.indexOf(canonicalTargetId);
      if (currGroupIdx > 0) {
        setActiveStoryAuthorId(authorGroups[currGroupIdx - 1]);
      } else {
        setProgress(0);
      }
    }
  };

  const currentMarkerTpl = currentStory ? parseStoryTemplateMarker(currentStory.mediaUrl) : null;
  const currentIsTextTemplate = Boolean(
    currentStory &&
      (currentStory.storyType === 'text' ||
        currentMarkerTpl !== null ||
        !currentStory.mediaUrl)
  );
  const currentIsVideoStory = Boolean(
    currentStory &&
      !currentIsTextTemplate &&
      (currentStory.mediaType === 'video' ||
        isVideoAsset({ url: currentStory.mediaUrl, mediaType: currentStory.mediaType }))
  );

  useEffect(() => {
    const vid = storyVideoRef.current;
    if (!vid || !currentIsVideoStory || storyVideoError) return;
    vid.muted = storyMuted;
    if (effectivePaused) {
      vid.pause();
      setStoryVideoBuffering(false);
      return;
    }
    if (vid.readyState < 3) {
      setStoryVideoBuffering(true);
    }
    const p = vid.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        if (!vid.muted) {
          vid.muted = true;
          setStoryMuted(true);
          vid.play().catch(() => {});
        }
      });
    }
  }, [activeStoryAuthorId, currentStory?.id, currentIsVideoStory, effectivePaused, storyMuted, storyVideoError, storyVideoRetryKey]);

  useEffect(() => {
    if (!activeStoryAuthorId || !currentStory || effectivePaused) return;
    if (currentIsVideoStory && !storyVideoError) return;

    let last = performance.now();
    let frameId = 0;

    const tick = (now: number) => {
      const delta = now - last;
      last = now;
      setProgress((prev) => {
        const next = prev + (delta / STORY_DURATION_MS) * 100;
        if (next >= 100) {
          goNext();
          return 0;
        }
        return next;
      });
      frameId = requestAnimationFrame(tick);
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [activeStoryAuthorId, currentStory?.id, effectivePaused, slideIndex, currentIsVideoStory, storyVideoError]);

  useEffect(() => {
    if (!activeStoryAuthorId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showViewersModal) setShowViewersModal(false);
        else setActiveStoryAuthorId(null);
      }
      if (!showViewersModal && e.key === 'ArrowRight') goNext();
      if (!showViewersModal && e.key === 'ArrowLeft') goPrev();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeStoryAuthorId, slideIndex, authorStories.length, showViewersModal]);

  const viewerEntries = useMemo(() => {
    if (!currentStory) return [];
    const seen = new Set<string>();
    const list: { id: string; user: ReturnType<typeof getUserById> }[] = [];
    for (const rawViewerId of currentStory.viewedBy || []) {
      const user = getUserById(rawViewerId);
      const canonical = user?.id || rawViewerId;
      if (!canonical || seen.has(canonical)) continue;
      if (
        canonical === currentUser.id ||
        (currentUser.uid && (canonical === currentUser.uid || user?.uid === currentUser.uid))
      ) {
        continue;
      }
      seen.add(canonical);
      list.push({ id: canonical, user });
    }
    return list;
  }, [currentStory?.viewedBy, currentUser.id, currentUser.uid, getUserById]);

  if (!activeStoryAuthorId || !currentStory || !author) return null;

  const isOwnStory =
    author.id === currentUser.id ||
    Boolean(
      currentUser.uid &&
        (author.uid === currentUser.uid || currentStory.authorUid === currentUser.uid)
    );
  const markerTpl = currentMarkerTpl;
  const isTextTemplateStory = currentIsTextTemplate;
  const fallbackTpl = getStoryTemplateById(currentStory.templateId || markerTpl?.id);
  const resolvedBg = currentStory.templateBg || fallbackTpl.bgStyle;
  const resolvedTextColor = currentStory.templateTextColor || fallbackTpl.textColor;

  const handleUnlockAudio = () => {
    const audio = storyMusicRef.current;
    if (!audio) return;
    setStoryMuted(false);
    audio.muted = false;
    void audio
      .play()
      .then(() => setMusicBlocked(false))
      .catch(() => {});
  };

  const handleSendReply = (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyText.trim()) return;
    sendMessage(author.id, replyText, {
      storyReplyUrl: isTextTemplateStory ? undefined : currentStory.mediaUrl,
    });
    setReplyText('');
    showToast(`Resposta enviada para @${author.username}`);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/95 p-0 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`Story de ${author.username}`}
    >
      <audio ref={storyMusicRef} loop preload="auto" className="hidden" />

      {/* Desktop Prev Arrow */}
      <button
        type="button"
        onClick={goPrev}
        aria-label="Story anterior"
        className="hidden h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20 md:mr-6 md:flex"
      >
        <ChevronLeft className="h-6 w-6" />
      </button>

      {/* Story Frame */}
      <div className="relative flex h-full w-full max-w-[420px] flex-col overflow-hidden bg-zinc-900 sm:h-[86vh] sm:max-h-[780px] sm:rounded-2xl">
        {/* Progress Bars */}
        <div className="absolute top-0 right-0 left-0 z-20 flex gap-1.5 px-3 pt-3">
          {authorStories.map((st, idx) => {
            const width =
              idx < slideIndex ? 100 : idx === slideIndex ? progress : 0;
            return (
              <div
                key={st.id}
                className="h-0.5 flex-1 overflow-hidden rounded-full bg-white/30"
              >
                <div
                  className="h-full bg-white transition-none"
                  style={{ width: `${width}%` }}
                />
              </div>
            );
          })}
        </div>

        {/* Top Header */}
        <div className="absolute top-4 right-0 left-0 z-20 flex items-center justify-between bg-gradient-to-b from-black/60 to-transparent px-4 pt-2 pb-6">
          <button
            type="button"
            onClick={() => {
              setActiveStoryAuthorId(null);
              openProfile(author.id);
            }}
            className="flex min-w-0 items-center gap-2.5 text-left"
          >
            <AvatarRing src={author.avatarUrl} alt={author.username} size="sm" />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-sm font-semibold text-white">
                <span className="truncate">{author.username}</span>
                <span className="shrink-0 text-xs font-normal text-white/75">
                  · {formatRelativeTime(currentStory.createdAt)}
                </span>
              </div>
              {currentStory.location && (
                <p className="truncate text-xs text-white/80">{currentStory.location}</p>
              )}
              {currentStory.musicUrl && (
                <p className="mt-0.5 flex items-center gap-1 truncate text-[11px] font-medium text-white/90">
                  <Music className="h-3 w-3 shrink-0" />
                  <span className="truncate">
                    {currentStory.musicTitle || 'Música no Story'}
                  </span>
                </p>
              )}
            </div>
          </button>

          <div className="flex shrink-0 items-center gap-1">
            {(currentStory.musicUrl || currentIsVideoStory) && (
              <button
                type="button"
                onClick={() => setStoryMuted((m) => !m)}
                aria-label={storyMuted ? 'Ativar áudio do story' : 'Silenciar áudio do story'}
                className="flex h-10 w-10 items-center justify-center rounded-full text-white/90 hover:bg-white/10"
              >
                {storyMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>
            )}
            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              aria-label={paused ? 'Continuar story' : 'Pausar story'}
              className="flex h-10 w-10 items-center justify-center rounded-full text-white/90 hover:bg-white/10"
            >
              {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => setActiveStoryAuthorId(null)}
              aria-label="Fechar story"
              className="flex h-10 w-10 items-center justify-center rounded-full text-white/90 hover:bg-white/10"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Media / Template Canvas + Tap Zones */}
        <div className="relative flex-1 bg-black">
          <SensitiveContentCover
            covered={isStoryCovered}
            revealed={isStoryRevealed}
            onReveal={(e) => {
              e.stopPropagation();
              setRevealedStories((prev) => ({ ...prev, [currentStory.id]: true }));
            }}
            onHide={(e) => {
              e.stopPropagation();
              setRevealedStories((prev) => ({ ...prev, [currentStory.id]: false }));
            }}
            reason={storyCoverCheck.reason || currentStory.sensitiveReason}
          >
            {isTextTemplateStory ? (
              <div
                className="flex h-full w-full items-center justify-center px-8 py-24 text-center"
                style={{
                  background: resolvedBg,
                  color: resolvedTextColor,
                }}
              >
                <p className="whitespace-pre-wrap break-words font-serif text-xl font-semibold leading-relaxed sm:text-2xl">
                  {currentStory.caption || 'Story de texto'}
                </p>
              </div>
            ) : currentIsVideoStory ? (
              storyVideoError ? (
                <div className="flex h-full w-full flex-col items-center justify-center bg-zinc-950 px-6 text-center text-white">
                  <p className="text-sm font-semibold">Não foi possível reproduzir este vídeo</p>
                  {storyVideoErrorMsg && (
                    <p className="mt-1.5 text-xs text-zinc-400">{storyVideoErrorMsg}</p>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setStoryVideoError(false);
                      setStoryVideoErrorMsg('');
                      setStoryVideoBuffering(true);
                      setStoryVideoRetryKey((k) => k + 1);
                    }}
                    className="mt-3 rounded-xl bg-white/15 px-4 py-2 text-xs font-semibold hover:bg-white/25"
                  >
                    Tentar novamente
                  </button>
                </div>
              ) : (
                <div className="relative h-full w-full bg-black">
                  <video
                    key={`${currentStory.id}_${storyVideoRetryKey}`}
                    ref={storyVideoRef}
                    src={resolvePlayableMediaUrl(currentStory.mediaUrl)}
                    autoPlay={!effectivePaused}
                    muted={storyMuted}
                    playsInline
                    preload="auto"
                    onLoadStart={() => {
                      if (!effectivePaused) setStoryVideoBuffering(true);
                    }}
                    onWaiting={() => {
                      if (!effectivePaused) setStoryVideoBuffering(true);
                    }}
                    onStalled={() => {
                      if (!effectivePaused) setStoryVideoBuffering(true);
                    }}
                    onCanPlay={() => setStoryVideoBuffering(false)}
                    onPlaying={() => setStoryVideoBuffering(false)}
                    onPause={() => setStoryVideoBuffering(false)}
                    onError={() => {
                      setStoryVideoBuffering(false);
                      setStoryVideoError(true);
                      diagnoseVideoPlaybackError(resolvePlayableMediaUrl(currentStory.mediaUrl))
                        .then((msg) => setStoryVideoErrorMsg(msg))
                        .catch(() => {});
                    }}
                    onTimeUpdate={(e) => {
                      const v = e.currentTarget;
                      if (storyVideoBuffering && v.readyState >= 3) {
                        setStoryVideoBuffering(false);
                      }
                      const dur =
                        v.duration && Number.isFinite(v.duration) && v.duration > 0
                          ? v.duration
                          : currentStory.durationSec || 15;
                      setProgress(Math.min(100, (v.currentTime / dur) * 100));
                    }}
                    onEnded={() => goNext()}
                    className="h-full w-full object-cover"
                  />
                  {!effectivePaused && storyVideoBuffering && (
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/20">
                      <div className="flex items-center gap-2 rounded-full bg-black/65 px-3.5 py-2 text-xs font-medium text-white backdrop-blur-xs">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Carregando vídeo...</span>
                      </div>
                    </div>
                  )}
                </div>
              )
            ) : (
              <MediaImage
                src={currentStory.mediaUrl}
                alt={currentStory.caption || `Story de ${author.username}`}
                className="h-full w-full object-cover"
              />
            )}
          </SensitiveContentCover>

          <button
            type="button"
            onClick={goPrev}
            aria-label="Voltar story"
            className="absolute inset-y-16 left-0 z-10 w-1/3 cursor-pointer focus:outline-none"
          />
          <button
            type="button"
            onClick={goNext}
            aria-label="Avançar story"
            className="absolute inset-y-16 right-0 z-10 w-2/3 cursor-pointer focus:outline-none"
          />

          {currentStory.musicUrl && musicBlocked && !storyMuted && (
            <div className="absolute top-24 right-4 left-4 z-20 flex justify-center">
              <button
                type="button"
                onClick={handleUnlockAudio}
                className="inline-flex items-center gap-1.5 rounded-full bg-black/70 px-3.5 py-1.5 text-xs font-semibold text-white backdrop-blur-sm hover:bg-black/85"
              >
                <Volume2 className="h-3.5 w-3.5" />
                <span>Tocar música MP3</span>
              </button>
            </div>
          )}

          {!isTextTemplateStory && currentStory.caption && (
            <div className="pointer-events-none absolute right-4 bottom-24 left-4 z-10 text-center">
              <span className="inline-block rounded-lg bg-black/55 px-3 py-1.5 text-sm font-medium text-white backdrop-blur-sm">
                {currentStory.caption}
              </span>
            </div>
          )}
        </div>

        {/* Bottom Reply & Quick Reactions or Interactive Viewers Button */}
        <div className="absolute right-0 bottom-0 left-0 z-20 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-4 pt-8 pb-4">
          {!isOwnStory ? (
            <div className="space-y-2.5">
              <div className="flex items-center justify-center gap-3">
                {QUICK_EMOJIS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => reactToStory(currentStory.id, emoji)}
                    className="flex h-9 w-9 items-center justify-center rounded-full bg-white/15 text-lg transition-transform hover:scale-110 active:scale-95"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
              <form onSubmit={handleSendReply} className="flex items-center gap-2">
                <input
                  type="text"
                  value={replyText}
                  onFocus={() => setPaused(true)}
                  onBlur={() => setPaused(false)}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder={`Responder a ${author.username}...`}
                  className="h-11 flex-1 rounded-full border border-white/30 bg-black/35 px-4 text-sm text-white placeholder:text-white/65 focus:border-white focus:outline-none"
                />
                <button
                  type="submit"
                  aria-label="Enviar resposta"
                  disabled={!replyText.trim()}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-zinc-900 disabled:opacity-40"
                >
                  <Send className="h-4 w-4" />
                </button>
              </form>
            </div>
          ) : (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => setShowViewersModal(true)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-white/15 px-4 text-xs font-semibold text-white backdrop-blur-sm transition-colors hover:bg-white/25 tabular-nums"
              >
                <Eye className="h-4 w-4" />
                <span>
                  Visualizado por {viewerEntries.length}{' '}
                  {viewerEntries.length === 1 ? 'pessoa' : 'pessoas'}
                </span>
              </button>
            </div>
          )}
        </div>

        {/* Story Viewers Sheet (Owner Only) */}
        {isOwnStory && showViewersModal && (
          <div
            className="absolute inset-0 z-30 flex items-end bg-black/60 backdrop-blur-xs"
            onClick={() => setShowViewersModal(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex max-h-[68%] w-full flex-col overflow-hidden rounded-t-2xl border-t border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950"
            >
              <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
                <div className="flex items-center gap-2">
                  <Eye className="h-4 w-4 text-zinc-600 dark:text-zinc-400" />
                  <h3 className="text-sm font-bold text-zinc-950 dark:text-white">
                    Visualizado por ({viewerEntries.length})
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowViewersModal(false)}
                  aria-label="Fechar lista de visualizações"
                  className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-900"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto p-3">
                {viewerEntries.length === 0 ? (
                  <div className="py-10 text-center">
                    <p className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">
                      Nenhuma visualização ainda
                    </p>
                    <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                      Quando outras pessoas virem este Story, aparecerão aqui.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-1">
                    {viewerEntries.map(({ id, user }) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => {
                          setShowViewersModal(false);
                          setActiveStoryAuthorId(null);
                          openProfile(id);
                        }}
                        className="flex min-h-[52px] w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-zinc-100 dark:hover:bg-zinc-900"
                      >
                        <AvatarRing
                          src={user?.avatarUrl || ''}
                          alt={user?.username || 'usuário'}
                          size="sm"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-zinc-950 dark:text-zinc-100">
                            {user?.displayName || 'Usuário da Lumina'}
                          </p>
                          <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                            @{user?.username || id.slice(0, 10)}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Desktop Next Arrow */}
      <button
        type="button"
        onClick={goNext}
        aria-label="Próximo story"
        className="hidden h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20 md:ml-6 md:flex"
      >
        <ChevronRight className="h-6 w-6" />
      </button>
    </div>
  );
}
