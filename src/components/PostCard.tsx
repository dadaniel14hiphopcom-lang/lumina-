import {
  BadgeCheck,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Heart,
  Link2,
  Loader2,
  MessageCircle,
  MoreHorizontal,
  Send,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import React, { useEffect, useRef, useState } from 'react';
import { isUserEffectivelyOnline, useSocial } from '../context/SocialContext';
import { Post } from '../types';
import {
  diagnoseVideoPlaybackError,
  isVideoAsset,
  resolvePlayableMediaUrl,
} from '../utils/media';
import { shouldCoverPost } from '../utils/contentModeration';
import { getTextPostTheme } from '../utils/storyTemplates';
import { formatCompactCount, formatRelativeTime } from '../utils/time';
import { AvatarRing } from './AvatarRing';
import { MediaImage } from './MediaImage';
import { ProfileHoverCard } from './ProfileHoverCard';
import { RichCaption } from './RichCaption';
import { SensitiveContentCover } from './SensitiveContentCover';

function AutoPlayFeedVideo({
  src,
  filterCss,
}: {
  src?: string;
  filterCss?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const resolvedSrc = resolvePlayableMediaUrl(src);
  const [muted, setMuted] = useState(true);
  const [isNear, setIsNear] = useState(false);
  const [isVisible, setIsVisible] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [retryKey, setRetryKey] = useState(0);
  const stallRecoveryRef = useRef(0);

  useEffect(() => {
    setHasError(false);
    setErrorMessage('');
    setIsBuffering(false);
    stallRecoveryRef.current = 0;
  }, [resolvedSrc]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof IntersectionObserver === 'undefined') {
      setIsNear(true);
      return;
    }

    const proximityObserver = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        setIsNear(entry.isIntersecting);
      },
      { rootMargin: '420px 0px', threshold: 0 }
    );
    proximityObserver.observe(container);
    return () => proximityObserver.disconnect();
  }, [resolvedSrc]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || hasError || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        const active = entry.isIntersecting && entry.intersectionRatio >= 0.55;
        setIsVisible(active);
        if (active) {
          if (el.readyState < 3) setIsBuffering(true);
          el.play().catch(() => {
            if (!el.muted) {
              el.muted = true;
              setMuted(true);
              el.play().catch(() => {});
            }
          });
        } else {
          el.pause();
          setIsBuffering(false);
        }
      },
      { threshold: [0, 0.55, 0.85] }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [resolvedSrc, hasError, retryKey, isNear]);

  useEffect(() => {
    if (!isVisible || !isBuffering || hasError) return;
    const timer = window.setTimeout(() => {
      const el = videoRef.current;
      if (!el || el.paused || el.readyState >= 3) return;
      if (stallRecoveryRef.current < 2) {
        stallRecoveryRef.current += 1;
        const resumeAt = el.currentTime || 0;
        el.load();
        if (resumeAt > 0.25) {
          el.addEventListener(
            'loadedmetadata',
            () => {
              try {
                el.currentTime = resumeAt;
              } catch {
                // Ignore seek before ready
              }
            },
            { once: true }
          );
        }
        el.play().catch(() => {});
      }
    }, 7500);
    return () => window.clearTimeout(timer);
  }, [isVisible, isBuffering, hasError, retryKey]);

  if (hasError) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center bg-zinc-950 px-6 text-center text-white">
        <p className="text-sm font-semibold">Não foi possível reproduzir este vídeo</p>
        <p className="mt-1 text-xs text-zinc-400">
          {errorMessage ||
            (resolvedSrc.startsWith('blob:')
              ? 'Vídeo salvo apenas na sessão local anterior.'
              : 'Codec incompatível com este navegador ou falha de carregamento.')}
        </p>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setHasError(false);
            setErrorMessage('');
            stallRecoveryRef.current = 0;
            setRetryKey((k) => k + 1);
          }}
          className="mt-3 rounded-xl bg-white/15 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-white/25"
        >
          Tentar novamente
        </button>
      </div>
    );
  }

  return (
    <div ref={containerRef} className="relative h-full w-full bg-zinc-950">
      <video
        key={`${resolvedSrc}_${retryKey}`}
        ref={videoRef}
        src={isNear ? resolvedSrc : undefined}
        muted={muted}
        playsInline
        loop
        preload={isVisible ? 'auto' : isNear ? 'metadata' : 'none'}
        onWaiting={() => {
          if (isVisible) setIsBuffering(true);
        }}
        onStalled={() => {
          if (isVisible) setIsBuffering(true);
        }}
        onCanPlay={() => setIsBuffering(false)}
        onPlaying={() => {
          setIsBuffering(false);
          stallRecoveryRef.current = 0;
        }}
        onPause={() => setIsBuffering(false)}
        onError={() => {
          if (!isNear) return;
          setIsBuffering(false);
          setHasError(true);
          diagnoseVideoPlaybackError(resolvedSrc)
            .then((msg) => setErrorMessage(msg))
            .catch(() => {});
        }}
        onClick={() => {
          const el = videoRef.current;
          if (!el) return;
          if (el.paused) el.play().catch(() => {});
          else el.pause();
        }}
        className="h-full w-full cursor-pointer object-cover"
        style={{ filter: filterCss || 'none' }}
      />
      {isVisible && isBuffering && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/20">
          <div className="flex items-center gap-2 rounded-full bg-black/65 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-xs">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>Carregando...</span>
          </div>
        </div>
      )}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setMuted((m) => !m);
        }}
        aria-label={muted ? 'Ativar áudio do vídeo' : 'Silenciar vídeo'}
        className="absolute right-3 bottom-3 flex h-8 w-8 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-xs hover:bg-black/75"
      >
        {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
      </button>
    </div>
  );
}

