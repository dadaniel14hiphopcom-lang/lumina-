import {
  ArrowLeft,
  BadgeCheck,
  Bookmark,
  Compass,
  Eye,
  Heart,
  Loader2,
  MapPin,
  MessageCircle,
  Music2,
  Navigation as NavigationIcon,
  Pencil,
  Play,
  Send,
  Sparkles,
  Trash2,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isUserEffectivelyOnline, useSocial } from '../context/SocialContext';
import { Post } from '../types';
import { shouldCoverPost } from '../utils/contentModeration';
import {
  diagnoseVideoPlaybackError,
  isVideoAsset,
  resolvePlayableMediaUrl,
} from '../utils/media';
import {
  findNearbyUsersForReels,
  formatDistanceLabel,
  GeoCoords,
  haversineDistanceKm,
  loadStoredViewerGeo,
  normalizeTextToken,
  rankPostsForUser,
  saveStoredViewerGeo,
} from '../utils/recommendations';
import { formatCompactCount, formatRelativeTime } from '../utils/time';
import { AvatarRing } from './AvatarRing';
import { MediaImage } from './MediaImage';
import { ProfileHoverCard } from './ProfileHoverCard';
import { RichCaption } from './RichCaption';
import { SensitiveContentCover } from './SensitiveContentCover';

type ReelsFeedTab = 'nearby' | 'following' | 'foryou';

function ReelVideoFrame({
  src,
  muted,
  active,
  shouldPreload,
  paused,
  filterCss,
  onFallbackMute,
  onDeleteBroken,
}: {
  src: string;
  muted: boolean;
  active: boolean;
  shouldPreload: boolean;
  paused: boolean;
  filterCss?: string;
  onFallbackMute: () => void;
  onDeleteBroken?: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const resolvedSrc = resolvePlayableMediaUrl(src);
  const [progress, setProgress] = useState(0);
  const [isBuffering, setIsBuffering] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [retryKey, setRetryKey] = useState(0);
  const stallRecoveryAttemptsRef = useRef(0);
  const lastProgressTimeRef = useRef(0);

  const shouldAttachSource = active || shouldPreload;

  useEffect(() => {
    setHasError(false);
    setErrorMessage('');
    setProgress(0);
    setIsBuffering(false);
    stallRecoveryAttemptsRef.current = 0;
  }, [resolvedSrc]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.muted = muted;
  }, [muted, retryKey]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || hasError || !shouldAttachSource) return;

    if (!active || paused) {
      el.pause();
      setIsBuffering(false);
      return;
    }

    if (el.readyState < 3) {
      setIsBuffering(true);
    }

    const playPromise = el.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        if (!el.muted) {
          el.muted = true;
          onFallbackMute();
          el.play().catch(() => {});
        }
      });
    }
  }, [active, paused, resolvedSrc, hasError, retryKey, onFallbackMute, shouldAttachSource]);

  useEffect(() => {
    if (!active || paused || hasError || !isBuffering || !shouldAttachSource) return;
    const timer = window.setTimeout(() => {
      const el = videoRef.current;
      if (!el || el.paused || el.readyState >= 3) return;
      if (stallRecoveryAttemptsRef.current < 2) {
        stallRecoveryAttemptsRef.current += 1;
        const resumeAt = el.currentTime || lastProgressTimeRef.current || 0;
        el.load();
        if (resumeAt > 0.25) {
          const restoreTime = () => {
            try {
              el.currentTime = resumeAt;
            } catch {
              // Ignore seek errors before metadata settles
            }
          };
          el.addEventListener('loadedmetadata', restoreTime, { once: true });
        }
        el.play().catch(() => {});
      }
    }, 7500);
    return () => window.clearTimeout(timer);
  }, [active, paused, hasError, isBuffering, shouldAttachSource, retryKey]);

  if (hasError) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center bg-zinc-950 px-6 text-center text-white">
        <p className="text-sm font-semibold">Não foi possível reproduzir este vídeo</p>
        <p className="mt-1.5 text-xs text-zinc-400">
          {errorMessage ||
            (resolvedSrc.startsWith('blob:')
              ? 'Este vídeo antigo expirou porque foi salvo apenas na sessão local.'
              : 'O codec do vídeo não é compatível com este navegador ou a mídia falhou ao carregar.')}
        </p>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setHasError(false);
              setErrorMessage('');
              stallRecoveryAttemptsRef.current = 0;
              setRetryKey((k) => k + 1);
            }}
            className="rounded-xl bg-white/15 px-4 py-2 text-xs font-semibold text-white hover:bg-white/25"
          >
            Tentar novamente
          </button>
          {onDeleteBroken && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDeleteBroken();
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600/85 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-600"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Excluir Reel</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <>
      <video
        key={`${resolvedSrc}_${retryKey}`}
        ref={videoRef}
        src={shouldAttachSource ? resolvedSrc : undefined}
        autoPlay={active && !paused}
        loop
        muted={muted}
        playsInline
        preload={active ? 'auto' : shouldPreload ? 'metadata' : 'none'}
        onLoadStart={() => {
          if (active && !paused) setIsBuffering(true);
        }}
        onWaiting={() => {
          if (active && !paused) setIsBuffering(true);
        }}
        onStalled={() => {
          if (active && !paused) setIsBuffering(true);
        }}
        onCanPlay={() => setIsBuffering(false)}
        onPlaying={() => {
          setIsBuffering(false);
          stallRecoveryAttemptsRef.current = 0;
        }}
        onPause={() => setIsBuffering(false)}
        onError={() => {
          if (!shouldAttachSource) return;
          setIsBuffering(false);
          setHasError(true);
          diagnoseVideoPlaybackError(resolvedSrc)
            .then((msg) => setErrorMessage(msg))
            .catch(() => {});
        }}
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          lastProgressTimeRef.current = v.currentTime;
          if (isBuffering && v.readyState >= 3) {
            setIsBuffering(false);
          }
          if (v.duration > 0) {
            setProgress((v.currentTime / v.duration) * 100);
          }
        }}
        className="h-full w-full object-cover"
        style={{ filter: filterCss || 'none' }}
      />
      {active && !paused && isBuffering && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-black/20">
          <div className="flex items-center gap-2 rounded-full bg-black/65 px-3.5 py-2 text-xs font-medium text-white backdrop-blur-xs">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Carregando vídeo...</span>
          </div>
        </div>
      )}
      <div className="pointer-events-none absolute right-0 bottom-0 left-0 z-10 h-0.5 bg-white/20">
        <div
          className="h-full bg-white transition-[width] duration-150"
          style={{ width: `${progress}%` }}
        />
      </div>
    </>
  );
}

