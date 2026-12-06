import {
  BadgeCheck,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Eye,
  Heart,
  Loader2,
  MessageCircle,
  Pencil,
  Send,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { isUserEffectivelyOnline, useSocial } from '../context/SocialContext';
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

function DetailVideoPlayer({
  src,
  filterCss,
}: {
  src?: string;
  filterCss?: string;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const resolvedSrc = resolvePlayableMediaUrl(src);
  const [isBuffering, setIsBuffering] = useState(true);
  const [mutedFallback, setMutedFallback] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [retryKey, setRetryKey] = useState(0);
  const stallRecoveryRef = useRef(0);
  const lastTimeRef = useRef(0);

  useEffect(() => {
    setHasError(false);
    setErrorMessage('');
    setIsBuffering(true);
    setMutedFallback(false);
    stallRecoveryRef.current = 0;
    lastTimeRef.current = 0;
  }, [resolvedSrc]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || hasError || !resolvedSrc) return;

    let cancelled = false;
    el.muted = false;

    const p = el.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        if (cancelled) return;
        // Browser blocked unmuted autoplay (common on deep-link visits): mute and play immediately
        el.muted = true;
        setMutedFallback(true);
        el.play().catch(() => {});
      });
    }

    return () => {
      cancelled = true;
    };
  }, [resolvedSrc, hasError, retryKey]);

  useEffect(() => {
    if (hasError || !isBuffering || !resolvedSrc) return;
    const timer = window.setTimeout(() => {
      const el = videoRef.current;
      if (!el || el.paused || el.readyState >= 3) return;
      if (stallRecoveryRef.current < 2) {
        stallRecoveryRef.current += 1;
        const resumeAt = el.currentTime || lastTimeRef.current || 0;
        el.load();
        if (resumeAt > 0.25) {
          el.addEventListener(
            'loadedmetadata',
            () => {
              try {
                el.currentTime = resumeAt;
              } catch {
                // Ignore seek error before metadata settles
              }
            },
            { once: true }
          );
        }
        el.play().catch(() => {});
      }
    }, 7500);
    return () => window.clearTimeout(timer);
  }, [hasError, isBuffering, resolvedSrc, retryKey]);

  if (hasError) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center bg-zinc-950 px-6 text-center text-white">
        <p className="text-sm font-semibold">Não foi possível reproduzir este vídeo</p>
        <p className="mt-1.5 text-xs text-zinc-400">
          {errorMessage || 'O vídeo falhou ao carregar ou o formato não é suportado.'}
        </p>
        <button
          type="button"
          onClick={() => {
            setHasError(false);
            setErrorMessage('');
            setIsBuffering(true);
            stallRecoveryRef.current = 0;
            setRetryKey((k) => k + 1);
          }}
          className="mt-4 rounded-xl bg-white/15 px-4 py-2 text-xs font-semibold text-white hover:bg-white/25"
        >
          Tentar novamente
        </button>
      </div>
    );
  }

  return (
    <div className="relative flex h-full w-full items-center justify-center bg-black">
      <video
        key={`${resolvedSrc}_${retryKey}`}
        ref={videoRef}
        src={resolvedSrc}
        controls
        playsInline
        loop
        preload="auto"
        onLoadStart={() => setIsBuffering(true)}
        onWaiting={() => setIsBuffering(true)}
        onStalled={() => setIsBuffering(true)}
        onCanPlay={() => setIsBuffering(false)}
        onPlaying={() => {
          setIsBuffering(false);
          stallRecoveryRef.current = 0;
        }}
        onPause={() => setIsBuffering(false)}
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          lastTimeRef.current = v.currentTime;
          if (isBuffering && v.readyState >= 3) {
            setIsBuffering(false);
          }
        }}
        onVolumeChange={(e) => {
          if (!e.currentTarget.muted && mutedFallback) {
            setMutedFallback(false);
          }
        }}
        onError={() => {
          setIsBuffering(false);
          setHasError(true);
          diagnoseVideoPlaybackError(resolvedSrc)
            .then((msg) => setErrorMessage(msg))
            .catch(() => {});
        }}
        className="max-h-full w-full object-contain"
        style={{ filter: filterCss || 'none' }}
      />
      {isBuffering && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25">
          <div className="flex items-center gap-2 rounded-full bg-black/70 px-3.5 py-2 text-xs font-medium text-white backdrop-blur-xs">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Carregando vídeo...</span>
          </div>
        </div>
      )}
      {mutedFallback && (
        <button
          type="button"
          onClick={() => {
            const el = videoRef.current;
            if (!el) return;
            el.muted = false;
            setMutedFallback(false);
            el.play().catch(() => {});
          }}
          className="absolute top-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-black/70 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-xs hover:bg-black/85"
        >
          <VolumeX className="h-3.5 w-3.5" />
          <span>Ativar som</span>
        </button>
      )}
    </div>
  );
}