interface PostCardProps {
  post: Post;
}

export function PostCard({ post }: PostCardProps) {
  const {
    currentUser,
    getUserById,
    stories,
    toggleLikePost,
    pendingLikePostIds,
    toggleSavePost,
    toggleFollow,
    addComment,
    deletePost,
    openProfile,
    setSelectedPostId,
    setActiveStoryAuthorId,
    setSharePostId,
    showToast,
    siteMeta,
  } = useSocial();

  const author = getUserById(post.authorId);
  const [slide, setSlide] = useState(0);
  const [showBurst, setShowBurst] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [expandedCaption, setExpandedCaption] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [revealedSensitive, setRevealedSensitive] = useState(false);

  if (!author) return null;

  const isLiked = post.likes.includes(currentUser.id);
  const isLikePending = pendingLikePostIds.includes(post.id);
  const isSaved = post.savedBy.includes(currentUser.id);
  const isFollowing = currentUser.following.includes(author.id);
  const isOwn = author.id === currentUser.id;
  const coverCheck = shouldCoverPost(post, siteMeta.contentModeration);
  const isCovered = coverCheck.cover;

  const authorStories = stories.filter((s) => s.authorId === author.id);
  const hasStory = authorStories.length > 0;
  const hasUnseenStory = authorStories.some((s) => !s.viewedBy.includes(currentUser.id));

  const firstLikedFriend = post.likes
    .map((id) => getUserById(id))
    .find((u) => u && u.id !== currentUser.id);

  const handleDoubleTap = () => {
    if (isCovered && !revealedSensitive) return;
    if (!isLiked) {
      toggleLikePost(post.id);
    }
    setShowBurst(true);
    window.setTimeout(() => setShowBurst(false), 750);
  };

  const handleSubmitComment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentText.trim()) return;
    const ok = addComment(post.id, commentText);
    if (ok) setCommentText('');
  };

  const isTextPost = post.postType === 'text' || post.media.length === 0;
  const textTheme = isTextPost ? getTextPostTheme(post.textStyle) : null;

  const aspectClass =
    post.aspectRatio === '1:1'
      ? 'aspect-square'
      : post.aspectRatio === '16:9'
      ? 'aspect-video'
      : 'aspect-[4/5]';

  const totalComments =
    post.comments.length +
    post.comments.reduce((acc, c) => acc + c.replies.length, 0);

  return (
    <article className="border-b border-zinc-200 bg-white pb-4 dark:border-zinc-800/80 dark:bg-[#050505] sm:rounded-xl sm:border sm:pb-5">
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-3 sm:px-4">
        <div className="flex min-w-0 items-center gap-3">
          <ProfileHoverCard userId={author.id}>
            <AvatarRing
              src={author.avatarUrl}
              alt={author.username}
              size="sm"
              hasStory={hasStory}
              hasUnseenStory={hasUnseenStory}
              showOnlineIndicator={isUserEffectivelyOnline(author, currentUser.id)}
              onClick={() => {
                if (hasStory) setActiveStoryAuthorId(author.id);
                else openProfile(author.id);
              }}
            />
          </ProfileHoverCard>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <ProfileHoverCard userId={author.id}>
                <button
                  type="button"
                  onClick={() => openProfile(author.id)}
                  className="truncate text-sm font-semibold text-zinc-950 hover:opacity-75 dark:text-zinc-100"
                >
                  {author.username}
                </button>
              </ProfileHoverCard>
              {author.verified && (
                <BadgeCheck className="h-4 w-4 shrink-0 text-sky-500" aria-label="Perfil verificado" />
              )}
              <span className="text-xs text-zinc-400" aria-hidden="true">·</span>
              <span className="shrink-0 text-xs text-zinc-500 dark:text-zinc-400">
                {formatRelativeTime(post.createdAt)}
              </span>
              {author.boosted && (
                <>
                  <span className="text-xs text-zinc-400" aria-hidden="true">·</span>
                  <span className="shrink-0 text-xs font-medium text-amber-600 dark:text-amber-400">
                    Impulsionado
                  </span>
                </>
              )}
              {author.restricted && (
                <>
                  <span className="text-xs text-zinc-400" aria-hidden="true">·</span>
                  <span className="shrink-0 text-xs font-medium text-rose-600 dark:text-rose-400">
                    Conta restrita
                  </span>
                </>
              )}
              {!isOwn && !isFollowing && (
                <>
                  <span className="text-xs text-zinc-400" aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => toggleFollow(author.id)}
                    className="shrink-0 text-xs font-semibold text-sky-600 hover:text-sky-700 dark:text-sky-400"
                  >
                    Seguir
                  </button>
                </>
              )}
            </div>
            {post.location && (
              <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                {post.location}
              </p>
            )}
          </div>
        </div>

        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            aria-label="Mais opções"
            className="flex h-10 w-10 items-center justify-center rounded-full text-zinc-600 transition-colors hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-900"
          >
            <MoreHorizontal className="h-5 w-5" />
          </button>

          {menuOpen && (
            <div
              className="absolute top-11 right-0 z-20 w-48 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-lg dark:border-zinc-800 dark:bg-zinc-900"
              onMouseLeave={() => setMenuOpen(false)}
            >
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(window.location.href).catch(() => {});
                  showToast('Link copiado para a área de transferência');
                  setMenuOpen(false);
                }}
                className="flex w-full items-center gap-2.5 px-4 py-3 text-left text-sm text-zinc-800 hover:bg-zinc-50 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <Link2 className="h-4 w-4" />
                <span>Copiar link</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  toggleSavePost(post.id);
                  setMenuOpen(false);
                }}
                className="flex w-full items-center gap-2.5 px-4 py-3 text-left text-sm text-zinc-800 hover:bg-zinc-50 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <Bookmark className="h-4 w-4" />
                <span>{isSaved ? 'Remover dos salvos' : 'Salvar publicação'}</span>
              </button>
              {isOwn && (
                <button
                  type="button"
                  onClick={() => {
                    deletePost(post.id);
                    setMenuOpen(false);
                  }}
                  className="flex w-full items-center gap-2.5 border-t border-zinc-100 px-4 py-3 text-left text-sm font-medium text-rose-600 hover:bg-rose-50 dark:border-zinc-800 dark:text-rose-400 dark:hover:bg-rose-950/30"
                >
                  <Trash2 className="h-4 w-4" />
                  <span>Excluir</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Media or Text Stage with Double-Tap & Carousel */}
      {isTextPost && textTheme ? (
        <div
          onDoubleClick={handleDoubleTap}
          className="relative px-3 pt-1 pb-2 sm:px-4"
        >
          <div className="overflow-hidden rounded-2xl">
            <SensitiveContentCover
              covered={isCovered}
              revealed={revealedSensitive}
              onReveal={(e) => {
                e.stopPropagation();
                setRevealedSensitive(true);
              }}
              onHide={(e) => {
                e.stopPropagation();
                setRevealedSensitive(false);
              }}
              reason={coverCheck.reason || post.sensitiveReason}
            >
              <div
                className={`relative flex min-h-[210px] select-none flex-col justify-between rounded-2xl p-6 transition-colors ${textTheme.cardClass}`}
              >
                <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider">
                  <span className={textTheme.mutedClass}>{post.category}</span>
                </div>
                <div
                  className={`my-4 whitespace-pre-wrap break-words font-serif text-lg leading-relaxed sm:text-xl ${textTheme.textClass}`}
                >
                  <RichCaption text={post.caption} />
                </div>
                <div className={`text-[11px] ${textTheme.mutedClass}`}>
                  @{author.username}
                </div>
                <AnimatePresence>
                  {showBurst && (
                    <motion.div
                      initial={{ scale: 0.3, opacity: 0 }}
                      animate={{ scale: 1.15, opacity: 1 }}
                      exit={{ scale: 1.4, opacity: 0 }}
                      transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                      className="pointer-events-none absolute inset-0 flex items-center justify-center"
                    >
                      <Heart className="h-24 w-24 fill-rose-500 text-rose-500 drop-shadow-xl" />
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </SensitiveContentCover>
          </div>
        </div>
      ) : (
        <div
          onDoubleClick={handleDoubleTap}
          className={`relative w-full select-none overflow-hidden bg-zinc-100 dark:bg-zinc-900 ${aspectClass}`}
        >
          <SensitiveContentCover
            covered={isCovered}
            revealed={revealedSensitive}
            onReveal={(e) => {
              e.stopPropagation();
              setRevealedSensitive(true);
            }}
            onHide={(e) => {
              e.stopPropagation();
              setRevealedSensitive(false);
            }}
            reason={coverCheck.reason || post.sensitiveReason}
          >
            <div className="relative h-full w-full">
              {isVideoAsset(post.media[slide]) ? (
                <AutoPlayFeedVideo
                  src={post.media[slide]?.url}
                  filterCss={post.media[slide]?.filterCss}
                />
              ) : (
                <MediaImage
                  src={post.media[slide]?.url}
                  alt={post.media[slide]?.alt || post.caption}
                  className="h-full w-full object-cover"
                  fallbackLabel={post.location || author.username}
                />
              )}

              {/* Double-tap Heart Burst */}
              <AnimatePresence>
                {showBurst && (
                  <motion.div
                    initial={{ scale: 0.3, opacity: 0 }}
                    animate={{ scale: 1.15, opacity: 1 }}
                    exit={{ scale: 1.4, opacity: 0 }}
                    transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                    className="pointer-events-none absolute inset-0 flex items-center justify-center"
                  >
                    <Heart className="h-24 w-24 fill-white text-white drop-shadow-xl" />
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Carousel Controls */}
              {post.media.length > 1 && (
                <>
                  {slide > 0 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSlide((s) => s - 1);
                      }}
                      aria-label="Imagem anterior"
                      className="absolute top-1/2 left-3 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm transition-transform hover:scale-105"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                  )}
                  {slide < post.media.length - 1 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSlide((s) => s + 1);
                      }}
                      aria-label="Próxima imagem"
                      className="absolute top-1/2 right-3 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm transition-transform hover:scale-105"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  )}

                  <div className="absolute right-3 top-3 rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-medium text-white tabular-nums backdrop-blur-sm">
                    {slide + 1}/{post.media.length}
                  </div>

                  <div className="absolute right-0 bottom-3 left-0 flex justify-center gap-1.5">
                    {post.media.map((m, idx) => (
                      <button
                        key={m.id}
                        type="button"
                        aria-label={`Ir para imagem ${idx + 1}`}
                        onClick={() => setSlide(idx)}
                        className={`h-1.5 rounded-full transition-all ${
                          idx === slide ? 'w-4 bg-white' : 'w-1.5 bg-white/50'
                        }`}
                      />
                    ))}
                  </div>
                </>
              )}
            </div>
          </SensitiveContentCover>
        </div>
      )}

      {/* Action Bar */}
      <div className="flex items-center justify-between px-3 pt-2.5 pb-1 sm:px-4">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => toggleLikePost(post.id)}
            aria-label={isLiked ? 'Descurtir publicação' : 'Curtir publicação'}
            aria-busy={isLikePending}
            className={`flex h-10 w-10 items-center justify-center rounded-full transition-transform active:scale-90 ${
              isLikePending ? 'scale-105 opacity-80' : ''
            }`}
          >
            <Heart
              className={`h-6 w-6 transition-colors ${
                isLiked
                  ? 'fill-rose-500 text-rose-500'
                  : 'text-zinc-900 hover:text-zinc-600 dark:text-zinc-100 dark:hover:text-zinc-400'
              }`}
              strokeWidth={1.9}
            />
          </button>

          <button
            type="button"
            onClick={() => setSelectedPostId(post.id)}
            aria-label="Ver e adicionar comentários"
            className="flex h-10 w-10 items-center justify-center rounded-full text-zinc-900 transition-transform hover:text-zinc-600 active:scale-90 dark:text-zinc-100 dark:hover:text-zinc-400"
          >
            <MessageCircle className="h-6 w-6" strokeWidth={1.9} />
          </button>

          <button
            type="button"
            onClick={() => setSharePostId(post.id)}
            aria-label="Compartilhar por mensagem"
            className="flex h-10 w-10 items-center justify-center rounded-full text-zinc-900 transition-transform hover:text-zinc-600 active:scale-90 dark:text-zinc-100 dark:hover:text-zinc-400"
          >
            <Send className="h-6 w-6" strokeWidth={1.9} />
          </button>
        </div>

        <button
          type="button"
          onClick={() => toggleSavePost(post.id)}
          aria-label={isSaved ? 'Remover dos salvos' : 'Salvar publicação'}
          className="flex h-10 w-10 items-center justify-center rounded-full text-zinc-900 transition-transform hover:text-zinc-600 active:scale-90 dark:text-zinc-100 dark:hover:text-zinc-400"
        >
          <Bookmark
            className={`h-6 w-6 ${isSaved ? 'fill-zinc-900 dark:fill-zinc-100' : ''}`}
            strokeWidth={1.9}
          />
        </button>
      </div>

      {/* Likes & Caption & Inline Comments */}
      <div className="space-y-1.5 px-3 sm:px-4">
        {post.likes.length > 0 && (
          <div className="text-sm text-zinc-900 dark:text-zinc-100">
            {firstLikedFriend && post.likes.length > 1 ? (
              <p>
                Curtido por{' '}
                <ProfileHoverCard userId={firstLikedFriend.id}>
                  <button
                    type="button"
                    onClick={() => openProfile(firstLikedFriend.id)}
                    className="font-semibold hover:underline"
                  >
                    {firstLikedFriend.username}
                  </button>
                </ProfileHoverCard>{' '}
                e{' '}
                <button
                  type="button"
                  onClick={() => setSelectedPostId(post.id)}
                  className="font-semibold tabular-nums hover:underline"
                >
                  {formatCompactCount(post.likes.length - 1)}{' '}
                  {post.likes.length - 1 === 1 ? 'outra pessoa' : 'outras pessoas'}
                </button>
              </p>
            ) : (
              <p className="font-semibold tabular-nums">
                {formatCompactCount(post.likes.length)}{' '}
                {post.likes.length === 1 ? 'curtida' : 'curtidas'}
              </p>
            )}
          </div>
        )}

        {!isTextPost && post.caption && (
          <div className="text-sm leading-relaxed text-zinc-900 dark:text-zinc-100">
            <ProfileHoverCard userId={author.id}>
              <button
                type="button"
                onClick={() => openProfile(author.id)}
                className="mr-1.5 font-semibold hover:opacity-75"
              >
                {author.username}
              </button>
            </ProfileHoverCard>
            <span className={expandedCaption ? '' : 'line-clamp-2'}>
              <RichCaption text={post.caption} />
            </span>
            {!expandedCaption && post.caption.length > 110 && (
              <button
                type="button"
                onClick={() => setExpandedCaption(true)}
                className="mt-0.5 text-xs font-medium text-zinc-500 hover:text-zinc-800 dark:text-zinc-400"
              >
                mais
              </button>
            )}
          </div>
        )}

        {totalComments > 0 && (
          <button
            type="button"
            onClick={() => setSelectedPostId(post.id)}
            className="block text-sm text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
          >
            Ver {totalComments === 1 ? '1 comentário' : `todos os ${totalComments} comentários`}
          </button>
        )}

        {/* Quick inline comment */}
        <form
          onSubmit={handleSubmitComment}
          className="flex items-center gap-2 pt-1"
        >
          <input
            type="text"
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            placeholder="Adicione um comentário..."
            className="h-9 flex-1 bg-transparent text-sm text-zinc-900 placeholder:text-zinc-400 focus:outline-none dark:text-zinc-100 dark:placeholder:text-zinc-500"
          />
          {commentText.trim().length > 0 && (
            <button
              type="submit"
              className="text-sm font-semibold text-sky-600 hover:text-sky-700 dark:text-sky-400"
            >
              Publicar
            </button>
          )}
        </form>
      </div>
    </article>
  );
}