function ReelCommentsContent({
  reel,
  onClose,
}: {
  reel: Post;
  onClose: () => void;
}) {
  const {
    currentUser,
    getUserById,
    addComment,
    editComment,
    deleteComment,
    editReply,
    deleteReply,
    toggleLikeComment,
    openProfile,
    isExclusiveAdmin,
  } = useSocial();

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
  const inputRef = useRef<HTMLInputElement | null>(null);

  const author = getUserById(reel.authorId);
  const isPostOwner =
    reel.authorId === currentUser.id ||
    Boolean(currentUser.uid && reel.authorUid === currentUser.uid);
  const isCurrentUserId = (targetId?: string) =>
    Boolean(
      targetId &&
        (targetId === currentUser.id || (currentUser.uid && targetId === currentUser.uid))
    );
  const totalComments =
    reel.comments.length +
    reel.comments.reduce((acc, c) => acc + c.replies.length, 0);

  useEffect(() => {
    setReplyingTo(null);
    setEditingTarget(null);
    setConfirmDeleteTarget(null);
  }, [reel.id]);

  useEffect(() => {
    if (replyingTo) {
      window.setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [replyingTo]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentText.trim()) return;
    const ok = addComment(
      reel.id,
      commentText,
      replyingTo?.id,
      replyingTo ? { userId: replyingTo.userId, username: replyingTo.username } : undefined
    );
    if (!ok) return;
    setCommentText('');
    setReplyingTo(null);
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-white dark:bg-zinc-950">
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between border-b border-zinc-200 px-4 py-3.5 dark:border-zinc-800">
        <div className="flex items-center gap-2">
          <MessageCircle className="h-4 w-4 text-zinc-600 dark:text-zinc-400" />
          <h3 className="text-sm font-bold text-zinc-950 dark:text-white">
            Comentários
          </h3>
          <span className="text-xs font-medium text-zinc-500 tabular-nums dark:text-zinc-400">
            ({formatCompactCount(totalComments)})
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar comentários"
          className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-900"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Scrollable Comments List */}
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4">
        {author && reel.caption && (
          <div className="flex gap-3 border-b border-zinc-100 pb-3.5 dark:border-zinc-800/80">
            <AvatarRing src={author.avatarUrl} alt={author.username} size="xs" />
            <div className="min-w-0 flex-1 text-xs leading-relaxed text-zinc-800 dark:text-zinc-200">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  openProfile(author.id);
                }}
                className="mr-1.5 font-semibold text-zinc-950 hover:underline dark:text-white"
              >
                {author.username}
              </button>
              <RichCaption text={reel.caption} />
              <p className="mt-1 text-[11px] text-zinc-400">
                {formatRelativeTime(reel.createdAt)}
              </p>
            </div>
          </div>
        )}

        {reel.comments.length === 0 ? (
          <div className="py-12 text-center">
            <p className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">
              Nenhum comentário ainda
            </p>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Escreva abaixo para iniciar a conversa neste Reel.
            </p>
          </div>
        ) : (
          reel.comments.map((comment) => {
            const cUser = getUserById(comment.userId);
            if (!cUser) return null;
            const cLiked = comment.likes.includes(currentUser.id);
            const canEditComment = isCurrentUserId(comment.userId);
            const canDeleteComment = canEditComment || isPostOwner || isExclusiveAdmin;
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
                      onClose();
                      openProfile(cUser.id);
                    }}
                  />
                  <div className="min-w-0 flex-1">
                    {isEditingComment ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (!editingTarget?.text.trim()) return;
                          const ok = editComment(reel.id, comment.id, editingTarget.text);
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
                          <ProfileHoverCard userId={cUser.id} onBeforeNavigate={onClose}>
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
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
                            onClick={() =>
                              setReplyingTo({
                                id: comment.id,
                                username: cUser.username,
                                userId: cUser.id,
                              })
                            }
                            className="font-semibold hover:text-zinc-900 dark:hover:text-zinc-200"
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
                              className="inline-flex items-center gap-1 font-semibold hover:text-zinc-900 dark:hover:text-zinc-200"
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
                                    deleteComment(reel.id, comment.id);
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
                    onClick={() => toggleLikeComment(reel.id, comment.id)}
                    aria-label="Curtir comentário"
                    className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center text-zinc-400 hover:text-rose-500"
                  >
                    <Heart
                      className={`h-3.5 w-3.5 ${
                        cLiked ? 'fill-rose-500 text-rose-500' : ''
                      }`}
                    />
                  </button>
                </div>

                {comment.replies.length > 0 && (
                  <div className="ml-9 space-y-2.5 border-l border-zinc-200 pl-3 dark:border-zinc-800">
                    {comment.replies.map((rep) => {
                      const rUser = getUserById(rep.userId);
                      if (!rUser) return null;
                      const canEditReply = isCurrentUserId(rep.userId);
                      const canDeleteReply = canEditReply || isPostOwner || isExclusiveAdmin;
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
                              onClose();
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
                                    reel.id,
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
                                      onClose();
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
                                    onClick={() =>
                                      setReplyingTo({
                                        id: comment.id,
                                        username: rUser.username,
                                        userId: rUser.id,
                                      })
                                    }
                                    className="font-semibold hover:text-zinc-900 dark:hover:text-zinc-200"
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
                                      className="inline-flex items-center gap-1 font-semibold hover:text-zinc-900 dark:hover:text-zinc-200"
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
                                            deleteReply(reel.id, comment.id, rep.id);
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

      {/* Single Direct Footer Composer — always ready, no double-box toggle */}
      <div className="shrink-0 space-y-2 border-t border-zinc-200 bg-zinc-50/90 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] dark:border-zinc-800 dark:bg-zinc-900/70">
        {replyingTo && (
          <div className="flex items-center justify-between rounded-lg bg-zinc-200/70 px-3 py-1 text-xs text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
            <span className="truncate">
              Respondendo a <strong>@{replyingTo.username}</strong>
            </span>
            <button
              type="button"
              onClick={() => setReplyingTo(null)}
              className="shrink-0 font-semibold hover:underline"
            >
              Cancelar
            </button>
          </div>
        )}
        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <input
            ref={inputRef}
            type="text"
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            placeholder={
              replyingTo
                ? `Responder para @${replyingTo.username}...`
                : 'Escrever um comentário...'
            }
            className="h-10 min-w-0 flex-1 rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-400 focus:outline-none dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100"
          />
          <button
            type="submit"
            disabled={!commentText.trim()}
            className="h-10 shrink-0 rounded-xl bg-sky-600 px-3.5 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-40"
          >
            Enviar
          </button>
        </form>
      </div>
    </div>
  );
}

export function ReelsView() {
  const {
    posts,
    users,
    allUsers,
    currentUser,
    getUserById,
    toggleLikePost,
    pendingLikePostIds,
    toggleSavePost,
    toggleFollow,
    recordReelView,
    deletePost,
    setSharePostId,
    openProfile,
    setActiveNav,
    updateProfile,
    isAuthenticated,
    showToast,
    siteMeta,
  } = useSocial();

  const [reelTab, setReelTab] = useState<ReelsFeedTab>('foryou');
  const [viewerGeo, setViewerGeo] = useState<GeoCoords | null>(() => {
    const stored = loadStoredViewerGeo();
    if (stored) return stored;
    if (
      typeof currentUser.latitude === 'number' &&
      typeof currentUser.longitude === 'number'
    ) {
      return {
        latitude: currentUser.latitude,
        longitude: currentUser.longitude,
        cityLabel: currentUser.location,
      };
    }
    return null;
  });
  const [locatingGeo, setLocatingGeo] = useState(false);
  const autoRequestedGeoRef = useRef(false);

  const [muted, setMuted] = useState(true);
  const handleFallbackMute = useCallback(() => setMuted(true), []);
  const [pausedMap, setPausedMap] = useState<Record<string, boolean>>({});
  const [revealedReels, setRevealedReels] = useState<Record<string, boolean>>({});
  const [commentsReelId, setCommentsReelId] = useState<string | null>(null);
  const [forYouOrderIds, setForYouOrderIds] = useState<string[] | null>(null);

  const allReels = useMemo(
    () =>
      posts.filter(
        (p) =>
          p.postType !== 'text' &&
          p.media.length > 0 &&
          (p.isReel || p.aspectRatio === '9:16' || p.aspectRatio === '4:5')
      ),
    [posts]
  );

  const userPool = useMemo(() => {
    const map = new Map<string, typeof currentUser>();
    for (const u of [...users, ...allUsers]) {
      if (!u.restricted) map.set(u.id, u);
    }
    return Array.from(map.values());
  }, [users, allUsers]);

  const requestDeviceLocation = useCallback(
    (silent = false) => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        if (!silent) showToast('Seu navegador não suporta geolocalização.');
        return;
      }
      setLocatingGeo(true);
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          const { latitude, longitude } = pos.coords;
          let cityLabel = currentUser.location || viewerGeo?.cityLabel;
          try {
            const res = await fetch(
              `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
                latitude
              )}&lon=${encodeURIComponent(longitude)}&accept-language=pt-BR`
            );
            if (res.ok) {
              const data = (await res.json()) as {
                address?: {
                  city?: string;
                  town?: string;
                  village?: string;
                  municipality?: string;
                  state?: string;
                };
              };
              const city =
                data.address?.city ||
                data.address?.town ||
                data.address?.village ||
                data.address?.municipality;
              const state = data.address?.state;
              if (city && state) cityLabel = `${city}, ${state}`;
              else if (city) cityLabel = city;
            }
          } catch {
            // Keep existing label if reverse geocoding fails
          }

          const nextGeo: GeoCoords = {
            latitude,
            longitude,
            cityLabel,
            updatedAt: Date.now(),
          };
          setViewerGeo(nextGeo);
          saveStoredViewerGeo(nextGeo);
          if (isAuthenticated) {
            updateProfile({
              latitude,
              longitude,
              ...(cityLabel && !currentUser.location ? { location: cityLabel } : {}),
            });
          }
          setLocatingGeo(false);
          if (!silent) showToast('Localização atualizada para Reels por perto.');
        },
        () => {
          setLocatingGeo(false);
          if (!silent) {
            showToast('Permita o acesso à localização para ver pessoas próximas.');
          }
        },
        { enableHighAccuracy: false, timeout: 8000 }
      );
    },
    [currentUser.location, viewerGeo?.cityLabel, isAuthenticated, updateProfile, showToast]
  );

  // Gently auto-detect location once when switching to "Por perto" if not set yet
  useEffect(() => {
    if (reelTab === 'nearby' && !viewerGeo && !autoRequestedGeoRef.current) {
      autoRequestedGeoRef.current = true;
      requestDeviceLocation(true);
    }
  }, [reelTab, viewerGeo, requestDeviceLocation]);

  // Snapshot "Pra você" order when entering tab or when new Reels are published so liking doesn't jump mid-scroll
  const refreshForYouRanking = useCallback(() => {
    const { rankedPosts } = rankPostsForUser(allReels, posts, currentUser, userPool);
    setForYouOrderIds(rankedPosts.map((r) => r.id));
  }, [allReels, posts, currentUser, userPool]);

  useEffect(() => {
    if (reelTab === 'foryou') {
      refreshForYouRanking();
    }
  }, [reelTab, allReels.length]);

  const forYouInterestProfile = useMemo(
    () => rankPostsForUser(allReels, posts, currentUser, userPool).profile,
    [allReels, posts, currentUser, userPool]
  );

  const nearbyUsers = useMemo(
    () =>
      findNearbyUsersForReels({
        users: userPool,
        reels: allReels,
        currentUser,
        viewerGeo,
      }),
    [userPool, allReels, currentUser, viewerGeo]
  );

  const reels = useMemo(() => {
    const myIds = new Set([currentUser.id, currentUser.uid || ''].filter(Boolean));
    const followingSet = new Set(currentUser.following);

    if (reelTab === 'following') {
      return allReels.filter(
        (r) =>
          myIds.has(r.authorId) ||
          followingSet.has(r.authorId) ||
          (r.authorUid ? followingSet.has(r.authorUid) : false)
      );
    }

    if (reelTab === 'nearby') {
      const viewerCityNorm = normalizeTextToken(
        viewerGeo?.cityLabel || currentUser.location || ''
      );
      const scored = allReels.map((r) => {
        const author = getUserById(r.authorId);
        const rLat =
          typeof r.latitude === 'number'
            ? r.latitude
            : typeof author?.latitude === 'number'
            ? author.latitude
            : undefined;
        const rLng =
          typeof r.longitude === 'number'
            ? r.longitude
            : typeof author?.longitude === 'number'
            ? author.longitude
            : undefined;
        let distanceKm: number | null = null;
        if (viewerGeo && typeof rLat === 'number' && typeof rLng === 'number') {
          distanceKm = haversineDistanceKm(
            viewerGeo.latitude,
            viewerGeo.longitude,
            rLat,
            rLng
          );
        }
        const locNorm = normalizeTextToken(r.location || author?.location || '');
        const cityMatch = Boolean(
          viewerCityNorm &&
            locNorm &&
            (locNorm.includes(viewerCityNorm) || viewerCityNorm.includes(locNorm))
        );
        return {
          reel: r,
          distanceKm,
          cityMatch,
          hasAnyLocation: Boolean(locNorm || distanceKm !== null),
        };
      });

      scored.sort((a, b) => {
        if (a.distanceKm !== null && b.distanceKm !== null) {
          return a.distanceKm - b.distanceKm;
        }
        if (a.distanceKm !== null) return -1;
        if (b.distanceKm !== null) return 1;
        if (a.cityMatch !== b.cityMatch) return a.cityMatch ? -1 : 1;
        if (a.hasAnyLocation !== b.hasAnyLocation) return a.hasAnyLocation ? -1 : 1;
        return b.reel.createdAt - a.reel.createdAt;
      });
      return scored.map((s) => s.reel);
    }

    // 'foryou' — use stable snapshot order while preserving any newly added Reels
    if (forYouOrderIds && forYouOrderIds.length > 0) {
      const byId = new Map(allReels.map((r) => [r.id, r]));
      const ordered: Post[] = [];
      const seen = new Set<string>();
      for (const id of forYouOrderIds) {
        const item = byId.get(id);
        if (item) {
          ordered.push(item);
          seen.add(id);
        }
      }
      for (const item of allReels) {
        if (!seen.has(item.id)) ordered.unshift(item);
      }
      return ordered;
    }

    return rankPostsForUser(allReels, posts, currentUser, userPool).rankedPosts;
  }, [
    reelTab,
    allReels,
    posts,
    currentUser,
    userPool,
    viewerGeo,
    getUserById,
    forYouOrderIds,
  ]);

  const [activeReelId, setActiveReelId] = useState<string | null>(
    () => reels[0]?.id || null
  );

  const activeReelIndex = useMemo(() => {
    const idx = activeReelId ? reels.findIndex((r) => r.id === activeReelId) : 0;
    return idx >= 0 ? idx : 0;
  }, [reels, activeReelId]);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const sectionRefs = useRef<Map<string, HTMLElement>>(new Map());
  const ratioMapRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    if (reels.length === 0) {
      setActiveReelId(null);
      return;
    }
    if (!activeReelId || !reels.some((r) => r.id === activeReelId)) {
      setActiveReelId(reels[0].id);
    }
  }, [reels, activeReelId]);

  // Reset scroll to top when switching discovery tab
  useEffect(() => {
    ratioMapRef.current.clear();
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTo({ top: 0, behavior: 'auto' });
    }
    if (reels[0]) {
      setActiveReelId(reels[0].id);
    }
  }, [reelTab]);

  // Auto-play the Reel visible in the full-screen scroll container
  useEffect(() => {
    if (reels.length === 0 || typeof IntersectionObserver === 'undefined') return;
    const rootEl = scrollContainerRef.current;

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          const id = entry.target.getAttribute('data-reel-id');
          if (!id) return;
          ratioMapRef.current.set(id, entry.isIntersecting ? entry.intersectionRatio : 0);
        });

        let bestId: string | null = null;
        let bestRatio = 0.45;
        ratioMapRef.current.forEach((ratio, id) => {
          if (ratio > bestRatio) {
            bestRatio = ratio;
            bestId = id;
          }
        });

        if (bestId) {
          setActiveReelId(bestId);
        }
      },
      {
        root: rootEl,
        threshold: [0, 0.25, 0.5, 0.75, 0.95],
      }
    );

    sectionRefs.current.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [reels]);

  useEffect(() => {
    if (!activeReelId) return;
    const timer = window.setTimeout(() => {
      recordReelView(activeReelId);
    }, 600);
    return () => window.clearTimeout(timer);
  }, [activeReelId, recordReelView]);

  // Close comment panel with Escape
  useEffect(() => {
    if (!commentsReelId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCommentsReelId(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [commentsReelId]);

  const scrollToReel = useCallback((reelId: string) => {
    setActiveReelId(reelId);
    const el = sectionRefs.current.get(reelId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  const commentsReel = commentsReelId
    ? allReels.find((r) => r.id === commentsReelId) || null
    : null;

  return (
    <div className="fixed inset-0 z-40 flex h-[100dvh] bg-black text-white lg:left-20 lg:z-30 xl:left-64">
      {/* Main Full-Screen Reels Viewport Stage */}
      <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden bg-black">
        {/* Top Overlay Header: Back (mobile), Tabs (Por perto · Seguindo · Pra você), Audio */}
        <header className="pointer-events-none absolute top-0 right-0 left-0 z-30 bg-gradient-to-b from-black/80 via-black/40 to-transparent px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 sm:px-5">
          <div className="flex items-center justify-between gap-2">
            <div className="pointer-events-auto flex w-11 shrink-0 items-center justify-start">
              <button
                type="button"
                onClick={() => setActiveNav('feed')}
                aria-label="Voltar para o feed"
                className="flex h-11 w-11 items-center justify-center rounded-full bg-black/35 text-white backdrop-blur-xs transition-colors hover:bg-black/55 lg:hidden"
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
            </div>

            <nav
              aria-label="Categorias dos Reels"
              className="pointer-events-auto flex items-center justify-center gap-4 sm:gap-6"
            >
              {(
                [
                  { id: 'nearby', label: 'Por perto' },
                  { id: 'following', label: 'Seguindo' },
                  { id: 'foryou', label: 'Pra você' },
                ] as const
              ).map((tab) => {
                const isActive = reelTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      if (tab.id === 'foryou' && reelTab === 'foryou') {
                        refreshForYouRanking();
                      }
                      setReelTab(tab.id);
                    }}
                    className={`relative whitespace-nowrap py-1.5 text-sm transition-colors sm:text-[15px] ${
                      isActive
                        ? 'font-bold text-white'
                        : 'font-medium text-white/70 hover:text-white'
                    }`}
                  >
                    <span>{tab.label}</span>
                    {isActive && (
                      <span className="absolute right-1 bottom-0 left-1 h-0.5 rounded-full bg-white" />
                    )}
                  </button>
                );
              })}
            </nav>

            <div className="pointer-events-auto flex w-11 shrink-0 items-center justify-end">
              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                aria-label={muted ? 'Ativar áudio' : 'Silenciar áudio'}
                className="flex h-11 w-11 items-center justify-center rounded-full bg-black/35 text-white backdrop-blur-xs transition-colors hover:bg-black/55"
              >
                {muted ? (
                  <VolumeX className="h-5 w-5" />
                ) : (
                  <Volume2 className="h-5 w-5" />
                )}
              </button>
            </div>
          </div>

          {/* "Por perto" Nearby Users Discovery Strip */}
          {reelTab === 'nearby' && (
            <div className="pointer-events-auto mt-2.5 space-y-2 rounded-2xl border border-white/15 bg-black/55 px-3 py-2.5 backdrop-blur-md">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5 text-xs text-white/90">
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                  <span className="truncate font-medium">
                    {viewerGeo?.cityLabel
                      ? `Perto de ${viewerGeo.cityLabel}`
                      : viewerGeo
                      ? 'Pessoas próximas da sua localização'
                      : currentUser.location
                      ? `Região de ${currentUser.location}`
                      : 'Pessoas próximas na Lumina'}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={locatingGeo}
                  onClick={() => requestDeviceLocation(false)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-white/25 disabled:opacity-60"
                >
                  {locatingGeo ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <NavigationIcon className="h-3 w-3 text-sky-300" />
                  )}
                  <span>{viewerGeo ? 'Atualizar GPS' : 'Ativar localização'}</span>
                </button>
              </div>

              {nearbyUsers.length > 0 && (
                <div className="no-scrollbar flex items-start gap-3 overflow-x-auto pb-0.5">
                  {nearbyUsers.map((entry) => (
                    <button
                      key={entry.user.id}
                      type="button"
                      onClick={() => {
                        if (entry.latestReelId) {
                          scrollToReel(entry.latestReelId);
                        } else {
                          openProfile(entry.user.id);
                        }
                      }}
                      className="flex w-16 shrink-0 flex-col items-center gap-1 text-center transition-transform active:scale-95"
                    >
                      <AvatarRing
                        src={entry.user.avatarUrl}
                        alt={entry.user.username}
                        size="sm"
                        hasStory={Boolean(entry.latestReelId)}
                        showOnlineIndicator={isUserEffectivelyOnline(
                          entry.user,
                          currentUser.id
                        )}
                      />
                      <span className="w-full truncate text-[11px] font-semibold text-white">
                        @{entry.user.username}
                      </span>
                      <span className="w-full truncate text-[10px] text-white/75 tabular-nums">
                        {entry.distanceLabel}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Subtle interest personalization cue on "Pra você" */}
          {reelTab === 'foryou' &&
            forYouInterestProfile.totalSignals > 0 &&
            forYouInterestProfile.topTopicLabels.length > 0 && (
              <div className="mt-1.5 flex items-center justify-center gap-1.5 text-[11px] text-white/75">
                <Sparkles className="h-3 w-3 text-amber-300" />
                <span>
                  Pra você: {forYouInterestProfile.topTopicLabels.join(' · ')}
                </span>
              </div>
            )}
        </header>

        {/* Full-Screen Vertical Snap Feed */}
        {reels.length === 0 ? (
          <div className="flex h-full w-full flex-col items-center justify-center px-6 text-center">
            <div className="max-w-sm space-y-3 rounded-2xl border border-white/10 bg-zinc-950/90 p-6">
              {reelTab === 'following' ? (
                <>
                  <Users className="mx-auto h-8 w-8 text-white/70" />
                  <p className="text-sm font-semibold text-white">
                    Nenhum Reel de quem você segue ainda
                  </p>
                  <p className="text-xs text-zinc-400">
                    Explore novos criadores em &ldquo;Pra você&rdquo; ou &ldquo;Por perto&rdquo;.
                  </p>
                  <div className="flex flex-wrap justify-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setReelTab('foryou')}
                      className="rounded-xl bg-white px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-zinc-200"
                    >
                      Ver Pra você
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveNav('explore')}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-4 py-2 text-xs font-semibold text-white hover:bg-white/25"
                    >
                      <Compass className="h-3.5 w-3.5" />
                      <span>Explorar</span>
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="text-sm font-semibold text-white">
                    Nenhum Reel publicado ainda
                  </p>
                  <p className="text-xs text-zinc-400">
                    Crie um vídeo curto no botão Criar para publicar aqui.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveNav('feed')}
                    className="rounded-xl bg-white px-4 py-2 text-xs font-semibold text-zinc-950"
                  >
                    Voltar ao início
                  </button>
                </>
              )}
            </div>
          </div>
        ) : (
          <div
            ref={scrollContainerRef}
            className="no-scrollbar h-[100dvh] w-full snap-y snap-mandatory overflow-y-auto overscroll-y-contain"
          >
            {reels.map((reel, reelIdx) => {
              const author = getUserById(reel.authorId);
              if (!author) return null;
              const isLiked = reel.likes.includes(currentUser.id);
              const isSaved = reel.savedBy.includes(currentUser.id);
              const isFollowing = currentUser.following.includes(author.id);
              const isOwn = author.id === currentUser.id;
              const isManuallyPaused = Boolean(pausedMap[reel.id]);
              const isInView = activeReelId === reel.id;
              const shouldPreload = Math.abs(reelIdx - activeReelIndex) <= 1;
              const isVideo = isVideoAsset(reel.media[0]);
              const coverCheck = shouldCoverPost(reel, siteMeta.contentModeration);
              const isCovered = coverCheck.cover;
              const isRevealed = Boolean(revealedReels[reel.id]);

              const totalComments =
                reel.comments.length +
                reel.comments.reduce((acc, c) => acc + c.replies.length, 0);

              const rLat =
                typeof reel.latitude === 'number'
                  ? reel.latitude
                  : typeof author.latitude === 'number'
                  ? author.latitude
                  : undefined;
              const rLng =
                typeof reel.longitude === 'number'
                  ? reel.longitude
                  : typeof author.longitude === 'number'
                  ? author.longitude
                  : undefined;
              const distanceKm =
                viewerGeo && typeof rLat === 'number' && typeof rLng === 'number'
                  ? haversineDistanceKm(
                      viewerGeo.latitude,
                      viewerGeo.longitude,
                      rLat,
                      rLng
                    )
                  : null;

              return (
                <section
                  key={reel.id}
                  data-reel-id={reel.id}
                  ref={(el) => {
                    if (el) sectionRefs.current.set(reel.id, el);
                    else sectionRefs.current.delete(reel.id);
                  }}
                  className="relative flex h-[100dvh] w-full shrink-0 snap-start snap-always items-center justify-center overflow-hidden bg-black"
                >
                  {/* Full-screen Video Canvas (full bleed on mobile, full-height stage on desktop) */}
                  <div className="relative h-full w-full md:max-w-[540px] md:overflow-hidden">
                    <SensitiveContentCover
                      covered={isCovered}
                      revealed={isRevealed}
                      onReveal={(e) => {
                        e.stopPropagation();
                        setRevealedReels((prev) => ({ ...prev, [reel.id]: true }));
                      }}
                      onHide={(e) => {
                        e.stopPropagation();
                        setRevealedReels((prev) => ({ ...prev, [reel.id]: false }));
                      }}
                      reason={coverCheck.reason || reel.sensitiveReason}
                    >
                      <div
                        onClick={() =>
                          setPausedMap((prev) => ({ ...prev, [reel.id]: !prev[reel.id] }))
                        }
                        className="relative h-full w-full cursor-pointer overflow-hidden"
                      >
                        {isVideo ? (
                          <ReelVideoFrame
                            src={reel.media[0].url}
                            muted={muted}
                            active={isInView && (!isCovered || isRevealed)}
                            shouldPreload={shouldPreload}
                            paused={isManuallyPaused}
                            filterCss={reel.media[0].filterCss}
                            onFallbackMute={handleFallbackMute}
                            onDeleteBroken={isOwn ? () => deletePost(reel.id) : undefined}
                          />
                        ) : (
                          <MediaImage
                            src={reel.media[0]?.url}
                            alt={reel.caption}
                            className={`h-full w-full object-cover ${
                              isInView && !isManuallyPaused ? 'animate-kenburns' : ''
                            }`}
                          />
                        )}

                        {isManuallyPaused && (
                          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-black/15">
                            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-xs">
                              <Play className="h-7 w-7 translate-x-0.5 fill-white" />
                            </span>
                          </div>
                        )}

                        {/* Bottom Scrim */}
                        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-60 bg-gradient-to-t from-black/85 via-black/45 to-transparent" />
                      </div>
                    </SensitiveContentCover>

                    {/* Right Action Rail */}
                    <div className="absolute right-3 bottom-[max(1.5rem,env(safe-area-inset-bottom))] z-20 flex flex-col items-center gap-4">
                      <button
                        type="button"
                        onClick={() => toggleLikePost(reel.id)}
                        aria-label="Curtir reel"
                        aria-busy={pendingLikePostIds.includes(reel.id)}
                        className={`flex flex-col items-center gap-1 text-white transition-transform active:scale-90 ${
                          pendingLikePostIds.includes(reel.id) ? 'scale-105 opacity-80' : ''
                        }`}
                      >
                        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/40 backdrop-blur-xs">
                          <Heart
                            className={`h-6 w-6 ${
                              isLiked ? 'fill-rose-500 text-rose-500' : 'text-white'
                            }`}
                          />
                        </span>
                        <span className="text-xs font-semibold tabular-nums">
                          {formatCompactCount(reel.likes.length)}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setCommentsReelId((prev) =>
                            prev === reel.id ? null : reel.id
                          )
                        }
                        aria-label="Comentários do reel"
                        className="flex flex-col items-center gap-1 text-white"
                      >
                        <span
                          className={`flex h-11 w-11 items-center justify-center rounded-full backdrop-blur-xs transition-colors ${
                            commentsReelId === reel.id
                              ? 'bg-sky-600 text-white'
                              : 'bg-black/40 text-white'
                          }`}
                        >
                          <MessageCircle className="h-6 w-6" />
                        </span>
                        <span className="text-xs font-semibold tabular-nums">
                          {formatCompactCount(totalComments)}
                        </span>
                      </button>

                      <div
                        title="Visualizações"
                        aria-label={`${(reel.views || []).length} visualizações`}
                        className="flex flex-col items-center gap-1 text-white"
                      >
                        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/40 backdrop-blur-xs">
                          <Eye className="h-5 w-5" />
                        </span>
                        <span className="text-xs font-semibold tabular-nums">
                          {formatCompactCount((reel.views || []).length)}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => setSharePostId(reel.id)}
                        aria-label="Compartilhar reel"
                        className="flex flex-col items-center gap-1 text-white"
                      >
                        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/40 backdrop-blur-xs">
                          <Send className="h-5 w-5" />
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => toggleSavePost(reel.id)}
                        aria-label="Salvar reel"
                        className="flex flex-col items-center gap-1 text-white"
                      >
                        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/40 backdrop-blur-xs">
                          <Bookmark
                            className={`h-5 w-5 ${isSaved ? 'fill-white' : ''}`}
                          />
                        </span>
                      </button>
                    </div>

                    {/* Left Author, Location/Category & Caption */}
                    <div className="absolute right-16 bottom-[max(1.5rem,env(safe-area-inset-bottom))] left-4 z-20 space-y-2 text-white">
                      <div className="flex flex-wrap items-center gap-2">
                        <AvatarRing
                          src={author.avatarUrl}
                          alt={author.username}
                          size="sm"
                          onClick={() => openProfile(author.id)}
                        />
                        <button
                          type="button"
                          onClick={() => openProfile(author.id)}
                          className="flex items-center gap-1 text-sm font-semibold hover:underline"
                        >
                          <span>{author.username}</span>
                          {author.verified && (
                            <BadgeCheck className="h-4 w-4 text-sky-400" />
                          )}
                        </button>
                        {!isOwn && (
                          <button
                            type="button"
                            onClick={() => toggleFollow(author.id)}
                            className="rounded-lg border border-white/50 px-2.5 py-1 text-xs font-semibold text-white hover:bg-white/15"
                          >
                            {isFollowing ? 'Seguindo' : 'Seguir'}
                          </button>
                        )}
                      </div>

                      {(distanceKm !== null || reel.location || author.location) && (
                        <div className="flex items-center gap-1.5 text-xs text-white/85">
                          <MapPin className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                          <span className="truncate">
                            {distanceKm !== null
                              ? `${formatDistanceLabel(distanceKm)} de você`
                              : reel.location || author.location}
                            {distanceKm !== null && (reel.location || author.location)
                              ? ` · ${reel.location || author.location}`
                              : ''}
                          </span>
                        </div>
                      )}

                      {reel.caption && (
                        <p className="line-clamp-2 text-xs leading-relaxed text-white/95">
                          <RichCaption text={reel.caption} />
                        </p>
                      )}

                      <div className="flex items-center gap-2 text-xs text-white/80">
                        <Music2 className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">
                          {reel.audioTrack || `Áudio original · ${author.username}`}
                        </span>
                        <span className="text-white/40" aria-hidden="true">·</span>
                        <span className="shrink-0 text-white/75">{reel.category}</span>
                      </div>
                    </div>
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </div>

      {/* Desktop Single Docked Side Comment Panel (no modal + no nested second box) */}
      {commentsReel && (
        <aside
          aria-label="Comentários do Reel"
          className="hidden h-full shrink-0 border-l border-zinc-800 bg-white dark:bg-zinc-950 md:flex md:w-[370px] lg:w-[400px]"
        >
          <div className="h-full w-full">
            <ReelCommentsContent
              reel={commentsReel}
              onClose={() => setCommentsReelId(null)}
            />
          </div>
        </aside>
      )}

      {/* Mobile Single Slide-Up Comment Sheet */}
      {commentsReel && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-black/60 backdrop-blur-xs md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Comentários do Reel"
          onClick={() => setCommentsReelId(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="h-[74dvh] w-full overflow-hidden rounded-t-2xl border-t border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-950"
          >
            <ReelCommentsContent
              reel={commentsReel}
              onClose={() => setCommentsReelId(null)}
            />
          </div>
        </div>
      )}
    </div>
  );
}