export function PostDetailModal() {
  const {
    selectedPostId,
    setSelectedPostId,
    posts,
    currentUser,
    getUserById,
    toggleLikePost,
    pendingLikePostIds,
    toggleSavePost,
    addComment,
    editComment,
    deleteComment,
    editReply,
    deleteReply,
    toggleLikeComment,
    recordReelView,
    deletePost,
    openProfile,
    setSharePostId,
    isExclusiveAdmin,
    siteMeta,
  } = useSocial();

  const [slide, setSlide] = useState(0);
  const [composerOpen, setComposerOpen] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [replyingTo, setReplyingTo] = useState<{
    id: string;
    username: string;
    userId?: string;
  } | null>(null);
  const [editingTarget, setEditingTarget] = useState<{
    commentId: string;
    replyId?: string;
    text: string;
  } | null>(null);
  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState<{
    commentId: string;
    replyId?: string;
  } | null>(null);
  const [revealedSensitive, setRevealedSensitive] = useState(false);
  const commentInputRef = useRef<HTMLInputElement | null>(null);

  const post = posts.find((p) => p.id === selectedPostId);
  const author = post ? getUserById(post.authorId) : undefined;

  useEffect(() => {
    setSlide(0);
    setCommentText('');
    setReplyingTo(null);
    setEditingTarget(null);
    setConfirmDeleteTarget(null);
    setComposerOpen(false);
    setRevealedSensitive(false);
  }, [selectedPostId]);

  useEffect(() => {
    if (!post?.id || (!post.isReel && post.aspectRatio !== '9:16')) return;
    const timer = window.setTimeout(() => {
      recordReelView(post.id);
    }, 600);
    return () => window.clearTimeout(timer);
  }, [post?.id, post?.isReel, post?.aspectRatio, recordReelView]);

  useEffect(() => {
    if (composerOpen) {
      window.setTimeout(() => commentInputRef.current?.focus(), 40);
    }
  }, [composerOpen, replyingTo]);

  useEffect(() => {
    if (!selectedPostId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedPostId(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedPostId]);

  if (!post || !author) return null;

  const isCurrentUserId = (targetId?: string) =>
    Boolean(targetId && (targetId === currentUser.id || (currentUser.uid && targetId === currentUser.uid)));

  const isLiked = post.likes.includes(currentUser.id);
  const isLikePending = pendingLikePostIds.includes(post.id);
  const isSaved = post.savedBy.includes(currentUser.id);
  const isOwn = post.authorId === currentUser.id;
  const coverCheck = shouldCoverPost(post, siteMeta.contentModeration);
  const isCovered = coverCheck.cover;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentText.trim()) return;
    const ok = addComment(
      post.id,
      commentText,
      replyingTo?.id,
      replyingTo ? { userId: replyingTo.userId, username: replyingTo.username } : undefined
    );
    if (!ok) return;
    setCommentText('');
    if (replyingTo) {
      setComposerOpen(true);
      window.setTimeout(() => commentInputRef.current?.focus(), 30);
    } else {
      setComposerOpen(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-0 backdrop-blur-sm md:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`Publicação de ${author.username}`}
      onClick={() => setSelectedPostId(null)}
    >
      <button
        type="button"
        onClick={() => setSelectedPostId(null)}
        aria-label="Fechar detalhes da publicação"
        className="fixed top-4 right-4 z-50 flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80"
      >
        <X className="h-5 w-5" />
      </button>

      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-5xl flex-col overflow-hidden bg-white dark:bg-zinc-950 md:h-[85vh] md:max-h-[760px] md:flex-row md:rounded-2xl md:border md:border-zinc-200 dark:md:border-zinc-800"
      >
        {/* Left: Media or Text Viewer */}
        {post.postType === 'text' || post.media.length === 0 ? (() => {
          const textTheme = getTextPostTheme(post.textStyle);
          return (
            <div className="relative h-[34vh] max-h-[280px] w-full shrink-0 md:h-full md:max-h-none md:flex-1">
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
                  className={`relative flex h-full w-full flex-col justify-center overflow-y-auto p-6 md:p-10 ${textTheme.cardClass}`}
                >
                  <span className={`mb-3 text-[11px] font-semibold uppercase tracking-wider ${textTheme.mutedClass}`}>
                    {post.category}
                  </span>
                  <div className={`whitespace-pre-wrap break-words font-serif text-xl leading-relaxed md:text-2xl ${textTheme.textClass}`}>
                    <RichCaption text={post.caption} />
                  </div>
                </div>
              </SensitiveContentCover>
            </div>
          );
        })() : (
          <div className="relative flex h-[34vh] max-h-[260px] w-full shrink-0 items-center justify-center bg-black md:h-full md:max-h-none md:flex-1">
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
              <div className="relative flex h-full w-full items-center justify-center bg-black">
                {isVideoAsset(post.media[slide]) ? (
                  <DetailVideoPlayer
                    src={post.media[slide]?.url}
                    filterCss={post.media[slide]?.filterCss}
                  />
                ) : (
                  <MediaImage
                    src={post.media[slide]?.url}
                    alt={post.media[slide]?.alt || post.caption}
                    className="max-h-full w-full object-contain"
                  />
                )}

                {post.media.length > 1 && (
                  <>
                    {slide > 0 && (
                      <button
                        type="button"
                        onClick={() => setSlide((s) => s - 1)}
                        aria-label="Imagem anterior"
                        className="absolute top-1/2 left-3 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-black/60 text-white"
                      >
                        <ChevronLeft className="h-5 w-5" />
                      </button>
                    )}
                    {slide < post.media.length - 1 && (
                      <button
                        type="button"
                        onClick={() => setSlide((s) => s + 1)}
                        aria-label="Próxima imagem"
                        className="absolute top-1/2 right-3 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-black/60 text-white"
                      >
                        <ChevronRight className="h-5 w-5" />
                      </button>
                    )}
                  </>
                )}
              </div>
            </SensitiveContentCover>
          </div>
        )}

        {/* Right: Info & Comments Thread */}
        <div className="flex min-h-0 flex-1 flex-col md:w-[400px] md:flex-none md:border-l md:border-zinc-200 dark:md:border-zinc-800">
          {/* Author Header */}
          <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
            <ProfileHoverCard
              userId={author.id}
              onBeforeNavigate={() => setSelectedPostId(null)}
            >
              <button
                type="button"
                onClick={() => {
                  setSelectedPostId(null);
                  openProfile(author.id);
                }}
                className="flex items-center gap-3 text-left"
              >
                <AvatarRing
                  src={author.avatarUrl}
                  alt={author.username}
                  size="sm"
                  showOnlineIndicator={isUserEffectivelyOnline(author, currentUser.id)}
                />
                <div>
                  <div className="flex items-center gap-1">
                    <span className="text-sm font-semibold text-zinc-950 dark:text-zinc-100">
                      {author.username}
                    </span>
                    {author.verified && <BadgeCheck className="h-4 w-4 text-sky-500" />}
                  </div>
                  {post.location && (
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">{post.location}</p>
                  )}
                </div>
              </button>
            </ProfileHoverCard>

            {isOwn && (
              <button
                type="button"
                onClick={() => deletePost(post.id)}
                aria-label="Excluir publicação"
                className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-500 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/30"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>

          {/* Scrollable Comments */}
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4">
            {/* Caption as top entry */}
            {post.caption && (
              <div className="flex gap-3">
                <AvatarRing src={author.avatarUrl} alt={author.username} size="xs" />
                <div className="flex-1 text-sm leading-relaxed text-zinc-900 dark:text-zinc-100">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedPostId(null);
                      openProfile(author.id);
                    }}
                    className="mr-1.5 font-semibold hover:underline"
                  >
                    {author.username}
                  </button>
                  <RichCaption text={post.caption} />
                  <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                    {formatRelativeTime(post.createdAt)} · {post.category}
                  </p>
                </div>
              </div>
            )}

            {post.comments.length === 0 ? (
              <div className="py-10 text-center">
                <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                  Ainda sem comentários
                </p>
                <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                  Inicie a conversa abaixo.
                </p>
              </div>
            ) : (
              post.comments.map((comment) => {
                const cUser = getUserById(comment.userId);
                if (!cUser) return null;
                const cLiked = comment.likes.includes(currentUser.id);
                const canEditComment = isCurrentUserId(comment.userId);
                const canDeleteComment = canEditComment || isOwn || isExclusiveAdmin;
                const isEditingComment =
                  editingTarget?.commentId === comment.id && !editingTarget.replyId;
                const isConfirmingDeleteComment =
                  confirmDeleteTarget?.commentId === comment.id && !confirmDeleteTarget.replyId;

                return (
                  <div key={comment.id} className="space-y-3">
                    <div className="flex items-start gap-3">
                      <AvatarRing
                        src={cUser.avatarUrl}
                        alt={cUser.username}
                        size="xs"
                        onClick={() => {
                          setSelectedPostId(null);
                          openProfile(cUser.id);
                        }}
                      />
                      <div className="min-w-0 flex-1">
                        {isEditingComment ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              if (!editingTarget?.text.trim()) return;
                              const ok = editComment(post.id, comment.id, editingTarget.text);
                              if (ok) setEditingTarget(null);
                            }}
                            className="space-y-2"
                          >
                            <input
                              type="text"
                              value={editingTarget.text}
                              onChange={(e) =>
                                setEditingTarget((prev) =>
                                  prev ? { ...prev, text: e.target.value } : prev
                                )
                              }
                              autoFocus
                              className="h-9 w-full rounded-lg border border-sky-400 bg-zinc-50 px-2.5 text-sm text-zinc-900 focus:outline-none dark:border-sky-600 dark:bg-zinc-900 dark:text-zinc-100"
                            />
                            <div className="flex items-center gap-2 text-xs">
                              <button
                                type="submit"
                                disabled={!editingTarget.text.trim()}
                                className="rounded-md bg-sky-600 px-2.5 py-1 font-semibold text-white hover:bg-sky-700 disabled:opacity-40"
                              >
                                Salvar
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingTarget(null)}
                                className="rounded-md px-2 py-1 font-medium text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
                              >
                                Cancelar
                              </button>
                            </div>
                          </form>
                        ) : (
                          <>
                            <p className="text-sm leading-snug text-zinc-900 dark:text-zinc-100">
                              <ProfileHoverCard
                                userId={cUser.id}
                                onBeforeNavigate={() => setSelectedPostId(null)}
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedPostId(null);
                                    openProfile(cUser.id);
                                  }}
                                  className="mr-1.5 font-semibold hover:underline"
                                >
                                  {cUser.username}
                                </button>
                              </ProfileHoverCard>
                              <RichCaption text={comment.text} />
                            </p>
                            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500 dark:text-zinc-400">
                              <span>{formatRelativeTime(comment.createdAt)}</span>
                              {comment.editedAt && (
                                <span className="text-[11px] text-zinc-400 dark:text-zinc-500">
                                  (editado)
                                </span>
                              )}
                              {comment.likes.length > 0 && (
                                <span className="tabular-nums">
                                  {comment.likes.length}{' '}
                                  {comment.likes.length === 1 ? 'curtida' : 'curtidas'}
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setReplyingTo({
                                    id: comment.id,
                                    username: cUser.username,
                                    userId: cUser.id,
                                  });
                                  setComposerOpen(true);
                                }}
                                className="font-semibold hover:text-zinc-800 dark:hover:text-zinc-200"
                              >
                                Responder
                              </button>
                              {canEditComment && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setConfirmDeleteTarget(null);
                                    setEditingTarget({
                                      commentId: comment.id,
                                      text: comment.text,
                                    });
                                  }}
                                  className="inline-flex items-center gap-1 font-semibold hover:text-zinc-800 dark:hover:text-zinc-200"
                                >
                                  <Pencil className="h-3 w-3" />
                                  <span>Editar</span>
                                </button>
                              )}
                              {canDeleteComment &&
                                (isConfirmingDeleteComment ? (
                                  <span className="inline-flex items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        deleteComment(post.id, comment.id);
                                        setConfirmDeleteTarget(null);
                                      }}
                                      className="font-semibold text-rose-600 hover:underline dark:text-rose-400"
                                    >
                                      Confirmar exclusão
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteTarget(null)}
                                      className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                                    >
                                      Cancelar
                                    </button>
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setConfirmDeleteTarget({ commentId: comment.id })
                                    }
                                    className="inline-flex items-center gap-1 font-semibold text-rose-500 hover:text-rose-600"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                    <span>Excluir</span>
                                  </button>
                                ))}
                            </div>
                          </>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleLikeComment(post.id, comment.id)}
                        aria-label="Curtir comentário"
                        className="mt-1 flex h-7 w-7 items-center justify-center text-zinc-400 hover:text-rose-500"
                      >
                        <Heart
                          className={`h-3.5 w-3.5 ${
                            cLiked ? 'fill-rose-500 text-rose-500' : ''
                          }`}
                        />
                      </button>
                    </div>

                    {/* Nested replies */}
                    {comment.replies.length > 0 && (
                      <div className="ml-10 space-y-2.5 border-l border-zinc-200 pl-3 dark:border-zinc-800">
                        {comment.replies.map((rep) => {
                          const rUser = getUserById(rep.userId);
                          if (!rUser) return null;
                          const canEditReply = isCurrentUserId(rep.userId);
                          const canDeleteReply = canEditReply || isOwn || isExclusiveAdmin;
                          const isEditingReply =
                            editingTarget?.commentId === comment.id &&
                            editingTarget.replyId === rep.id;
                          const isConfirmingDeleteReply =
                            confirmDeleteTarget?.commentId === comment.id &&
                            confirmDeleteTarget.replyId === rep.id;

                          return (
                            <div key={rep.id} className="flex items-start gap-2.5">
                              <AvatarRing
                                src={rUser.avatarUrl}
                                alt={rUser.username}
                                size="xs"
                                onClick={() => {
                                  setSelectedPostId(null);
                                  openProfile(rUser.id);
                                }}
                              />
                              <div className="min-w-0 flex-1">
                                {rep.replyToUsername && (
                                  <p className="mb-0.5 text-[11px] font-medium text-sky-600 dark:text-sky-400">
                                    em resposta a @{rep.replyToUsername}
                                  </p>
                                )}
                                {isEditingReply ? (
                                  <form
                                    onSubmit={(e) => {
                                      e.preventDefault();
                                      if (!editingTarget?.text.trim()) return;
                                      const ok = editReply(
                                        post.id,
                                        comment.id,
                                        rep.id,
                                        editingTarget.text
                                      );
                                      if (ok) setEditingTarget(null);
                                    }}
                                    className="space-y-1.5"
                                  >
                                    <input
                                      type="text"
                                      value={editingTarget.text}
                                      onChange={(e) =>
                                        setEditingTarget((prev) =>
                                          prev ? { ...prev, text: e.target.value } : prev
                                        )
                                      }
                                      autoFocus
                                      className="h-8 w-full rounded-lg border border-sky-400 bg-zinc-50 px-2.5 text-sm text-zinc-900 focus:outline-none dark:border-sky-600 dark:bg-zinc-900 dark:text-zinc-100"
                                    />
                                    <div className="flex items-center gap-2 text-xs">
                                      <button
                                        type="submit"
                                        disabled={!editingTarget.text.trim()}
                                        className="rounded-md bg-sky-600 px-2 py-0.5 font-semibold text-white hover:bg-sky-700 disabled:opacity-40"
                                      >
                                        Salvar
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setEditingTarget(null)}
                                        className="px-2 py-0.5 font-medium text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
                                      >
                                        Cancelar
                                      </button>
                                    </div>
                                  </form>
                                ) : (
                                  <>
                                    <p className="text-sm leading-snug text-zinc-900 dark:text-zinc-100">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setSelectedPostId(null);
                                          openProfile(rUser.id);
                                        }}
                                        className="mr-1.5 font-semibold hover:underline"
                                      >
                                        {rUser.username}
                                      </button>
                                      <RichCaption text={rep.text} />
                                    </p>
                                    <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500 dark:text-zinc-400">
                                      <span>{formatRelativeTime(rep.createdAt)}</span>
                                      {rep.editedAt && (
                                        <span className="text-[11px] text-zinc-400 dark:text-zinc-500">
                                          (editado)
                                        </span>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setReplyingTo({
                                            id: comment.id,
                                            username: rUser.username,
                                            userId: rUser.id,
                                          });
                                          setComposerOpen(true);
                                        }}
                                        className="font-semibold hover:text-zinc-800 dark:hover:text-zinc-200"
                                      >
                                        Responder
                                      </button>
                                      {canEditReply && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setConfirmDeleteTarget(null);
                                            setEditingTarget({
                                              commentId: comment.id,
                                              replyId: rep.id,
                                              text: rep.text,
                                            });
                                          }}
                                          className="inline-flex items-center gap-1 font-semibold hover:text-zinc-800 dark:hover:text-zinc-200"
                                        >
                                          <Pencil className="h-3 w-3" />
                                          <span>Editar</span>
                                        </button>
                                      )}
                                      {canDeleteReply &&
                                        (isConfirmingDeleteReply ? (
                                          <span className="inline-flex items-center gap-2">
                                            <button
                                              type="button"
                                              onClick={() => {
                                                deleteReply(post.id, comment.id, rep.id);
                                                setConfirmDeleteTarget(null);
                                              }}
                                              className="font-semibold text-rose-600 hover:underline dark:text-rose-400"
                                            >
                                              Confirmar exclusão
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => setConfirmDeleteTarget(null)}
                                              className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                                            >
                                              Cancelar
                                            </button>
                                          </span>
                                        ) : (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setConfirmDeleteTarget({
                                                commentId: comment.id,
                                                replyId: rep.id,
                                              })
                                            }
                                            className="inline-flex items-center gap-1 font-semibold text-rose-500 hover:text-rose-600"
                                          >
                                            <Trash2 className="h-3 w-3" />
                                            <span>Excluir</span>
                                          </button>
                                        ))}
                                    </div>
                                  </>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Actions & Collapsible Composer */}
          <div className="shrink-0 border-t border-zinc-200 px-4 py-3 dark:border-zinc-800">
            <div className="flex items-center justify-between pb-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => toggleLikePost(post.id)}
                  aria-label="Curtir"
                  aria-busy={isLikePending}
                  className={`flex h-9 w-9 items-center justify-center rounded-full transition-transform hover:bg-zinc-100 active:scale-90 dark:hover:bg-zinc-900 ${
                    isLikePending ? 'scale-105 opacity-80' : ''
                  }`}
                >
                  <Heart
                    className={`h-5 w-5 ${
                      isLiked ? 'fill-rose-500 text-rose-500' : 'text-zinc-900 dark:text-zinc-100'
                    }`}
                  />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setReplyingTo(null);
                    setComposerOpen((o) => !o);
                  }}
                  aria-label="Comentar"
                  className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-900 hover:bg-zinc-100 dark:text-zinc-100 dark:hover:bg-zinc-900"
                >
                  <MessageCircle className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={() => setSharePostId(post.id)}
                  aria-label="Compartilhar"
                  className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-900 hover:bg-zinc-100 dark:text-zinc-100 dark:hover:bg-zinc-900"
                >
                  <Send className="h-5 w-5" />
                </button>
              </div>
              <button
                type="button"
                onClick={() => toggleSavePost(post.id)}
                aria-label="Salvar"
                className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-900 hover:bg-zinc-100 dark:text-zinc-100 dark:hover:bg-zinc-900"
              >
                <Bookmark
                  className={`h-5 w-5 ${isSaved ? 'fill-zinc-900 dark:fill-zinc-100' : ''}`}
                />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pb-2 text-xs font-semibold text-zinc-900 tabular-nums dark:text-zinc-100">
              <span>
                {formatCompactCount(post.likes.length)}{' '}
                {post.likes.length === 1 ? 'curtida' : 'curtidas'}
              </span>
              {(post.isReel || post.aspectRatio === '9:16') && (
                <>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1 text-zinc-600 dark:text-zinc-300">
                    <Eye className="h-3.5 w-3.5" />
                    {formatCompactCount((post.views || []).length)}{' '}
                    {(post.views || []).length === 1 ? 'visualização' : 'visualizações'}
                  </span>
                </>
              )}
              <span>·</span>
              <span>{formatRelativeTime(post.createdAt)}</span>
            </div>

            {composerOpen ? (
              <div className="space-y-2">
                {replyingTo && (
                  <div className="flex items-center justify-between rounded-lg bg-zinc-100 px-3 py-1.5 text-xs text-zinc-700 dark:bg-zinc-900 dark:text-zinc-300">
                    <span className="truncate">
                      Respondendo na conversa com <strong>@{replyingTo.username}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => setReplyingTo(null)}
                      className="shrink-0 font-semibold text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
                    >
                      Sair da conversa
                    </button>
                  </div>
                )}

                <form onSubmit={handleSubmit} className="flex items-center gap-2">
                  <input
                    ref={commentInputRef}
                    type="text"
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                    placeholder={
                      replyingTo
                        ? `Responder para @${replyingTo.username}...`
                        : 'Adicione um comentário...'
                    }
                    className="h-10 flex-1 rounded-lg border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-400 focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                  />
                  <button
                    type="submit"
                    disabled={!commentText.trim()}
                    className="h-10 rounded-lg bg-zinc-900 px-3.5 text-sm font-semibold text-white transition-colors hover:bg-zinc-800 disabled:opacity-40 dark:bg-white dark:text-zinc-950"
                  >
                    Enviar
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setComposerOpen(false);
                      setReplyingTo(null);
                    }}
                    aria-label="Ocultar caixa de comentário"
                    className="flex h-10 w-9 items-center justify-center rounded-lg border border-zinc-200 text-zinc-500 hover:text-zinc-900 dark:border-zinc-800 dark:hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </form>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setComposerOpen(true)}
                className="flex h-9 w-full items-center justify-between rounded-lg border border-zinc-200 bg-zinc-50 px-3 text-xs font-medium text-zinc-500 hover:border-zinc-300 hover:text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
              >
                <span>Escrever um comentário...</span>
                <span className="font-semibold text-sky-600 dark:text-sky-400">
                  Comentar
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
