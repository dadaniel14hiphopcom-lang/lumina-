import {
  AlertTriangle,
  BadgeCheck,
  Bookmark,
  Cake,
  CheckCircle2,
  Cloud,
  Eye,
  EyeOff,
  Film,
  Grid3X3,
  Heart,
  ImagePlus,
  KeyRound,
  Layers,
  Link as LinkIcon,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  MapPin,
  MessageCircle,
  Moon,
  RefreshCw,
  Settings,
  Share2,
  Shield,
  Sun,
  Trash2,
  Type,
  Upload,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { isUserEffectivelyOnline, useSocial } from '../context/SocialContext';
import { ADMIN_EMAIL } from '../lib/firebase';
import { subscribeNeedRefresh, triggerPWAAppUpdate } from '../lib/pwaUpdate';
import { lookupCachedProfileInstant } from '../lib/userProfileCache';
import { ASSETS, STUDIO_SAMPLE_IMAGES } from '../data/seed';
import {
  formatBirthDateDayMonth,
  formatBirthdayCountdownLabel,
  getDaysUntilBirthday,
  getTodayIsoDateLocal,
  sanitizeBirthDate,
} from '../utils/birthday';
import {
  compressImageFile,
  isVideoAsset,
} from '../utils/media';
import { saveStoredViewerGeo } from '../utils/recommendations';
import { getTextPostTheme } from '../utils/storyTemplates';
import { formatCompactCount } from '../utils/time';
import { AvatarRing } from './AvatarRing';
import { MediaImage } from './MediaImage';
import { VideoGridThumbnail } from './VideoGridThumbnail';

export function ProfileView() {
  const {
    currentUser,
    viewingProfileId,
    users,
    allUsers,
    posts,
    stories,
    getUserById,
    toggleFollow,
    updateProfile,
    setSelectedPostId,
    setActiveStoryAuthorId,
    openProfile,
    openChatWithUser,
    setActiveNav,
    showToast,
    theme,
    toggleTheme,
    isAuthenticated,
    logout,
    openAuthModal,
    cloudConnected,
    isExclusiveAdmin,
    loginWithGoogle,
    hasPasswordForCurrentUser,
    changePassword,
    pendingProfileSlug,
    profileLookupLoading,
    profileMediaLoading,
    setPendingProfileSlug,
    refreshPublicUsersFromSupabase,
    mergeExternalUsers,
    deleteUserByAdmin,
    adminMemoryToken,
  } = useSocial();
  const [retryingLookup, setRetryingLookup] = useState(false);
  const [confirmAdminDelete, setConfirmAdminDelete] = useState(false);
  const [deletingProfile, setDeletingProfile] = useState(false);

  const userPool = allUsers.filter(
    (u) => !u.restricted || u.id === viewingProfileId || u.uid === viewingProfileId
  );
  const cleanPendingSlug = pendingProfileSlug?.trim().toLowerCase().replace(/^@/, '');
  const resolvedViewingUser = viewingProfileId
    ? getUserById(viewingProfileId) ||
      userPool.find(
        (u) =>
          u.id === viewingProfileId ||
          u.uid === viewingProfileId ||
          u.username.toLowerCase() === viewingProfileId.toLowerCase()
      )
    : cleanPendingSlug
    ? userPool.find(
        (u) =>
          !u.isDemoSeed &&
          (u.username.toLowerCase() === cleanPendingSlug ||
            u.id === pendingProfileSlug ||
            u.uid === pendingProfileSlug)
      ) ||
      userPool.find(
        (u) =>
          u.username.toLowerCase() === cleanPendingSlug ||
          u.id === pendingProfileSlug ||
          u.uid === pendingProfileSlug
      ) ||
      users.find((u) => u.username.toLowerCase() === cleanPendingSlug)
    : undefined;
  const unresolvedPendingProfile = Boolean(pendingProfileSlug && !resolvedViewingUser);
  const targetUser = resolvedViewingUser || currentUser;
  const isOwnProfile = !unresolvedPendingProfile && targetUser.id === currentUser.id && isAuthenticated;
  const isFollowing = currentUser.following.includes(targetUser.id);

  const handleShareProfile = async () => {
    const shareUrl = `${window.location.origin}/?perfil=${encodeURIComponent(targetUser.username)}`;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `${targetUser.displayName} (@${targetUser.username}) na Lumina`,
          text: `Confira o perfil de @${targetUser.username} na Lumina.`,
          url: shareUrl,
        });
        return;
      } catch {
        // Fallback to clipboard copy
      }
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast(`Link do perfil @${targetUser.username} copiado!`);
    } catch {
      showToast(`Link: ${shareUrl}`);
    }
  };

  const [activeTab, setActiveTab] = useState<'posts' | 'reels' | 'saved'>('posts');
  const [editOpen, setEditOpen] = useState(false);
  const [editTab, setEditTab] = useState<'profile' | 'password'>('profile');
  const [listModal, setListModal] = useState<'followers' | 'following' | null>(null);

  const [editName, setEditName] = useState(targetUser.displayName);
  const [editHandle, setEditHandle] = useState(targetUser.username);
  const [editBio, setEditBio] = useState(targetUser.bio);
  const [editWebsite, setEditWebsite] = useState(targetUser.website || '');
  const [editLocation, setEditLocation] = useState(targetUser.location || '');
  const [editLatitude, setEditLatitude] = useState<number | undefined>(targetUser.latitude);
  const [editLongitude, setEditLongitude] = useState<number | undefined>(targetUser.longitude);
  const [locatingGps, setLocatingGps] = useState(false);
  const [editBirthDate, setEditBirthDate] = useState(targetUser.birthDate || '');
  const [editAvatar, setEditAvatar] = useState(targetUser.avatarUrl);
  const [editCover, setEditCover] = useState(targetUser.coverUrl || ASSETS.postArchitecture);
  const [updatingApp, setUpdatingApp] = useState(false);
  const [pwaUpdateAvailable, setPwaUpdateAvailable] = useState(false);

  useEffect(() => {
    return subscribeNeedRefresh(setPwaUpdateAvailable);
  }, []);

  const handleUpdateApp = async () => {
    if (updatingApp) return;
    setUpdatingApp(true);
    showToast('Atualizando aplicativo e limpando cache...');
    try {
      await triggerPWAAppUpdate();
    } finally {
      setUpdatingApp(false);
    }
  };

  const [serverHasPassword, setServerHasPassword] = useState(false);
  const [currentPass, setCurrentPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirmNewPass, setConfirmNewPass] = useState('');
  const [showPassFields, setShowPassFields] = useState(false);
  const [passError, setPassError] = useState<string | null>(null);
  const [passSuccess, setPassSuccess] = useState<string | null>(null);
  const [passSaving, setPassSaving] = useState(false);

  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const quickCoverInputRef = useRef<HTMLInputElement | null>(null);

  const userPosts = useMemo(
    () =>
      posts.filter(
        (p) =>
          p.authorId === targetUser.id ||
          Boolean(
            targetUser.uid &&
              (p.authorId === targetUser.uid || p.authorUid === targetUser.uid)
          )
      ),
    [posts, targetUser.id, targetUser.uid]
  );

  const userReels = useMemo(
    () =>
      userPosts.filter(
        (p) =>
          p.postType !== 'text' &&
          p.media.length > 0 &&
          (p.isReel || p.aspectRatio === '9:16')
      ),
    [userPosts]
  );

  const savedPosts = useMemo(
    () => posts.filter((p) => p.savedBy.includes(currentUser.id)),
    [posts, currentUser.id]
  );

  const displayedPosts =
    activeTab === 'posts'
      ? userPosts
      : activeTab === 'reels'
      ? userReels
      : savedPosts;

  const userStories = stories.filter(
    (s) =>
      Date.now() - s.createdAt < 24 * 60 * 60 * 1000 &&
      (s.authorId === targetUser.id ||
        Boolean(
          targetUser.uid &&
            (s.authorId === targetUser.uid || s.authorUid === targetUser.uid)
        ))
  );
  const hasStory = userStories.length > 0;
  const hasUnseenStory = userStories.some((s) => !s.viewedBy.includes(currentUser.id));

  const openEditModal = (initialTab: 'profile' | 'password' = 'profile') => {
    setEditName(targetUser.displayName);
    setEditHandle(targetUser.username);
    setEditBio(targetUser.bio);
    setEditWebsite(targetUser.website || '');
    setEditLocation(targetUser.location || '');
    setEditLatitude(targetUser.latitude);
    setEditLongitude(targetUser.longitude);
    setEditBirthDate(targetUser.birthDate || '');
    setEditAvatar(targetUser.avatarUrl);
    setEditCover(targetUser.coverUrl || ASSETS.postArchitecture);
    setEditTab(initialTab);
    setCurrentPass('');
    setNewPass('');
    setConfirmNewPass('');
    setPassError(null);
    setPassSuccess(null);
    setEditOpen(true);

    fetch(
      `/api/auth/has-password?userId=${encodeURIComponent(currentUser.id)}&username=${encodeURIComponent(currentUser.username)}`
    )
      .then(async (res) => {
        const ct = res.headers.get('content-type') || '';
        if (res.ok && ct.includes('application/json')) {
          const data = (await res.json()) as { hasPassword?: boolean };
          setServerHasPassword(Boolean(data.hasPassword));
        }
      })
      .catch(() => setServerHasPassword(false));
  };

  const handleDetectLocation = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      showToast('Seu navegador não suporta detecção de localização.');
      return;
    }
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude, longitude } = pos.coords;
        setEditLatitude(latitude);
        setEditLongitude(longitude);
        let resolvedCity = editLocation.trim();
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
            if (city && state) resolvedCity = `${city}, ${state}`;
            else if (city) resolvedCity = city;
          }
        } catch {
          // Ignore reverse geocoding failure
        }
        if (!resolvedCity) {
          resolvedCity = 'Localização atual';
        }
        setEditLocation(resolvedCity);
        saveStoredViewerGeo({
          latitude,
          longitude,
          cityLabel: resolvedCity,
          updatedAt: Date.now(),
        });
        setLocatingGps(false);
        showToast('Localização atualizada.');
      },
      () => {
        setLocatingGps(false);
        showToast('Não foi possível acessar a localização do dispositivo.');
      },
      { enableHighAccuracy: false, timeout: 8000 }
    );
  };

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedBirth = editBirthDate.trim();
    if (trimmedBirth && !sanitizeBirthDate(trimmedBirth)) {
      showToast('Informe uma data de aniversário válida.');
      return;
    }
    const cleanLocation = editLocation.trim() || undefined;
    if (typeof editLatitude === 'number' && typeof editLongitude === 'number') {
      saveStoredViewerGeo({
        latitude: editLatitude,
        longitude: editLongitude,
        cityLabel: cleanLocation,
        updatedAt: Date.now(),
      });
    }
    updateProfile({
      displayName: editName.trim() || targetUser.displayName,
      username: editHandle.toLowerCase().replace(/[^a-z0-9._]/g, '') || targetUser.username,
      bio: editBio.trim(),
      website: editWebsite.trim() || undefined,
      location: cleanLocation,
      latitude: editLatitude,
      longitude: editLongitude,
      birthDate: trimmedBirth ? sanitizeBirthDate(trimmedBirth) : undefined,
      avatarUrl: editAvatar,
      coverUrl: editCover,
    });
    setEditOpen(false);
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPassError(null);
    setPassSuccess(null);

    const requiresCurrent = hasPasswordForCurrentUser || serverHasPassword;
    if (requiresCurrent && !currentPass) {
      setPassError('Informe sua senha atual.');
      return;
    }
    if (newPass.length < 6) {
      setPassError('A nova senha deve ter pelo menos 6 caracteres.');
      return;
    }
    if (newPass !== confirmNewPass) {
      setPassError('A confirmação da nova senha não coincide.');
      return;
    }

    setPassSaving(true);
    try {
      const res = await changePassword({
        currentPassword: currentPass,
        newPassword: newPass,
      });
      if (!res.ok) {
        setPassError(res.error || 'Não foi possível alterar a senha.');
        return;
      }
      setCurrentPass('');
      setNewPass('');
      setConfirmNewPass('');
      setPassSuccess('Senha de acesso atualizada com sucesso.');
      setServerHasPassword(true);
    } finally {
      setPassSaving(false);
    }
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const compressed = await compressImageFile(file, {
      maxWidth: 480,
      maxHeight: 480,
      quality: 0.82,
      maxChars: 180_000,
    });
    if (compressed) setEditAvatar(compressed);
  };

  const handleCoverUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    applyImmediately = false
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const compressed = await compressImageFile(file, {
      maxWidth: 1200,
      maxHeight: 800,
      quality: 0.8,
      maxChars: 280_000,
    });
    if (compressed) {
      setEditCover(compressed);
      if (applyImmediately) {
        updateProfile({ coverUrl: compressed });
      }
    }
  };

  const listIds =
    listModal === 'followers' ? targetUser.followers : targetUser.following;
  const listUsers = (allUsers.length > 0 ? allUsers : users).filter(
    (u) => !u.restricted && (listIds.includes(u.id) || (u.uid ? listIds.includes(u.uid) : false))
  );

  if (unresolvedPendingProfile) {
    const handleRetryProfileLookup = async () => {
      if (!pendingProfileSlug || retryingLookup) return;
      setRetryingLookup(true);
      try {
        const cached = await lookupCachedProfileInstant(pendingProfileSlug);
        if (cached) {
          mergeExternalUsers([cached]);
        }
        await refreshPublicUsersFromSupabase();
      } finally {
        setRetryingLookup(false);
      }
    };

    return (
      <div className="mx-auto w-full max-w-xl px-4 py-16 text-center">
        <div className="rounded-2xl border border-zinc-200 bg-white p-8 dark:border-zinc-800 dark:bg-zinc-950">
          {profileLookupLoading || retryingLookup ? (
            <>
              <div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-2 border-sky-600 border-t-transparent" />
              <p className="text-sm font-semibold text-zinc-950 dark:text-white">
                Buscando perfil @{pendingProfileSlug}...
              </p>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Consultando cache local e perfis públicos na Lumina.
              </p>
            </>
          ) : (
            <>
              <p className="text-base font-bold text-zinc-950 dark:text-white">
                Perfil @{pendingProfileSlug} não encontrado
              </p>
              <p className="mt-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                Verifique se o link está correto, tente sincronizar novamente ou explore os membros já cadastrados na rede.
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleRetryProfileLookup()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-sky-600 px-4 text-xs font-semibold text-white hover:bg-sky-700"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Tentar novamente
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPendingProfileSlug(null);
                    setActiveNav('explore');
                  }}
                  className="h-9 rounded-xl bg-zinc-950 px-4 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950"
                >
                  Explorar perfis
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPendingProfileSlug(null);
                    setActiveNav('feed');
                  }}
                  className="h-9 rounded-xl border border-zinc-200 px-4 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
                >
                  Ir para o início
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6 sm:py-8">
      {/* Cover Banner behind Profile Photo */}
      <div className="relative h-36 w-full overflow-hidden rounded-2xl border border-zinc-200 bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 sm:h-48">
        <MediaImage
          src={targetUser.coverUrl || ASSETS.postArchitecture}
          alt={`Capa de ${targetUser.username}`}
          className="h-full w-full object-cover"
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-black/15" />

        {isOwnProfile && (
          <>
            <input
              ref={quickCoverInputRef}
              type="file"
              accept="image/*"
              onChange={(e) => handleCoverUpload(e, true)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => quickCoverInputRef.current?.click()}
              className="absolute top-3 right-3 inline-flex items-center gap-1.5 rounded-lg bg-black/60 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-xs transition-colors hover:bg-black/80"
            >
              <ImagePlus className="h-3.5 w-3.5" />
              <span>Alterar capa</span>
            </button>
          </>
        )}
      </div>

      {/* Profile Header overlapping Cover */}
      <header className="relative z-10 -mt-11 flex flex-col gap-5 border-b border-zinc-200 px-2 pb-8 dark:border-zinc-800 sm:-mt-14 sm:flex-row sm:items-end sm:gap-8 sm:px-5">
        <div className="flex items-end gap-3 sm:block">
          <div className="inline-block shrink-0 rounded-full bg-white p-1 ring-2 ring-white dark:bg-[#050505] dark:ring-[#050505]">
            <AvatarRing
              src={targetUser.avatarUrl}
              alt={targetUser.username}
              size="xl"
              hasStory={hasStory}
              hasUnseenStory={hasUnseenStory}
              showOnlineIndicator={isUserEffectivelyOnline(targetUser, currentUser.id)}
              onClick={() => {
                if (hasStory) setActiveStoryAuthorId(targetUser.id);
              }}
            />
          </div>

          {/* Mobile compact metrics next to avatar */}
          <div className="grid min-w-0 flex-1 grid-cols-3 gap-1 pb-2 text-center sm:hidden">
            <div className="min-w-0">
              <p className="text-base font-bold text-zinc-950 tabular-nums dark:text-white">
                {userPosts.length}
              </p>
              <p className="truncate text-[10.5px] leading-tight text-zinc-500 dark:text-zinc-400">
                publicações
              </p>
            </div>
            <button
              type="button"
              onClick={() => setListModal('followers')}
              className="min-w-0 text-center"
            >
              <p className="text-base font-bold text-zinc-950 tabular-nums dark:text-white">
                {formatCompactCount(targetUser.followers.length)}
              </p>
              <p className="truncate text-[10.5px] leading-tight text-zinc-500 dark:text-zinc-400">
                seguidores
              </p>
            </button>
            <button
              type="button"
              onClick={() => setListModal('following')}
              className="min-w-0 text-center"
            >
              <p className="text-base font-bold text-zinc-950 tabular-nums dark:text-white">
                {formatCompactCount(targetUser.following.length)}
              </p>
              <p className="truncate text-[10.5px] leading-tight text-zinc-500 dark:text-zinc-400">
                seguindo
              </p>
            </button>
          </div>
        </div>

        <div className="min-w-0 flex-1 space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1.5">
              <h1 className="text-xl font-bold text-zinc-950 dark:text-white">
                {targetUser.username}
              </h1>
              {targetUser.verified && <BadgeCheck className="h-5 w-5 text-sky-500" />}
            </div>

            {isOwnProfile ? (
              <div className="flex flex-wrap items-center gap-2">
                {isExclusiveAdmin && (
                  <button
                    type="button"
                    onClick={() => setActiveNav('admin')}
                    className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-zinc-950 px-3.5 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200"
                  >
                    <Shield className="h-3.5 w-3.5" />
                    <span>Painel Admin</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openEditModal('profile')}
                  className="h-9 whitespace-nowrap rounded-lg bg-zinc-100 px-4 text-xs font-semibold text-zinc-900 hover:bg-zinc-200 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
                >
                  Editar perfil
                </button>
                <button
                  type="button"
                  onClick={() => void handleShareProfile()}
                  className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-zinc-100 px-3 text-xs font-semibold text-zinc-900 hover:bg-zinc-200 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  <span>Compartilhar perfil</span>
                </button>
                <button
                  type="button"
                  onClick={toggleTheme}
                  aria-label="Alternar tema claro/escuro"
                  className="flex h-9 w-9 items-center justify-center rounded-lg bg-zinc-100 text-zinc-800 hover:bg-zinc-200 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  {theme === 'dark' ? (
                    <Sun className="h-4 w-4" />
                  ) : (
                    <Moon className="h-4 w-4" />
                  )}
                </button>
                <button
                  type="button"
                  disabled={updatingApp}
                  onClick={() => void handleUpdateApp()}
                  aria-label="Atualizar App"
                  title="Atualizar App"
                  className="relative inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-zinc-100 px-3 text-xs font-semibold text-zinc-900 hover:bg-zinc-200 disabled:opacity-60 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800 lg:hidden"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${updatingApp ? 'animate-spin' : ''}`} />
                  <span>{updatingApp ? 'Atualizando...' : 'Atualizar'}</span>
                  {pwaUpdateAvailable && !updatingApp && (
                    <span className="h-2 w-2 rounded-full bg-sky-500" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={logout}
                  className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-zinc-200 bg-white px-3 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:bg-zinc-900"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Sair</span>
                </button>
                {!cloudConnected && (
                  <button
                    type="button"
                    onClick={() => void loginWithGoogle()}
                    className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-sky-200 bg-sky-50 px-3 text-xs font-semibold text-sky-700 hover:bg-sky-100 dark:border-sky-900/50 dark:bg-sky-950/40 dark:text-sky-300 dark:hover:bg-sky-950/70"
                  >
                    <Cloud className="h-3.5 w-3.5" />
                    <span>Sincronizar fotos na nuvem (Google)</span>
                  </button>
                )}
              </div>
            ) : !isAuthenticated ? (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => openAuthModal('login')}
                  className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-sky-600 px-4 text-xs font-semibold text-white hover:bg-sky-700"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  <span>Entrar</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleShareProfile()}
                  className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-zinc-100 px-3 text-xs font-semibold text-zinc-900 hover:bg-zinc-200 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  <span>Compartilhar perfil</span>
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => toggleFollow(targetUser.id)}
                  className={`h-9 rounded-lg px-5 text-xs font-semibold transition-colors ${
                    isFollowing
                      ? 'bg-zinc-100 text-zinc-900 hover:bg-zinc-200 dark:bg-zinc-900 dark:text-zinc-100'
                      : 'bg-sky-600 text-white hover:bg-sky-700'
                  }`}
                >
                  {isFollowing ? 'Seguindo' : 'Seguir'}
                </button>
                <button
                  type="button"
                  onClick={() => openChatWithUser(targetUser.id)}
                  className="h-9 rounded-lg bg-zinc-100 px-4 text-xs font-semibold text-zinc-900 hover:bg-zinc-200 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
                >
                  Mensagem
                </button>
                <button
                  type="button"
                  onClick={() => void handleShareProfile()}
                  className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-zinc-100 px-3 text-xs font-semibold text-zinc-900 hover:bg-zinc-200 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  <span>Compartilhar</span>
                </button>
                {isExclusiveAdmin && (() => {
                  const cleanHandle = targetUser.username.trim().toLowerCase().replace(/^@/, '');
                  const cleanEmail = (targetUser.email || '').trim().toLowerCase();
                  const isProtected =
                    targetUser.id === currentUser.id ||
                    targetUser.id === 'admin_daniel' ||
                    (targetUser.uid && targetUser.uid === currentUser.uid) ||
                    cleanHandle === 'dadaniel14hiphop' ||
                    cleanEmail === ADMIN_EMAIL.toLowerCase();
                  if (isProtected) return null;
                  return (
                    <button
                      type="button"
                      onClick={() => setConfirmAdminDelete((v) => !v)}
                      className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900/50 dark:bg-rose-950/35 dark:text-rose-300 dark:hover:bg-rose-950/60"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Excluir perfil</span>
                    </button>
                  );
                })()}
              </div>
            )}
          </div>

          {confirmAdminDelete && !isOwnProfile && isExclusiveAdmin && (
            <div className="flex flex-col gap-3 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-900 dark:border-rose-900/50 dark:bg-rose-950/35 dark:text-rose-100 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                <span>
                  Excluir permanentemente <strong>@{targetUser.username}</strong> e todo o seu conteúdo?
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  disabled={deletingProfile}
                  onClick={() => setConfirmAdminDelete(false)}
                  className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 font-semibold text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={deletingProfile}
                  onClick={async () => {
                    setDeletingProfile(true);
                    const ok = await deleteUserByAdmin(targetUser.id, adminMemoryToken);
                    setDeletingProfile(false);
                    if (ok) {
                      setConfirmAdminDelete(false);
                      setActiveNav('admin');
                    }
                  }}
                  className="rounded-lg bg-rose-600 px-3 py-1.5 font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                >
                  {deletingProfile ? 'Excluindo...' : 'Confirmar exclusão'}
                </button>
              </div>
            </div>
          )}

          {(targetUser.boosted || targetUser.restricted) && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {targetUser.boosted && (
                <span className="font-semibold text-amber-600 dark:text-amber-400">
                  Perfil impulsionado
                </span>
              )}
              {targetUser.boosted && targetUser.restricted && (
                <span className="text-zinc-400" aria-hidden="true">·</span>
              )}
              {targetUser.restricted && (
                <span className="font-semibold text-rose-600 dark:text-rose-400">
                  Conta restrita pela moderação
                </span>
              )}
            </div>
          )}

          {/* Desktop stats */}
          <div className="hidden items-center gap-8 text-sm sm:flex">
            <p className="text-zinc-700 dark:text-zinc-300">
              <strong className="font-semibold text-zinc-950 tabular-nums dark:text-white">
                {userPosts.length}
              </strong>{' '}
              publicações
            </p>
            <button
              type="button"
              onClick={() => setListModal('followers')}
              className="text-zinc-700 hover:opacity-75 dark:text-zinc-300"
            >
              <strong className="font-semibold text-zinc-950 tabular-nums dark:text-white">
                {formatCompactCount(targetUser.followers.length)}
              </strong>{' '}
              seguidores
            </button>
            <button
              type="button"
              onClick={() => setListModal('following')}
              className="text-zinc-700 hover:opacity-75 dark:text-zinc-300"
            >
              <strong className="font-semibold text-zinc-950 tabular-nums dark:text-white">
                {formatCompactCount(targetUser.following.length)}
              </strong>{' '}
              seguindo
            </button>
          </div>

          {/* Bio */}
          <div className="space-y-1 text-sm">
            <p className="font-semibold text-zinc-950 dark:text-zinc-100">
              {targetUser.displayName}
            </p>
            {targetUser.bio && (
              <p className="max-w-lg leading-relaxed text-zinc-700 dark:text-zinc-300">
                {targetUser.bio}
              </p>
            )}
            {targetUser.location && (
              <p className="inline-flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                <MapPin className="h-3.5 w-3.5 shrink-0" />
                <span>{targetUser.location}</span>
              </p>
            )}
            {targetUser.website && (
              <button
                type="button"
                onClick={() => showToast(`Link: ${targetUser.website}`)}
                className="inline-flex items-center gap-1.5 font-medium text-sky-700 hover:underline dark:text-sky-400"
              >
                <LinkIcon className="h-3.5 w-3.5" />
                <span>{targetUser.website}</span>
              </button>
            )}
            {(() => {
              const cleanBirth = sanitizeBirthDate(targetUser.birthDate);
              if (!cleanBirth) return null;
              const daysUntil = getDaysUntilBirthday(cleanBirth);
              const dayMonth = formatBirthDateDayMonth(cleanBirth);
              const isNear = daysUntil !== null && daysUntil <= 7;
              return (
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <span
                    className={`inline-flex items-center gap-1.5 text-xs ${
                      isNear
                        ? 'font-semibold text-amber-700 dark:text-amber-300'
                        : 'text-zinc-500 dark:text-zinc-400'
                    }`}
                  >
                    <Cake className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                    <span>
                      Aniversário em {dayMonth}
                      {isNear && daysUntil !== null
                        ? ` · ${formatBirthdayCountdownLabel(daysUntil)}`
                        : ''}
                    </span>
                  </span>
                  {!isOwnProfile && isNear && isAuthenticated && (
                    <button
                      type="button"
                      onClick={() => openChatWithUser(targetUser.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 px-2.5 py-1 text-xs font-semibold text-amber-800 transition-colors hover:bg-amber-500/25 dark:text-amber-200"
                    >
                      Dar os parabéns 🎂
                    </button>
                  )}
                </div>
              );
            })()}
          </div>
        </div>
      </header>

      {/* Tabs */}
      <div className="flex justify-center gap-8 border-b border-zinc-200 dark:border-zinc-800">
        <button
          type="button"
          onClick={() => setActiveTab('posts')}
          className={`flex items-center gap-2 border-t-2 py-3.5 text-xs font-semibold tracking-wide uppercase transition-colors ${
            activeTab === 'posts'
              ? 'border-zinc-950 text-zinc-950 dark:border-white dark:text-white'
              : 'border-transparent text-zinc-500 hover:text-zinc-800 dark:text-zinc-400'
          }`}
        >
          <Grid3X3 className="h-4 w-4" />
          <span>Publicações</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('reels')}
          className={`flex items-center gap-2 border-t-2 py-3.5 text-xs font-semibold tracking-wide uppercase transition-colors ${
            activeTab === 'reels'
              ? 'border-zinc-950 text-zinc-950 dark:border-white dark:text-white'
              : 'border-transparent text-zinc-500 hover:text-zinc-800 dark:text-zinc-400'
          }`}
        >
          <Film className="h-4 w-4" />
          <span>Reels</span>
        </button>

        {isOwnProfile && (
          <button
            type="button"
            onClick={() => setActiveTab('saved')}
            className={`flex items-center gap-2 border-t-2 py-3.5 text-xs font-semibold tracking-wide uppercase transition-colors ${
              activeTab === 'saved'
                ? 'border-zinc-950 text-zinc-950 dark:border-white dark:text-white'
                : 'border-transparent text-zinc-500 hover:text-zinc-800 dark:text-zinc-400'
            }`}
          >
            <Bookmark className="h-4 w-4" />
            <span>Salvos</span>
          </button>
        )}
      </div>

      {/* 3-Column Photo Grid */}
      {displayedPosts.length === 0 ? (
        profileMediaLoading && activeTab !== 'saved' ? (
          <div className="py-16 text-center">
            <div className="mx-auto mb-3 h-7 w-7 animate-spin rounded-full border-2 border-sky-600 border-t-transparent" />
            <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Carregando fotos e mídias...
            </p>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Sincronizando publicações do perfil na nuvem.
            </p>
          </div>
        ) : (
          <div className="py-16 text-center">
            <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              {activeTab === 'saved'
                ? 'Nenhuma publicação salva ainda'
                : 'Nenhuma publicação encontrada'}
            </p>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              {activeTab === 'saved'
                ? 'Salve fotos que você gosta para revê-las aqui.'
                : 'As fotos e reels publicados aparecerão nesta grade.'}
            </p>
          </div>
        )
      ) : (
        <div className="mt-3 grid grid-cols-3 gap-1 sm:gap-2">
          {displayedPosts.map((post) => {
            const totalComments =
              post.comments.length +
              post.comments.reduce((acc, c) => acc + c.replies.length, 0);
            const isTextPost = post.postType === 'text' || post.media.length === 0;
            const textTheme = getTextPostTheme(post.textStyle);
            return (
              <button
                key={post.id}
                type="button"
                onClick={() => setSelectedPostId(post.id)}
                className="group relative aspect-square overflow-hidden bg-zinc-100 dark:bg-zinc-900 sm:rounded-md"
              >
                {isTextPost ? (
                  <div
                    className={`flex h-full w-full items-center justify-center p-3 text-center transition-transform duration-300 group-hover:scale-[1.03] ${textTheme.cardClass}`}
                  >
                    <p
                      className={`line-clamp-4 text-[11px] font-semibold leading-snug sm:text-xs ${textTheme.textClass}`}
                    >
                      {post.caption}
                    </p>
                  </div>
                ) : isVideoAsset(post.media[0]) ? (
                  <VideoGridThumbnail
                    src={post.media[0]?.url}
                    filterCss={post.media[0]?.filterCss}
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  />
                ) : (
                  <MediaImage
                    src={post.media[0]?.url}
                    alt={post.caption}
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  />
                )}
                {(isTextPost || post.isReel || post.media.length > 1) && (
                  <span className="absolute top-2 right-2 rounded-full bg-black/55 p-1 text-white">
                    {isTextPost ? (
                      <Type className="h-3.5 w-3.5" />
                    ) : post.isReel ? (
                      <Film className="h-3.5 w-3.5" />
                    ) : (
                      <Layers className="h-3.5 w-3.5" />
                    )}
                  </span>
                )}
                <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center gap-2 bg-gradient-to-t from-black/80 via-black/45 to-transparent px-2 pt-5 pb-1.5 text-[11px] font-semibold text-white tabular-nums sm:hidden">
                  <span className="flex items-center gap-1">
                    <Heart className="h-3 w-3 fill-white" />
                    {formatCompactCount(post.likes.length)}
                  </span>
                  <span className="flex items-center gap-1">
                    <MessageCircle className="h-3 w-3 fill-white" />
                    {formatCompactCount(totalComments)}
                  </span>
                  {post.isReel && (
                    <span className="flex items-center gap-1">
                      <Eye className="h-3 w-3" />
                      {formatCompactCount((post.views || []).length)}
                    </span>
                  )}
                </div>
                <div className="absolute inset-0 hidden items-center justify-center gap-4 bg-black/45 opacity-0 transition-opacity group-hover:opacity-100 sm:flex">
                  <span className="flex items-center gap-1 text-sm font-semibold text-white tabular-nums">
                    <Heart className="h-4 w-4 fill-white" />
                    {formatCompactCount(post.likes.length)}
                  </span>
                  <span className="flex items-center gap-1 text-sm font-semibold text-white tabular-nums">
                    <MessageCircle className="h-4 w-4 fill-white" />
                    {formatCompactCount(totalComments)}
                  </span>
                  {post.isReel && (
                    <span className="flex items-center gap-1 text-sm font-semibold text-white tabular-nums">
                      <Eye className="h-4 w-4" />
                      {formatCompactCount((post.views || []).length)}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Edit Profile & Password Modal */}
      {editOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Editar perfil e senha"
          onClick={() => setEditOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xl dark:border-zinc-800 dark:bg-zinc-950"
          >
            <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3.5 dark:border-zinc-800">
              <div className="flex items-center gap-2">
                {editTab === 'password' ? (
                  <KeyRound className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                ) : (
                  <Settings className="h-4 w-4 text-zinc-500" />
                )}
                <h3 className="text-base font-semibold text-zinc-950 dark:text-zinc-100">
                  {editTab === 'password' ? 'Alterar senha' : 'Editar perfil'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditOpen(false)}
                aria-label="Fechar"
                className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-900"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="border-b border-zinc-200 px-4 py-2.5 dark:border-zinc-800">
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-900">
                <button
                  type="button"
                  onClick={() => {
                    setEditTab('profile');
                    setPassError(null);
                    setPassSuccess(null);
                  }}
                  className={`rounded-lg py-1.5 text-xs font-semibold transition-colors ${
                    editTab === 'profile'
                      ? 'bg-white text-zinc-950 shadow-xs dark:bg-zinc-800 dark:text-white'
                      : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400'
                  }`}
                >
                  Dados do perfil
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditTab('password');
                    setPassError(null);
                    setPassSuccess(null);
                  }}
                  className={`rounded-lg py-1.5 text-xs font-semibold transition-colors ${
                    editTab === 'password'
                      ? 'bg-white text-zinc-950 shadow-xs dark:bg-zinc-800 dark:text-white'
                      : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400'
                  }`}
                >
                  Alterar senha
                </button>
              </div>
            </div>

            {editTab === 'password' ? (
              <form onSubmit={handleChangePassword} className="space-y-4 p-5">
                <p className="text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                  {hasPasswordForCurrentUser || serverHasPassword
                    ? `Atualize a senha de acesso de @${currentUser.username}.`
                    : `Esta conta ainda não possui senha definida. Crie uma senha para entrar em @${currentUser.username} com segurança.`}
                </p>

                {(hasPasswordForCurrentUser || serverHasPassword) && (
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                      Senha atual
                    </span>
                    <div className="flex items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 px-3 dark:border-zinc-800 dark:bg-zinc-900">
                      <Lock className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                      <input
                        type={showPassFields ? 'text' : 'password'}
                        value={currentPass}
                        onChange={(e) => setCurrentPass(e.target.value)}
                        placeholder="Digite sua senha atual"
                        autoComplete="current-password"
                        className="h-10 w-full bg-transparent text-sm text-zinc-900 focus:outline-none dark:text-zinc-100"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassFields((s) => !s)}
                        aria-label={showPassFields ? 'Ocultar senhas' : 'Mostrar senhas'}
                        className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                      >
                        {showPassFields ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </label>
                )}

                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                    Nova senha (mín. 6 caracteres)
                  </span>
                  <div className="flex items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 px-3 dark:border-zinc-800 dark:bg-zinc-900">
                    <Lock className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                    <input
                      type={showPassFields ? 'text' : 'password'}
                      value={newPass}
                      onChange={(e) => setNewPass(e.target.value)}
                      placeholder="Crie a nova senha"
                      minLength={6}
                      autoComplete="new-password"
                      className="h-10 w-full bg-transparent text-sm text-zinc-900 focus:outline-none dark:text-zinc-100"
                    />
                    {!(hasPasswordForCurrentUser || serverHasPassword) && (
                      <button
                        type="button"
                        onClick={() => setShowPassFields((s) => !s)}
                        aria-label={showPassFields ? 'Ocultar senhas' : 'Mostrar senhas'}
                        className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                      >
                        {showPassFields ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    )}
                  </div>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                    Confirmar nova senha
                  </span>
                  <div className="flex items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 px-3 dark:border-zinc-800 dark:bg-zinc-900">
                    <Lock className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                    <input
                      type={showPassFields ? 'text' : 'password'}
                      value={confirmNewPass}
                      onChange={(e) => setConfirmNewPass(e.target.value)}
                      placeholder="Repita a nova senha"
                      minLength={6}
                      autoComplete="new-password"
                      className="h-10 w-full bg-transparent text-sm text-zinc-900 focus:outline-none dark:text-zinc-100"
                    />
                  </div>
                </label>

                {passError && (
                  <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
                    {passError}
                  </p>
                )}

                {passSuccess && (
                  <p className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>{passSuccess}</span>
                  </p>
                )}

                <button
                  type="submit"
                  disabled={passSaving}
                  className="h-11 w-full rounded-xl bg-sky-600 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                >
                  {passSaving
                    ? 'Salvando senha...'
                    : hasPasswordForCurrentUser || serverHasPassword
                    ? 'Salvar nova senha'
                    : 'Definir senha de acesso'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleSaveProfile} className="max-h-[72vh] space-y-4 overflow-y-auto p-5">
                {/* Cover editor */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                      Imagem de capa
                    </span>
                    <input
                      ref={coverInputRef}
                      type="file"
                      accept="image/*"
                      onChange={(e) => handleCoverUpload(e, false)}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => coverInputRef.current?.click()}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-sky-600 hover:underline dark:text-sky-400"
                    >
                      <ImagePlus className="h-3.5 w-3.5" />
                      <span>Enviar capa</span>
                    </button>
                  </div>
                  <div className="relative h-24 w-full overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800">
                    <MediaImage src={editCover} alt="Prévia da capa" className="h-full w-full object-cover" />
                  </div>
                  <div className="flex items-center gap-1.5">
                    {STUDIO_SAMPLE_IMAGES.slice(0, 4).map((sample) => (
                      <button
                        key={sample.url}
                        type="button"
                        onClick={() => setEditCover(sample.url)}
                        className={`h-8 flex-1 overflow-hidden rounded-lg border ${
                          editCover === sample.url
                            ? 'border-sky-500 ring-2 ring-sky-500/30'
                            : 'border-zinc-200 opacity-75 hover:opacity-100 dark:border-zinc-800'
                        }`}
                      >
                        <MediaImage src={sample.url} alt={sample.label} className="h-full w-full object-cover" />
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-4">
                  <AvatarRing src={editAvatar} alt={editHandle} size="lg" />
                  <div>
                    <input
                      ref={avatarInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleAvatarUpload}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => avatarInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 px-3 py-2 text-xs font-semibold text-zinc-900 hover:bg-zinc-200 dark:bg-zinc-900 dark:text-zinc-100"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>Alterar foto</span>
                    </button>
                  </div>
                </div>

                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                    Nome
                  </span>
                  <input
                    type="text"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-900 focus:border-zinc-400 focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                    Nome de usuário
                  </span>
                  <input
                    type="text"
                    value={editHandle}
                    onChange={(e) => setEditHandle(e.target.value)}
                    className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-900 focus:border-zinc-400 focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                    Biografia
                  </span>
                  <textarea
                    rows={3}
                    maxLength={160}
                    value={editBio}
                    onChange={(e) => setEditBio(e.target.value)}
                    className="w-full resize-none rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-sm text-zinc-900 focus:border-zinc-400 focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                    Localização (cidade / região)
                  </span>
                  <div className="flex items-center gap-2">
                    <div className="flex flex-1 items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 px-3 dark:border-zinc-800 dark:bg-zinc-900">
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                      <input
                        type="text"
                        value={editLocation}
                        onChange={(e) => setEditLocation(e.target.value)}
                        placeholder="Ex: São Paulo, SP"
                        className="h-10 w-full bg-transparent text-sm text-zinc-900 focus:outline-none dark:text-zinc-100"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={locatingGps}
                      onClick={handleDetectLocation}
                      className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 disabled:opacity-60 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                    >
                      {locatingGps ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <MapPin className="h-3.5 w-3.5 text-sky-500" />
                      )}
                      <span>Usar GPS</span>
                    </button>
                  </div>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                    Site
                  </span>
                  <input
                    type="text"
                    value={editWebsite}
                    onChange={(e) => setEditWebsite(e.target.value)}
                    placeholder="seusite.com.br"
                    className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-900 focus:border-zinc-400 focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                    Data de aniversário 🎂
                  </span>
                  <div className="flex items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 px-3 dark:border-zinc-800 dark:bg-zinc-900">
                    <Cake className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                    <input
                      type="date"
                      min="1900-01-01"
                      max={getTodayIsoDateLocal()}
                      value={editBirthDate}
                      onChange={(e) => setEditBirthDate(e.target.value)}
                      className="h-10 w-full bg-transparent text-sm text-zinc-900 focus:outline-none dark:text-zinc-100"
                    />
                  </div>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Visível no perfil e usado para avisar seus seguidores perto da data.
                  </p>
                </label>

                <button
                  type="submit"
                  className="h-11 w-full rounded-xl bg-sky-600 text-sm font-semibold text-white hover:bg-sky-700"
                >
                  Salvar alterações
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Followers / Following List Modal */}
      {listModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          onClick={() => setListModal(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xl dark:border-zinc-800 dark:bg-zinc-950"
          >
            <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3.5 dark:border-zinc-800">
              <h3 className="text-base font-semibold text-zinc-950 dark:text-zinc-100">
                {listModal === 'followers' ? 'Seguidores' : 'Seguindo'}
              </h3>
              <button
                type="button"
                onClick={() => setListModal(null)}
                aria-label="Fechar"
                className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-80 space-y-2 overflow-y-auto p-3">
              {listUsers.length === 0 ? (
                <p className="py-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
                  Lista vazia por enquanto.
                </p>
              ) : (
                listUsers.map((u) => {
                  const following = currentUser.following.includes(u.id);
                  return (
                    <div
                      key={u.id}
                      className="flex items-center justify-between gap-3 rounded-xl px-2 py-1.5 hover:bg-zinc-50 dark:hover:bg-zinc-900"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setListModal(null);
                          openProfile(u.id);
                        }}
                        className="flex min-w-0 items-center gap-3 text-left"
                      >
                        <AvatarRing src={u.avatarUrl} alt={u.username} size="sm" />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-zinc-950 dark:text-zinc-100">
                            {u.username}
                          </p>
                          <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                            {u.displayName}
                          </p>
                        </div>
                      </button>
                      {u.id !== currentUser.id && (
                        <button
                          type="button"
                          onClick={() => toggleFollow(u.id)}
                          className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                            following
                              ? 'bg-zinc-100 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200'
                              : 'bg-sky-600 text-white'
                          }`}
                        >
                          {following ? 'Seguindo' : 'Seguir'}
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
