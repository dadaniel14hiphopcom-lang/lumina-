import {
  AlertCircle,
  Camera,
  Check,
  Film,
  ImagePlus,
  Layers,
  Loader2,
  MapPin,
  Music,
  Palette,
  SlidersHorizontal,
  Sparkles,
  Square,
  SwitchCamera,
  Trash2,
  Type,
  Upload,
  Video,
  X,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { useSocial } from '../context/SocialContext';
import { STUDIO_SAMPLE_IMAGES } from '../data/seed';
import { PostCategory, StudioAdjustments, TextPostStyle } from '../types';
import {
  buildFilterString,
  DEFAULT_ADJUSTMENTS,
  FILTER_PRESETS,
  renderFilteredImage,
} from '../utils/filters';
import { useS3Upload } from '../hooks/useS3Upload';
import {
  fetchMediaDeliveryStatus,
  getConfiguredS3ApiBaseUrl,
  MediaStatusInfo,
  resolvePlayableMediaUrl,
} from '../utils/media';
import {
  getStoryTemplateById,
  getTextPostTheme,
  STORY_COLOR_TEMPLATES,
  TEXT_POST_THEMES,
} from '../utils/storyTemplates';
import { MediaImage } from './MediaImage';
import { S3ImageUploadField, UploadedS3ImageItem } from './S3ImageUploadField';

interface CreateModalProps {
  initialMode?: 'post' | 'text' | 'story' | 'reel';
}

interface DraftMediaItem {
  url: string;
  mediaType: 'image' | 'video';
  durationSec?: number;
}

const CATEGORIES: PostCategory[] = [
  'Fotografia',
  'Arquitetura',
  'Gastronomia',
  'Viagem',
  'Design',
  'Arte',
];

function readVideoDuration(url: string): Promise<number> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.onloadedmetadata = () => {
      const d = Number.isFinite(video.duration) ? video.duration : 0;
      resolve(d);
    };
    video.onerror = () => resolve(0);
    video.src = url;
  });
}

export function CreateModal({ initialMode = 'post' }: CreateModalProps) {
  const { isCreateOpen, setIsCreateOpen, publishPost, publishStory, showToast, siteMeta } =
    useSocial();

  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const musicInputRef = useRef<HTMLInputElement | null>(null);
  const hadS3ImagesRef = useRef(false);
  const [mode, setMode] = useState<'post' | 'text' | 'story' | 'reel'>(initialMode);
  const [step, setStep] = useState<'pick' | 'edit' | 'details'>('pick');
  const [mediaItems, setMediaItems] = useState<DraftMediaItem[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [aspectRatio, setAspectRatio] = useState<'1:1' | '4:5' | '16:9' | '9:16'>('4:5');
  const [adjustments, setAdjustments] = useState<StudioAdjustments>(DEFAULT_ADJUSTMENTS);
  const [editTab, setEditTab] = useState<'filters' | 'adjust'>('filters');
  const [caption, setCaption] = useState('');
  const [location, setLocation] = useState('');
  const [category, setCategory] = useState<PostCategory>('Fotografia');
  const [audioTrack, setAudioTrack] = useState('Luz Natural · Instrumental');
  const [textPostStyle, setTextPostStyle] = useState<TextPostStyle>('cobalt');
  const [storyComposerTab, setStoryComposerTab] = useState<'photo' | 'template'>('photo');
  const [storyTemplateId, setStoryTemplateId] = useState<string>(STORY_COLOR_TEMPLATES[0].id);
  const [storyMusicUrl, setStoryMusicUrl] = useState('');
  const [storyMusicTitle, setStoryMusicTitle] = useState('');
  const [sensitiveContent, setSensitiveContent] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [mediaDeliveryStatus, setMediaDeliveryStatus] = useState<MediaStatusInfo | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [previewVideoError, setPreviewVideoError] = useState(false);

  const {
    uploadFile: uploadMediaWithS3,
    cancelUpload: cancelS3Upload,
    reset: resetS3Upload,
    isUploading: uploadingMedia,
    progress: uploadProgress,
    stage: uploadStage,
    loadedBytes: uploadLoadedBytes,
    totalBytes: uploadTotalBytes,
    error: s3UploadError,
  } = useS3Upload({
    fallbackToInlineMaxBytes: 3_500_000,
  });

  const {
    uploadFile: uploadAudioWithS3,
    cancelUpload: cancelAudioUpload,
    reset: resetAudioUpload,
    isUploading: uploadingAudio,
    progress: audioUploadProgress,
    error: audioUploadError,
  } = useS3Upload({
    fallbackToInlineMaxBytes: 420_000,
  });

  // Unified Dual Camera (Front / Rear) for Feed photos, Reels (photo + video), and Stories (photo + video)
  const [camOpen, setCamOpen] = useState(false);
  const [camMode, setCamMode] = useState<'photo' | 'video'>('video');
  const [camFacing, setCamFacing] = useState<'user' | 'environment'>('user');
  const [camSwitching, setCamSwitching] = useState(false);
  const [camRecording, setCamRecording] = useState(false);
  const [camSec, setCamSec] = useState(0);
  const camVideoRef = useRef<HTMLVideoElement | null>(null);
  const camStreamRef = useRef<MediaStream | null>(null);
  const camRecorderRef = useRef<MediaRecorder | null>(null);
  const camChunksRef = useRef<Blob[]>([]);
  const camTimerRef = useRef<number | null>(null);

  const releaseCameraStream = () => {
    if (camTimerRef.current) {
      window.clearInterval(camTimerRef.current);
      camTimerRef.current = null;
    }
    if (camRecorderRef.current && camRecorderRef.current.state !== 'inactive') {
      camRecorderRef.current.onstop = null;
      camRecorderRef.current.stop();
    }
    if (camStreamRef.current) {
      camStreamRef.current.getTracks().forEach((t) => t.stop());
      camStreamRef.current = null;
    }
    camRecorderRef.current = null;
    setCamRecording(false);
  };

  const stopCamera = () => {
    releaseCameraStream();
    setCamOpen(false);
  };

  useEffect(() => {
    return () => releaseCameraStream();
  }, []);

  useEffect(() => {
    if (!isCreateOpen) return;
    let active = true;
    fetchMediaDeliveryStatus().then((status) => {
      if (active) setMediaDeliveryStatus(status);
    });
    return () => {
      active = false;
    };
  }, [isCreateOpen]);

  const textPostsEnabled = siteMeta.features?.enableTextPosts !== false;
  const storyTemplatesEnabled = siteMeta.features?.enableStoryTemplates !== false;
  const storyMusicEnabled = siteMeta.features?.enableStoryMusic !== false;

  useEffect(() => {
    if (isCreateOpen) {
      setMode(initialMode === 'text' && !textPostsEnabled ? 'post' : initialMode);
    }
  }, [isCreateOpen, initialMode, textPostsEnabled]);

  useEffect(() => {
    if (!textPostsEnabled && mode === 'text') {
      setMode('post');
    }
  }, [textPostsEnabled, mode]);

  useEffect(() => {
    if (!storyTemplatesEnabled && storyComposerTab === 'template') {
      setStoryComposerTab('photo');
    }
  }, [storyTemplatesEnabled, storyComposerTab]);

  useEffect(() => {
    if (s3UploadError) {
      setMediaError(s3UploadError);
      showToast(s3UploadError);
    }
  }, [s3UploadError, showToast]);

  useEffect(() => {
    if (audioUploadError) {
      setMediaError(audioUploadError);
      showToast(audioUploadError);
    }
  }, [audioUploadError, showToast]);

  if (!isCreateOpen) return null;

  const { maxVideoSizeMB, maxReelDurationSec, allowVideoReels } = siteMeta.videoRules;
  const storyVideoRules = siteMeta.storyVideoRules || {
    allowVideoStories: true,
    maxStoryVideoSizeMB: 35,
    maxStoryVideoDurationSec: 30,
  };
  const { allowVideoStories, maxStoryVideoSizeMB, maxStoryVideoDurationSec } = storyVideoRules;
  const activeVideoAllowed = mode === 'story' ? allowVideoStories : allowVideoReels;
  const activeMaxVideoSizeMB = mode === 'story' ? maxStoryVideoSizeMB : maxVideoSizeMB;
  const activeMaxVideoDurationSec =
    mode === 'story' ? maxStoryVideoDurationSec : maxReelDurationSec;

  const resetAndClose = () => {
    cancelS3Upload();
    resetS3Upload();
    cancelAudioUpload();
    resetAudioUpload();
    stopCamera();
    hadS3ImagesRef.current = false;
    setStep('pick');
    setMediaItems([]);
    setActiveIdx(0);
    setAdjustments(DEFAULT_ADJUSTMENTS);
    setCaption('');
    setLocation('');
    setTextPostStyle('cobalt');
    setStoryComposerTab('photo');
    setStoryTemplateId(STORY_COLOR_TEMPLATES[0].id);
    setStoryMusicUrl('');
    setStoryMusicTitle('');
    setSensitiveContent(false);
    setMediaError(null);
    setPreviewVideoError(false);
    setIsCreateOpen(false);
  };

  const formatMegabytes = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

  const uploadVideoBlobToCloud = async (
    blob: Blob,
    fileName?: string
  ): Promise<string | null> => {
    setMediaError(null);
    const result = await uploadMediaWithS3(blob, fileName);
    if (!result) return null;

    const savedNote =
      result.savedPercent && result.savedPercent >= 5
        ? ` (otimizado -${result.savedPercent}% sem perder qualidade)`
        : '';

    if (result.storageProvider === 'aws-cloudfront' || result.storageProvider === 'aws-s3') {
      showToast(`Vídeo hospedado no Storage S3${savedNote}`);
    } else if (result.storageProvider === 'google-cloud-storage') {
      showToast(`Vídeo hospedado no Google Cloud Storage${savedNote}`);
    } else if (result.storageProvider === 'cloudflare-cdn') {
      showToast(
        result.fallbackFromS3
          ? `Supabase S3 indisponível — vídeo distribuído via Cloudflare CDN${savedNote}`
          : `Vídeo distribuído via Cloudflare CDN${savedNote}`
      );
    } else if (result.storageProvider === 'shardcloud-cdn') {
      showToast(
        result.fallbackFromS3
          ? `Supabase S3 indisponível — vídeo salvo no CDN da ShardCloud${savedNote}`
          : `Vídeo salvo no CDN da ShardCloud${savedNote}`
      );
    } else if (result.storageProvider === 'server-disk') {
      showToast(`Vídeo enviado para streaming de mídia${savedNote}`);
    }
    return result.url;
  };

  const validateAndLoadVideoFile = async (file: File) => {
    setMediaError(null);
    setPreviewVideoError(false);
    const isStoryMode = mode === 'story';
    if (!activeVideoAllowed) {
      const msg = isStoryMode
        ? 'Envio de vídeos nos Stories está desativado nas regras do painel admin.'
        : 'Envio de vídeos nos Reels está desativado nas regras do painel admin.';
      setMediaError(msg);
      showToast(msg);
      return;
    }
    const maxBytes = activeMaxVideoSizeMB * 1024 * 1024;
    if (file.size > maxBytes) {
      const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
      const msg = `O vídeo tem ${sizeMb} MB e excede o limite de ${activeMaxVideoSizeMB} MB definido no painel admin.`;
      setMediaError(msg);
      showToast(msg);
      return;
    }

    const tempUrl = URL.createObjectURL(file);
    const duration = await readVideoDuration(tempUrl);
    URL.revokeObjectURL(tempUrl);
    if (duration > activeMaxVideoDurationSec + 0.5) {
      const msg = isStoryMode
        ? `O vídeo dura ${Math.ceil(duration)}s e excede o máximo permitido de ${activeMaxVideoDurationSec}s para Stories.`
        : `O vídeo dura ${Math.ceil(duration)}s e excede o máximo permitido de ${activeMaxVideoDurationSec}s para Reels.`;
      setMediaError(msg);
      showToast(msg);
      return;
    }

    const uploadedUrl = await uploadVideoBlobToCloud(file, file.name);
    if (!uploadedUrl) return;

    setPreviewVideoError(false);
    setMediaItems([
      {
        url: uploadedUrl,
        mediaType: 'video',
        durationSec: duration > 0 ? Math.round(duration) : undefined,
      },
    ]);
    setActiveIdx(0);
    setAspectRatio('9:16');
    if (!isStoryMode) {
      setAudioTrack(`Áudio original · ${file.name.replace(/\.[^.]+$/, '')}`);
    }
    setStep('edit');
  };

  const handleS3ImagesUploaded = (items: UploadedS3ImageItem[]) => {
    if (items.length === 0 && !hadS3ImagesRef.current) return;
    hadS3ImagesRef.current = items.length > 0;
    setMediaItems(
      items.map((item) => ({
        url: item.url,
        mediaType: 'image' as const,
      }))
    );
  };

  const handleS3ImagesContinue = (items: UploadedS3ImageItem[]) => {
    if (items.length === 0) return;
    setMediaError(null);
    hadS3ImagesRef.current = true;
    setMediaItems(
      items.map((item) => ({
        url: item.url,
        mediaType: 'image' as const,
      }))
    );
    setActiveIdx(0);
    if (mode === 'story' || mode === 'reel') setAspectRatio('9:16');
    if (
      items.some(
        (item) => item.storageProvider === 'aws-s3' || item.storageProvider === 'aws-cloudfront'
      )
    ) {
      showToast(
        items.length > 1
          ? `${items.length} imagens hospedadas no Storage S3`
          : 'Imagem hospedada no Storage S3'
      );
    } else if (items.some((item) => item.storageProvider === 'cloudflare-cdn')) {
      showToast(
        items.length > 1
          ? `${items.length} imagens distribuídas via Cloudflare CDN`
          : 'Imagem distribuída via Cloudflare CDN'
      );
    } else if (items.some((item) => item.storageProvider === 'shardcloud-cdn')) {
      showToast(
        items.length > 1
          ? `${items.length} imagens salvas no CDN da ShardCloud`
          : 'Imagem salva no CDN da ShardCloud'
      );
    }
    setStep('edit');
  };

  const handleVideoFileOnly = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await validateAndLoadVideoFile(file);
  };

  const handleStoryMusicFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setMediaError(null);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const isMp3OrAudio =
      file.type.startsWith('audio/') || /\.(mp3|m4a|aac|wav|ogg)$/i.test(file.name);
    if (!isMp3OrAudio) {
      const msg = 'Selecione um arquivo de áudio MP3 válido.';
      setMediaError(msg);
      showToast(msg);
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      const msg = 'O arquivo MP3 excede o limite de 25 MB para Stories.';
      setMediaError(msg);
      showToast(msg);
      return;
    }

    const uploaded = await uploadAudioWithS3(file, file.name);
    if (!uploaded?.url) return;

    setStoryMusicUrl(uploaded.url);
    const cleanName = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
    setStoryMusicTitle((prev) => prev.trim() || cleanName || 'Música MP3');
    showToast('Música MP3 adicionada ao Story');
  };

  const openDeviceCamera = async (
    targetFacing: 'user' | 'environment' = camFacing,
    targetCamMode: 'photo' | 'video' = mode === 'post'
      ? 'photo'
      : activeVideoAllowed
      ? 'video'
      : 'photo'
  ) => {
    setMediaError(null);
    if (targetCamMode === 'video' && !activeVideoAllowed) {
      const msg =
        mode === 'story'
          ? 'Gravação de vídeo para Stories está desativada no painel admin.'
          : 'Gravação de vídeo para Reels está desativada no painel admin.';
      setMediaError(msg);
      showToast(msg);
      return;
    }
    setCamSwitching(true);
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('UNAVAILABLE');
      }
      if (targetCamMode === 'video' && typeof MediaRecorder === 'undefined') {
        throw new Error('UNAVAILABLE');
      }

      // Always release existing hardware camera track before requesting a different lens
      releaseCameraStream();

      const needAudio = targetCamMode === 'video';
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: targetFacing } },
          audio: needAudio,
        });
      } catch (firstErr) {
        // Fallback to any available camera if device doesn't expose requested facingMode
        if (
          firstErr instanceof DOMException &&
          (firstErr.name === 'NotAllowedError' || firstErr.name === 'SecurityError')
        ) {
          throw firstErr;
        }
        stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: needAudio,
        });
      }

      camStreamRef.current = stream;
      setCamFacing(targetFacing);
      setCamMode(targetCamMode);
      setCamOpen(true);
      setCamSec(0);
      window.setTimeout(() => {
        if (camVideoRef.current) {
          camVideoRef.current.srcObject = stream;
          void camVideoRef.current.play().catch(() => {});
        }
      }, 60);
    } catch (err) {
      let msg = 'Não foi possível abrir a câmera deste dispositivo.';
      if (err instanceof DOMException) {
        if (err.name === 'NotAllowedError' || err.name === 'SecurityError') {
          msg = 'Permissão de câmera negada. Libere o acesso no navegador ou selecione um arquivo.';
        } else if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
          msg = 'Nenhuma câmera encontrada neste dispositivo.';
        }
      }
      setMediaError(msg);
      showToast(msg);
      setCamOpen(false);
    } finally {
      setCamSwitching(false);
    }
  };

  const switchCameraFacing = () => {
    if (camRecording || camSwitching) return;
    const nextFacing = camFacing === 'user' ? 'environment' : 'user';
    void openDeviceCamera(nextFacing, camMode);
  };

  const handleCamModeChange = (nextCamMode: 'photo' | 'video') => {
    if (camRecording || camSwitching || nextCamMode === camMode) return;
    if (nextCamMode === 'video' && !activeVideoAllowed) {
      showToast(
        mode === 'story'
          ? 'Vídeos nos Stories estão desativados pelo Administrador.'
          : 'Vídeos nos Reels estão desativados pelo Administrador.'
      );
      return;
    }
    const hasAudio = Boolean(camStreamRef.current?.getAudioTracks().length);
    if (nextCamMode === 'video' && !hasAudio) {
      void openDeviceCamera(camFacing, 'video');
    } else {
      setCamMode(nextCamMode);
    }
  };

  const captureCameraPhoto = () => {
    const videoEl = camVideoRef.current;
    if (!videoEl || !camStreamRef.current) return;
    const vw = videoEl.videoWidth || 1080;
    const vh = videoEl.videoHeight || 1440;
    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(vw, vh));
    const width = Math.max(1, Math.round(vw * scale));
    const height = Math.max(1, Math.round(vh * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    if (camFacing === 'user') {
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(videoEl, 0, 0, width, height);
    const webpUrl = canvas.toDataURL('image/webp', 0.88);
    const dataUrl = webpUrl.startsWith('data:image/webp')
      ? webpUrl
      : canvas.toDataURL('image/jpeg', 0.9);
    setMediaError(null);

    if (mode === 'post') {
      if (mediaItems.length >= 5) {
        showToast('Limite de 5 fotos no carrossel atingido.');
        stopCamera();
        setActiveIdx(0);
        setStep('edit');
        return;
      }
      const nextCount = mediaItems.length + 1;
      setMediaItems((prev) => [...prev, { url: dataUrl, mediaType: 'image' as const }].slice(0, 5));
      showToast(
        nextCount >= 5
          ? 'Foto adicionada (5/5). Avançando para edição!'
          : `Foto capturada (${nextCount}/5). Tire outra ou avance!`
      );
      if (nextCount >= 5) {
        stopCamera();
        setActiveIdx(0);
        setStep('edit');
      }
      return;
    }

    stopCamera();
    setMediaItems([{ url: dataUrl, mediaType: 'image' }]);
    setActiveIdx(0);
    setAspectRatio('9:16');
    setStep('edit');
  };

  const startCameraRecording = () => {
    if (!camStreamRef.current) return;
    if (typeof MediaRecorder === 'undefined') {
      showToast('Gravação de vídeo não suportada neste navegador.');
      return;
    }
    camChunksRef.current = [];
    let rec: MediaRecorder;
    try {
      rec = new MediaRecorder(camStreamRef.current, {
        videoBitsPerSecond: 3_200_000,
        audioBitsPerSecond: 128_000,
      });
    } catch {
      rec = new MediaRecorder(camStreamRef.current);
    }
    camRecorderRef.current = rec;
    const startMs = Date.now();
    const limitSec = activeMaxVideoDurationSec;
    const limitSizeMB = activeMaxVideoSizeMB;
    const targetMode = mode;

    rec.ondataavailable = (ev) => {
      if (ev.data.size > 0) camChunksRef.current.push(ev.data);
    };
    rec.onstop = async () => {
      const mimeType = (rec.mimeType || 'video/webm').split(';')[0] || 'video/webm';
      const blob = new Blob(camChunksRef.current, { type: mimeType });
      const recordedSec = Math.max(1, Math.round((Date.now() - startMs) / 1000));
      stopCamera();

      if (blob.size > limitSizeMB * 1024 * 1024) {
        setMediaError(`Gravação excedeu o limite de ${limitSizeMB} MB.`);
        return;
      }

      const filePrefix = targetMode === 'story' ? 'camera-story' : 'camera-reel';
      const uploadedUrl = await uploadVideoBlobToCloud(
        blob,
        mimeType === 'video/mp4' ? `${filePrefix}.mp4` : `${filePrefix}.webm`
      );
      if (!uploadedUrl) return;

      setPreviewVideoError(false);
      setMediaItems([
        {
          url: uploadedUrl,
          mediaType: 'video',
          durationSec: recordedSec,
        },
      ]);
      setActiveIdx(0);
      setAspectRatio('9:16');
      if (targetMode !== 'story') {
        setAudioTrack('Áudio original · Câmera');
      }
      setStep('edit');
    };

    rec.start();
    setCamRecording(true);
    setCamSec(0);

    camTimerRef.current = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - startMs) / 1000);
      setCamSec(elapsed);
      if (elapsed >= limitSec && rec.state === 'recording') {
        rec.stop();
      }
    }, 250);
  };

  const stopCameraRecording = () => {
    if (camRecorderRef.current && camRecorderRef.current.state === 'recording') {
      camRecorderRef.current.stop();
    }
  };

  const handlePickSample = (url: string) => {
    setMediaError(null);
    setMediaItems((prev) => {
      if (mode !== 'post') return [{ url, mediaType: 'image' }];
      const exists = prev.some((item) => item.url === url);
      if (exists) return prev.filter((item) => item.url !== url);
      return [...prev, { url, mediaType: 'image' as const }].slice(0, 5);
    });
  };

  const handleProceedFromSamples = () => {
    if (mediaItems.length === 0) return;
    setActiveIdx(0);
    if (mode === 'story' || mode === 'reel') setAspectRatio('9:16');
    setStep('edit');
  };

  const filterCss = buildFilterString(adjustments);
  const activeItem = mediaItems[activeIdx];
  const isActiveVideo = activeItem?.mediaType === 'video';

  const handlePublishTextPost = () => {
    if (isPublishing || !caption.trim()) return;
    setIsPublishing(true);
    try {
      const ok = publishPost({
        mediaUrls: [],
        mediaAssets: [],
        postType: 'text',
        textStyle: textPostStyle,
        caption,
        location,
        category,
        aspectRatio: '1:1',
        isReel: false,
        sensitiveContent,
      });
      if (ok) {
        resetAndClose();
      }
    } finally {
      setIsPublishing(false);
    }
  };

  const handlePublishTemplateStory = () => {
    if (isPublishing || !caption.trim()) return;
    const tpl = getStoryTemplateById(storyTemplateId);
    setIsPublishing(true);
    try {
      const ok = publishStory({
        mediaUrl: '',
        storyType: 'text',
        templateId: tpl.id,
        templateBg: tpl.bgStyle,
        templateTextColor: tpl.textColor,
        caption,
        location,
        musicUrl: storyMusicUrl || undefined,
        musicTitle: storyMusicUrl ? storyMusicTitle.trim() || 'Música MP3' : undefined,
        sensitiveContent,
      });
      if (ok) {
        resetAndClose();
      }
    } finally {
      setIsPublishing(false);
    }
  };

  const handlePublish = async () => {
    if (mediaItems.length === 0 || isPublishing) return;
    setIsPublishing(true);
    try {
      const targetRatio = mode === 'story' || mode === 'reel' ? '9:16' : aspectRatio;
      const s3Ready =
        mediaDeliveryStatus?.storageProvider === 'aws-s3' ||
        mediaDeliveryStatus?.storageProvider === 'cloudflare-cdn' ||
        mediaDeliveryStatus?.storageProvider === 'shardcloud-cdn' ||
        Boolean(mediaDeliveryStatus?.cloudflareActive) ||
        Boolean(mediaDeliveryStatus?.shardCloudCdn?.enabled) ||
        Boolean(getConfiguredS3ApiBaseUrl());

      const renderedAssets = await Promise.all(
        mediaItems.map(async (item, idx) => {
          if (item.mediaType === 'video') {
            return {
              url: item.url,
              mediaType: 'video' as const,
              durationSec: item.durationSec,
              filterCss: filterCss || undefined,
            };
          }

          const isAlreadyHostedUrl =
            /^https?:\/\//i.test(item.url) ||
            item.url.startsWith('/api/media/') ||
            item.url.startsWith('/cdn/media/');
          if (!filterCss && isAlreadyHostedUrl) {
            return {
              url: item.url,
              mediaType: 'image' as const,
            };
          }

          let processed = item.url;
          try {
            processed = await renderFilteredImage(item.url, filterCss, targetRatio);
          } catch {
            processed = item.url;
          }

          if (s3Ready && processed.startsWith('data:image/')) {
            try {
              const blob = await fetch(processed).then((r) => r.blob());
              const s3Uploaded = await uploadMediaWithS3(blob, `lumina-post-${idx + 1}.jpg`);
              if (s3Uploaded?.url) {
                processed = s3Uploaded.url;
              }
            } catch {
              // Keep processed data URI if re-upload fails
            }
          }

          return {
            url: processed,
            mediaType: 'image' as const,
          };
        })
      );

      let ok = true;
      if (mode === 'story') {
        const primaryAsset = renderedAssets[0];
        ok = publishStory({
          mediaUrl: primaryAsset.url,
          mediaType: primaryAsset.mediaType,
          durationSec: primaryAsset.durationSec,
          storyType: 'media',
          caption,
          location,
          musicUrl: storyMusicUrl || undefined,
          musicTitle: storyMusicUrl ? storyMusicTitle.trim() || 'Música MP3' : undefined,
          sensitiveContent,
        });
      } else {
        ok = publishPost({
          mediaUrls: renderedAssets.map((a) => a.url),
          mediaAssets: renderedAssets,
          postType: 'media',
          caption,
          location,
          category,
          aspectRatio: targetRatio,
          isReel: mode === 'reel',
          audioTrack: mode === 'reel' ? audioTrack : undefined,
          sensitiveContent,
        });
      }
      if (ok) {
        resetAndClose();
      }
    } catch {
      showToast('Não foi possível processar a mídia');
    } finally {
      setIsPublishing(false);
    }
  };

  const previewRatioClass =
    mode === 'story' || mode === 'reel'
      ? 'aspect-[9/16] max-h-[380px] sm:max-h-[460px]'
      : aspectRatio === '1:1'
      ? 'aspect-square'
      : aspectRatio === '16:9'
      ? 'aspect-video'
      : 'aspect-[4/5]';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-0 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Estúdio de criação"
      onClick={resetAndClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-4xl flex-col overflow-hidden bg-white dark:bg-zinc-950 sm:h-auto sm:max-h-[90vh] sm:rounded-2xl sm:border sm:border-zinc-200 dark:sm:border-zinc-800"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
          {step !== 'pick' ? (
            <button
              type="button"
              onClick={() => setStep(step === 'details' ? 'edit' : 'pick')}
              className="text-sm font-medium text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white"
            >
              Voltar
            </button>
          ) : (
            <div className="w-12" />
          )}

          <h2 className="text-base font-semibold text-zinc-950 dark:text-zinc-100">
            {step === 'pick'
              ? mode === 'text'
                ? 'Publicar texto no feed'
                : mode === 'story' && storyComposerTab === 'template'
                ? 'Criar Story com template'
                : 'Criar novo conteúdo'
              : step === 'edit'
              ? isActiveVideo
                ? 'Filtros e prévia do vídeo'
                : 'Filtros e recorte'
              : mode === 'story'
              ? 'Publicar Story'
              : mode === 'reel'
              ? 'Novo Reel'
              : 'Nova publicação'}
          </h2>

          <div className="flex items-center gap-2">
            {step === 'pick' && mode === 'text' && (
              <button
                type="button"
                disabled={isPublishing || !caption.trim()}
                onClick={handlePublishTextPost}
                className="rounded-lg bg-sky-600 px-3.5 py-1.5 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
              >
                {isPublishing ? 'Publicando...' : 'Publicar texto'}
              </button>
            )}
            {step === 'pick' && mode === 'story' && storyComposerTab === 'template' && (
              <button
                type="button"
                disabled={isPublishing || uploadingAudio || !caption.trim()}
                onClick={handlePublishTemplateStory}
                className="rounded-lg bg-sky-600 px-3.5 py-1.5 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
              >
                {isPublishing ? 'Publicando...' : 'Publicar Story'}
              </button>
            )}
            {step === 'edit' && (
              <button
                type="button"
                disabled={isActiveVideo && previewVideoError}
                onClick={() => setStep('details')}
                className="rounded-lg bg-sky-600 px-3.5 py-1.5 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
              >
                Avançar
              </button>
            )}
            {step === 'details' && (
              <button
                type="button"
                disabled={isPublishing || uploadingAudio}
                onClick={handlePublish}
                className="rounded-lg bg-sky-600 px-3.5 py-1.5 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
              >
                {isPublishing ? 'Publicando...' : 'Compartilhar'}
              </button>
            )}
            <button
              type="button"
              onClick={resetAndClose}
              aria-label="Fechar estúdio"
              className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-900"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <input
          ref={musicInputRef}
          type="file"
          accept=".mp3,audio/mpeg,audio/mp3,audio/*"
          onChange={handleStoryMusicFileChange}
          className="hidden"
        />

        {/* Step 1: Pick Mode & Media */}
        {step === 'pick' && (
          <div className="flex-1 overflow-y-auto p-5 sm:p-6">
            {/* Format Switcher */}
            <div
              className={`mx-auto mb-6 grid max-w-lg gap-1 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-900 ${
                textPostsEnabled ? 'grid-cols-4' : 'grid-cols-3'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  stopCamera();
                  setMode('post');
                  setMediaError(null);
                }}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-colors ${
                  mode === 'post'
                    ? 'bg-white text-zinc-950 shadow-xs dark:bg-zinc-800 dark:text-white'
                    : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400'
                }`}
              >
                <Layers className="h-4 w-4" />
                <span>Publicação</span>
              </button>
              {textPostsEnabled && (
                <button
                  type="button"
                  onClick={() => {
                    stopCamera();
                    setMode('text');
                    setMediaError(null);
                  }}
                  className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-colors ${
                    mode === 'text'
                      ? 'bg-white text-zinc-950 shadow-xs dark:bg-zinc-800 dark:text-white'
                      : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400'
                  }`}
                >
                  <Type className="h-4 w-4" />
                  <span>Texto</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  stopCamera();
                  setMode('story');
                  setMediaError(null);
                }}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-colors ${
                  mode === 'story'
                    ? 'bg-white text-zinc-950 shadow-xs dark:bg-zinc-800 dark:text-white'
                    : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400'
                }`}
              >
                <Sparkles className="h-4 w-4" />
                <span>Story</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  stopCamera();
                  setMode('reel');
                  setMediaError(null);
                }}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-colors ${
                  mode === 'reel'
                    ? 'bg-white text-zinc-950 shadow-xs dark:bg-zinc-800 dark:text-white'
                    : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400'
                }`}
              >
                <Film className="h-4 w-4" />
                <span>Reel</span>
              </button>
            </div>

            {mediaError && (
              <div className="mb-4 flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{mediaError}</span>
              </div>
            )}

            {uploadingMedia && (
              <div
                className="mb-5 rounded-2xl border border-sky-500/30 bg-sky-50/90 p-4 dark:border-sky-500/25 dark:bg-sky-950/30"
                role="status"
                aria-live="polite"
              >
                <div className="mb-2 flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin text-sky-600 dark:text-sky-400" />
                    <span className="truncate text-xs font-semibold text-sky-950 dark:text-sky-100">
                      {uploadStage ||
                        (mediaDeliveryStatus?.storageProvider === 'aws-s3' ||
                        Boolean(getConfiguredS3ApiBaseUrl())
                          ? `Enviando mídia para S3 (${mediaDeliveryStatus?.bucket || 'S3'})`
                          : 'Enviando mídia para o CDN da ShardCloud')}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="font-mono text-xs font-bold text-sky-700 tabular-nums dark:text-sky-300">
                      {uploadProgress}%
                    </span>
                    <button
                      type="button"
                      onClick={cancelS3Upload}
                      className="rounded-lg border border-sky-300 px-2 py-0.5 text-[11px] font-semibold text-sky-900 hover:bg-sky-100 dark:border-sky-700 dark:text-sky-200 dark:hover:bg-sky-900/60"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>

                <div
                  role="progressbar"
                  aria-label="Progresso do envio para Amazon S3"
                  aria-valuenow={uploadProgress}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="h-2.5 w-full overflow-hidden rounded-full bg-sky-200/80 dark:bg-sky-900/60"
                >
                  <div
                    className="h-full rounded-full bg-sky-600 transition-[width] duration-200 ease-out dark:bg-sky-400"
                    style={{ width: `${Math.min(100, Math.max(4, uploadProgress))}%` }}
                  />
                </div>

                <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-sky-800/80 dark:text-sky-200/80">
                  <span className="truncate">
                    {uploadStage || 'Processando arquivo...'}
                  </span>
                  {uploadTotalBytes > 0 && (
                    <span className="shrink-0 font-mono tabular-nums">
                      {formatMegabytes(uploadLoadedBytes)} / {formatMegabytes(uploadTotalBytes)}
                    </span>
                  )}
                </div>
              </div>
            )}

            {mode === 'text' ? (
              <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                {/* Interactive Colored Canvas — Type directly inside the card */}
                {(() => {
                  const themeCfg = getTextPostTheme(textPostStyle);
                  return (
                    <div className="flex flex-col justify-center">
                      <div className="mb-2 flex items-center justify-between">
                        <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                          Digite diretamente no cartão colorido
                        </p>
                        <span className="text-[11px] font-medium text-zinc-400 tabular-nums">
                          {caption.length}/2200
                        </span>
                      </div>
                      <div
                        className={`flex min-h-[290px] flex-col justify-between rounded-2xl p-6 transition-all ${themeCfg.cardClass}`}
                      >
                        <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider">
                          <span className={themeCfg.mutedClass}>{category}</span>
                          {location.trim() && (
                            <span className={`inline-flex items-center gap-1 ${themeCfg.mutedClass}`}>
                              <MapPin className="h-3 w-3" />
                              {location.trim()}
                            </span>
                          )}
                        </div>
                        <textarea
                          rows={6}
                          maxLength={2200}
                          value={caption}
                          onChange={(e) => setCaption(e.target.value)}
                          placeholder="Toque aqui para digitar sua ideia, #hashtag ou @menção..."
                          className={`my-4 w-full flex-1 resize-none bg-transparent font-serif text-lg leading-relaxed focus:outline-none sm:text-xl ${themeCfg.textClass}`}
                        />
                        <div className={`flex items-center justify-between text-xs ${themeCfg.mutedClass}`}>
                          <span>Publicação de texto · Lumina</span>
                          <span>{themeCfg.label}</span>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* Text Post Controls — Vivid Colors & Metadata */}
                <div className="space-y-4">
                  <div>
                    <p className="mb-2 text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                      Cores vivas e estilos de fundo
                    </p>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {TEXT_POST_THEMES.map((themeOption) => {
                        const active = textPostStyle === themeOption.id;
                        return (
                          <button
                            key={themeOption.id}
                            type="button"
                            onClick={() => setTextPostStyle(themeOption.id)}
                            className={`flex min-h-[42px] items-center gap-2 rounded-xl border px-2.5 py-1.5 text-left text-xs font-semibold transition-all ${
                              active
                                ? 'border-sky-500 bg-sky-50 text-sky-800 ring-2 ring-sky-500/20 dark:bg-sky-950/40 dark:text-sky-200'
                                : 'border-zinc-200 text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900'
                            }`}
                          >
                            <span
                              className={`h-5 w-5 shrink-0 rounded-full shadow-xs ${themeOption.swatchClass}`}
                            />
                            <span className="truncate">{themeOption.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                        <MapPin className="h-3.5 w-3.5" />
                        <span>Localização (opcional)</span>
                      </label>
                      <input
                        type="text"
                        value={location}
                        onChange={(e) => setLocation(e.target.value)}
                        placeholder="Ex: São Paulo, Brasil"
                        className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-900 focus:border-zinc-400 focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                        Categoria no Explorar
                      </label>
                      <select
                        value={category}
                        onChange={(e) => setCategory(e.target.value as PostCategory)}
                        className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-900 focus:border-zinc-400 focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                      >
                        {CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {siteMeta.contentModeration?.violentContentMode === 'cover' && (
                    <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-zinc-50/70 px-3 py-2.5 text-xs dark:border-zinc-800 dark:bg-zinc-900/50">
                      <span className="font-medium text-zinc-700 dark:text-zinc-300">
                        Marcar como conteúdo sensível / violento (aplicar cobertura no feed)
                      </span>
                      <input
                        type="checkbox"
                        checked={sensitiveContent}
                        onChange={(e) => setSensitiveContent(e.target.checked)}
                        className="h-4 w-4 accent-amber-600"
                      />
                    </label>
                  )}
                </div>
              </div>
            ) : (
              <>
                {mode === 'story' && storyTemplatesEnabled && (
                  <div className="mx-auto mb-5 flex max-w-xs items-center gap-1 rounded-xl border border-zinc-200 bg-zinc-50 p-1 dark:border-zinc-800 dark:bg-zinc-900/70">
                    <button
                      type="button"
                      onClick={() => setStoryComposerTab('photo')}
                      className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition-colors ${
                        storyComposerTab === 'photo'
                          ? 'bg-white text-zinc-950 shadow-xs dark:bg-zinc-800 dark:text-white'
                          : 'text-zinc-600 dark:text-zinc-400'
                      }`}
                    >
                      <ImagePlus className="h-3.5 w-3.5" />
                      <span>{storyMusicEnabled ? 'Foto / Vídeo + MP3' : 'Foto / Vídeo'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        stopCamera();
                        setStoryComposerTab('template');
                      }}
                      className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition-colors ${
                        storyComposerTab === 'template'
                          ? 'bg-white text-zinc-950 shadow-xs dark:bg-zinc-800 dark:text-white'
                          : 'text-zinc-600 dark:text-zinc-400'
                      }`}
                    >
                      <Palette className="h-3.5 w-3.5" />
                      <span>Template colorido</span>
                    </button>
                  </div>
                )}

                {mode === 'story' && storyTemplatesEnabled && storyComposerTab === 'template' ? (
                  <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                    {(() => {
                      const activeTpl = getStoryTemplateById(storyTemplateId);
                      return (
                        <div className="flex flex-col items-center justify-center">
                          <div
                            className="relative flex aspect-[9/16] max-h-[380px] w-full max-w-[230px] flex-col items-center justify-center overflow-hidden rounded-2xl p-5 text-center shadow-md"
                            style={{
                              background: activeTpl.bgStyle,
                              color: activeTpl.textColor,
                            }}
                          >
                            {storyMusicUrl && (
                              <div className="absolute top-3 right-3 left-3 flex items-center justify-center gap-1.5 rounded-full bg-black/30 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-sm">
                                <Music className="h-3 w-3 shrink-0" />
                                <span className="truncate">
                                  {storyMusicTitle || 'Música MP3'}
                                </span>
                              </div>
                            )}
                            <p className="whitespace-pre-wrap break-words font-serif text-lg font-semibold leading-snug">
                              {caption.trim() || 'Digite sua mensagem no Story...'}
                            </p>
                            {location.trim() && (
                              <span className="mt-4 inline-flex items-center gap-1 rounded-full bg-black/25 px-2.5 py-0.5 text-[11px] font-medium text-white">
                                <MapPin className="h-3 w-3" />
                                {location.trim()}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })()}

                    <div className="space-y-4">
                      <div>
                        <p className="mb-2 text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                          Cor do template
                        </p>
                        <div className="flex flex-wrap gap-2.5">
                          {STORY_COLOR_TEMPLATES.map((tpl) => {
                            const selected = tpl.id === storyTemplateId;
                            return (
                              <button
                                key={tpl.id}
                                type="button"
                                onClick={() => setStoryTemplateId(tpl.id)}
                                title={tpl.label}
                                className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-all ${
                                  selected
                                    ? 'border-sky-500 ring-2 ring-sky-500/25 dark:text-white'
                                    : 'border-zinc-200 text-zinc-700 hover:border-zinc-400 dark:border-zinc-800 dark:text-zinc-300'
                                }`}
                              >
                                <span
                                  className="h-4 w-4 rounded-full border border-white/30"
                                  style={{ background: tpl.previewSwatch }}
                                />
                                <span>{tpl.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div>
                        <label className="mb-1.5 block text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                          Texto no Story
                        </label>
                        <textarea
                          rows={4}
                          maxLength={300}
                          value={caption}
                          onChange={(e) => setCaption(e.target.value)}
                          placeholder="Digite o texto que aparecerá sobre o template colorido..."
                          className="w-full resize-none rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-sm text-zinc-900 focus:border-zinc-400 focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                        />
                        <p className="mt-1 text-right text-[11px] text-zinc-400 tabular-nums">
                          {caption.length}/300
                        </p>
                      </div>

                      <div>
                        <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                          <MapPin className="h-3.5 w-3.5" />
                          <span>Localização (opcional)</span>
                        </label>
                        <input
                          type="text"
                          value={location}
                          onChange={(e) => setLocation(e.target.value)}
                          placeholder="Ex: Rio de Janeiro, Brasil"
                          className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-900 focus:border-zinc-400 focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                        />
                      </div>

                      {/* MP3 Music Upload for Template Story */}
                      {storyMusicEnabled && (
                        <div className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-50/80 p-3 dark:border-zinc-800 dark:bg-zinc-900/50">
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                              <Music className="h-3.5 w-3.5 text-sky-500" />
                              <span>Música MP3 (opcional)</span>
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={uploadingAudio}
                                onClick={() => musicInputRef.current?.click()}
                                className="inline-flex h-7 items-center gap-1 rounded-lg bg-zinc-900 px-2.5 text-[11px] font-semibold text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-white dark:text-zinc-950"
                              >
                                <Upload className="h-3 w-3" />
                                <span>
                                  {uploadingAudio
                                    ? `Enviando ${audioUploadProgress}%`
                                    : storyMusicUrl
                                    ? 'Trocar MP3'
                                    : 'Selecionar MP3'}
                                </span>
                              </button>
                              {storyMusicUrl && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setStoryMusicUrl('');
                                    setStoryMusicTitle('');
                                  }}
                                  aria-label="Remover música"
                                  className="flex h-7 w-7 items-center justify-center rounded-lg border border-zinc-200 text-zinc-500 hover:text-rose-600 dark:border-zinc-700"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                          {storyMusicUrl && (
                            <div className="space-y-2 pt-1">
                              <input
                                type="text"
                                value={storyMusicTitle}
                                onChange={(e) => setStoryMusicTitle(e.target.value)}
                                placeholder="Nome da música..."
                                className="h-8 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                              />
                              <audio
                                src={resolvePlayableMediaUrl(storyMusicUrl)}
                                controls
                                className="h-8 w-full"
                              />
                            </div>
                          )}
                        </div>
                      )}

                      {siteMeta.contentModeration?.violentContentMode === 'cover' && (
                        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-zinc-50/70 px-3 py-2.5 text-xs dark:border-zinc-800 dark:bg-zinc-900/50">
                          <span className="font-medium text-zinc-700 dark:text-zinc-300">
                            Marcar como conteúdo sensível / violento (cobrir com aviso)
                          </span>
                          <input
                            type="checkbox"
                            checked={sensitiveContent}
                            onChange={(e) => setSensitiveContent(e.target.checked)}
                            className="h-4 w-4 accent-amber-600"
                          />
                        </label>
                      )}
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Unified Live Dual Camera (Front / Rear) for Feed, Reels, and Stories */}
                    {camOpen ? (
                      <div className="mb-6 overflow-hidden rounded-2xl border border-zinc-200 bg-black dark:border-zinc-800">
                        <div
                          className={`relative mx-auto w-full bg-black ${
                            mode === 'post'
                              ? 'aspect-[4/5] max-h-[360px] max-w-[300px]'
                              : 'aspect-[9/16] max-h-[360px] max-w-[260px]'
                          }`}
                        >
                          <video
                            ref={camVideoRef}
                            autoPlay
                            muted
                            playsInline
                            className={`h-full w-full object-cover ${
                              camFacing === 'user' ? '-scale-x-100' : ''
                            }`}
                          />
                          <div className="absolute top-3 right-3 left-3 flex items-center justify-between gap-2 text-xs font-semibold text-white">
                            {camMode === 'video' ? (
                              <span className="rounded-md bg-black/65 px-2.5 py-1 font-mono tabular-nums">
                                {camSec}s / {activeMaxVideoDurationSec}s
                              </span>
                            ) : (
                              <span className="rounded-md bg-black/65 px-2.5 py-1">
                                {camFacing === 'user' ? 'Câmera frontal' : 'Câmera traseira'}
                              </span>
                            )}
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={camRecording || camSwitching}
                                onClick={switchCameraFacing}
                                aria-label="Alternar câmera frontal e traseira"
                                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-black/65 px-2.5 py-1 text-xs font-semibold text-white hover:bg-black/85 disabled:opacity-45"
                              >
                                <SwitchCamera className="h-4 w-4" />
                                <span>{camFacing === 'user' ? 'Traseira' : 'Frontal'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={stopCamera}
                                className="min-h-[36px] rounded-lg bg-black/65 px-2.5 py-1 hover:bg-black/85"
                              >
                                Fechar
                              </button>
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-col items-center gap-3 bg-zinc-950 p-3.5">
                          {(mode === 'reel' || mode === 'story') && (
                            <div className="flex items-center gap-1.5 rounded-xl bg-zinc-900 p-1">
                              <button
                                type="button"
                                disabled={camRecording}
                                onClick={() => handleCamModeChange('photo')}
                                className={`min-h-[36px] rounded-lg px-3.5 text-xs font-semibold transition-colors ${
                                  camMode === 'photo'
                                    ? 'bg-white text-zinc-950'
                                    : 'text-zinc-300 hover:text-white'
                                } disabled:opacity-50`}
                              >
                                Foto
                              </button>
                              {activeVideoAllowed && (
                                <button
                                  type="button"
                                  disabled={camRecording}
                                  onClick={() => handleCamModeChange('video')}
                                  className={`min-h-[36px] rounded-lg px-3.5 text-xs font-semibold transition-colors ${
                                    camMode === 'video'
                                      ? 'bg-white text-zinc-950'
                                      : 'text-zinc-300 hover:text-white'
                                  } disabled:opacity-50`}
                                >
                                  Vídeo ({activeMaxVideoDurationSec}s)
                                </button>
                              )}
                            </div>
                          )}

                          <div className="flex flex-wrap items-center justify-center gap-2.5">
                            {camMode === 'photo' ? (
                              <>
                                <button
                                  type="button"
                                  disabled={camSwitching}
                                  onClick={captureCameraPhoto}
                                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-white px-5 text-xs font-bold text-zinc-950 hover:bg-zinc-200 disabled:opacity-50"
                                >
                                  <Camera className="h-4 w-4" />
                                  <span>
                                    {mode === 'post'
                                      ? `Tirar foto (${mediaItems.length}/5)`
                                      : 'Tirar foto'}
                                  </span>
                                </button>
                                {mode === 'post' && mediaItems.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      stopCamera();
                                      setActiveIdx(0);
                                      setStep('edit');
                                    }}
                                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-sky-600 px-4 text-xs font-semibold text-white hover:bg-sky-700"
                                  >
                                    <Check className="h-4 w-4" />
                                    <span>Avançar ({mediaItems.length})</span>
                                  </button>
                                )}
                              </>
                            ) : camRecording ? (
                              <button
                                type="button"
                                onClick={stopCameraRecording}
                                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-rose-600 px-5 text-xs font-semibold text-white hover:bg-rose-700"
                              >
                                <Square className="h-3.5 w-3.5 fill-white" />
                                <span>Parar e usar vídeo ({camSec}s)</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={camSwitching}
                                onClick={startCameraRecording}
                                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-sky-600 px-5 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                              >
                                <Video className="h-4 w-4" />
                                <span>Iniciar gravação (máx {activeMaxVideoDurationSec}s)</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="mb-6">
                        <input
                          ref={videoInputRef}
                          type="file"
                          accept="video/mp4,video/webm,video/quicktime,video/x-m4v,video/ogg,.mp4,.webm,.mov,.m4v,.ogv"
                          onChange={handleVideoFileOnly}
                          className="hidden"
                        />

                        <S3ImageUploadField
                          key={`${mode}-${isCreateOpen ? 'open' : 'closed'}`}
                          multiple={mode === 'post'}
                          maxFiles={mode === 'post' ? 5 : 1}
                          maxImageSizeMB={15}
                          disabled={uploadingMedia}
                          mediaDeliveryStatus={mediaDeliveryStatus}
                          title={
                            mode === 'reel'
                              ? 'Envie um vídeo curto ou foto para o seu Reel'
                              : mode === 'story'
                              ? 'Envie uma foto ou vídeo para o seu Story'
                              : 'Envie fotos da galeria ou câmera para o feed'
                          }
                          subtitle={
                            mode === 'reel'
                              ? allowVideoReels
                                ? `Vídeos até ${maxVideoSizeMB} MB e máx. ${maxReelDurationSec}s (MP4, WebM, MOV) ou fotos (câmera frontal e traseira)`
                                : 'Vídeos nos Reels desativados pelo administrador — fotos da galeria ou câmera'
                              : mode === 'post'
                              ? 'Escolha até 5 imagens (JPG, PNG, WebP até 15 MB) ou fotografe com a câmera frontal/traseira'
                              : allowVideoStories
                              ? `Fotos até 15 MB ou vídeos até ${maxStoryVideoSizeMB} MB e máx. ${maxStoryVideoDurationSec}s${
                                  storyMusicEnabled ? ' · MP3 opcional' : ''
                                }`
                              : 'Vídeos nos Stories desativados pelo administrador — apenas fotos no momento'
                          }
                          buttonLabel={mode === 'reel' || mode === 'story' ? 'Selecionar foto' : 'Selecionar imagens'}
                          continueLabel="Avançar para filtros"
                          onImagesUploaded={handleS3ImagesUploaded}
                          onContinue={handleS3ImagesContinue}
                          onError={(msg) => setMediaError(msg)}
                          extraActions={
                            <>
                              {mode === 'post' && (
                                <button
                                  type="button"
                                  disabled={uploadingMedia}
                                  onClick={() => openDeviceCamera('environment', 'photo')}
                                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-zinc-300 bg-white px-4 text-sm font-semibold text-zinc-900 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
                                >
                                  <Camera className="h-4 w-4" />
                                  <span>Abrir câmera</span>
                                </button>
                              )}
                              {(mode === 'reel' || mode === 'story') && activeVideoAllowed && (
                                <button
                                  type="button"
                                  disabled={uploadingMedia}
                                  onClick={() => videoInputRef.current?.click()}
                                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-sky-600 px-5 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                                >
                                  <Film className="h-4 w-4" />
                                  <span>
                                    {uploadingMedia
                                      ? 'Enviando...'
                                      : mode === 'story'
                                      ? 'Selecionar vídeo'
                                      : 'Selecionar vídeo curto'}
                                  </span>
                                </button>
                              )}
                              {(mode === 'reel' || mode === 'story') && (
                                <button
                                  type="button"
                                  disabled={uploadingMedia}
                                  onClick={() =>
                                    openDeviceCamera(
                                      'user',
                                      activeVideoAllowed ? 'video' : 'photo'
                                    )
                                  }
                                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-zinc-300 bg-white px-4 text-sm font-semibold text-zinc-900 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
                                >
                                  <Camera className="h-4 w-4" />
                                  <span>Câmera (Foto / Vídeo)</span>
                                </button>
                              )}
                            </>
                          }
                        />
                      </div>
                    )}

                    {/* Curated Studio Picker */}
                    <div>
                      <div className="mb-3 flex items-center justify-between">
                        <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                          Ou escolha do acervo do estúdio
                        </h3>
                        {mediaItems.length > 0 && (
                          <button
                            type="button"
                            onClick={handleProceedFromSamples}
                            className="rounded-lg bg-sky-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-700"
                          >
                            Editar selecionadas ({mediaItems.length})
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-6">
                        {STUDIO_SAMPLE_IMAGES.map((sample) => {
                          const selectedIndex = mediaItems.findIndex((i) => i.url === sample.url);
                          const isSelected = selectedIndex >= 0;
                          return (
                            <button
                              key={sample.url}
                              type="button"
                              onClick={() => handlePickSample(sample.url)}
                              className={`group relative aspect-square overflow-hidden rounded-xl border-2 transition-all ${
                                isSelected
                                  ? 'border-sky-500 ring-2 ring-sky-500/30'
                                  : 'border-transparent hover:border-zinc-300 dark:hover:border-zinc-700'
                              }`}
                            >
                              <MediaImage
                                src={sample.url}
                                alt={sample.label}
                                className="h-full w-full object-cover"
                              />
                              {isSelected && (
                                <span className="absolute top-1.5 right-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-sky-600 text-xs font-bold text-white">
                                  {mode === 'post' ? selectedIndex + 1 : <Check className="h-3.5 w-3.5" />}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        )}

        {/* Step 2 & 3: Studio Preview + Filter Engine or Details */}
        {(step === 'edit' || step === 'details') && (
          <div className="flex min-h-0 flex-1 flex-col md:flex-row">
            {/* Live Preview Pane */}
            <div className="flex flex-1 flex-col items-center justify-center bg-zinc-100 p-4 dark:bg-zinc-900/70">
              <div
                className={`relative w-full max-w-[380px] overflow-hidden rounded-xl bg-black shadow-sm ${previewRatioClass}`}
              >
                {isActiveVideo ? (
                  previewVideoError ? (
                    <div className="flex h-full w-full flex-col items-center justify-center bg-zinc-950 px-5 text-center text-white">
                      <AlertCircle className="mb-2 h-7 w-7 text-amber-400" />
                      <p className="text-xs font-semibold">
                        O navegador não conseguiu decodificar este formato de vídeo
                      </p>
                      <p className="mt-1 text-[11px] text-zinc-400">
                        Recomendamos exportar o vídeo em MP4 (H.264 + AAC) ou WebM para máxima compatibilidade.
                      </p>
                    </div>
                  ) : (
                    <video
                      src={resolvePlayableMediaUrl(activeItem.url)}
                      controls
                      playsInline
                      loop
                      onError={() => setPreviewVideoError(true)}
                      className="h-full w-full object-cover transition-all duration-150"
                      style={{ filter: filterCss || 'none' }}
                    />
                  )
                ) : (
                  <MediaImage
                    src={activeItem?.url}
                    alt="Pré-visualização da edição"
                    className="h-full w-full object-cover transition-all duration-150"
                    style={{ filter: filterCss || 'none' }}
                  />
                )}
              </div>

              {mediaItems.length > 1 && (
                <div className="mt-3 flex items-center gap-2">
                  {mediaItems.map((item, idx) => (
                    <button
                      key={`${item.url}_${idx}`}
                      type="button"
                      onClick={() => setActiveIdx(idx)}
                      className={`h-11 w-11 overflow-hidden rounded-lg border-2 ${
                        idx === activeIdx
                          ? 'border-sky-500'
                          : 'border-transparent opacity-60 hover:opacity-100'
                      }`}
                    >
                      <MediaImage
                        src={item.url}
                        alt={`Slide ${idx + 1}`}
                        className="h-full w-full object-cover"
                        style={{ filter: filterCss || 'none' }}
                      />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Right Controls */}
            <div className="w-full overflow-y-auto border-t border-zinc-200 p-4 dark:border-zinc-800 md:w-[340px] md:border-t-0 md:border-l">
              {step === 'edit' ? (
                <div className="space-y-5">
                  {mode === 'post' && (
                    <div>
                      <p className="mb-2 text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                        Proporção do recorte
                      </p>
                      <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-900">
                        {(['4:5', '1:1', '16:9'] as const).map((ratio) => (
                          <button
                            key={ratio}
                            type="button"
                            onClick={() => setAspectRatio(ratio)}
                            className={`rounded-lg py-1.5 text-xs font-semibold tabular-nums transition-colors ${
                              aspectRatio === ratio
                                ? 'bg-white text-zinc-950 shadow-xs dark:bg-zinc-800 dark:text-white'
                                : 'text-zinc-600 dark:text-zinc-400'
                            }`}
                          >
                            {ratio}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Edit Mode Tabs */}
                  <div className="flex border-b border-zinc-200 dark:border-zinc-800">
                    <button
                      type="button"
                      onClick={() => setEditTab('filters')}
                      className={`flex-1 border-b-2 py-2 text-xs font-semibold ${
                        editTab === 'filters'
                          ? 'border-zinc-950 text-zinc-950 dark:border-white dark:text-white'
                          : 'border-transparent text-zinc-500'
                      }`}
                    >
                      Filtros
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditTab('adjust')}
                      className={`flex flex-1 items-center justify-center gap-1.5 border-b-2 py-2 text-xs font-semibold ${
                        editTab === 'adjust'
                          ? 'border-zinc-950 text-zinc-950 dark:border-white dark:text-white'
                          : 'border-transparent text-zinc-500'
                      }`}
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" />
                      <span>Ajustes</span>
                    </button>
                  </div>

                  {editTab === 'filters' ? (
                    <div className="grid grid-cols-3 gap-2.5">
                      {FILTER_PRESETS.map((preset) => {
                        const active = adjustments.preset === preset.id;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() =>
                              setAdjustments((prev) => ({ ...prev, preset: preset.id }))
                            }
                            className="flex flex-col items-center gap-1.5"
                          >
                            <div
                              className={`aspect-square w-full overflow-hidden rounded-xl border-2 bg-zinc-900 ${
                                active ? 'border-sky-500' : 'border-transparent'
                              }`}
                            >
                              {isActiveVideo ? (
                                <video
                                  src={resolvePlayableMediaUrl(activeItem.url)}
                                  muted
                                  playsInline
                                  preload="metadata"
                                  className="h-full w-full object-cover"
                                  style={{ filter: preset.css || 'none' }}
                                />
                              ) : (
                                <MediaImage
                                  src={activeItem?.url}
                                  alt={preset.name}
                                  className="h-full w-full object-cover"
                                  style={{ filter: preset.css || 'none' }}
                                />
                              )}
                            </div>
                            <span
                              className={`text-xs ${
                                active
                                  ? 'font-semibold text-sky-600 dark:text-sky-400'
                                  : 'text-zinc-600 dark:text-zinc-400'
                              }`}
                            >
                              {preset.name}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {[
                        {
                          key: 'brightness' as const,
                          label: 'Brilho',
                          min: 60,
                          max: 140,
                        },
                        {
                          key: 'contrast' as const,
                          label: 'Contraste',
                          min: 60,
                          max: 140,
                        },
                        {
                          key: 'saturate' as const,
                          label: 'Saturação',
                          min: 20,
                          max: 180,
                        },
                        {
                          key: 'warmth' as const,
                          label: 'Temperatura',
                          min: -30,
                          max: 30,
                        },
                      ].map((slider) => (
                        <label key={slider.key} className="block space-y-1.5">
                          <div className="flex justify-between text-xs">
                            <span className="font-medium text-zinc-700 dark:text-zinc-300">
                              {slider.label}
                            </span>
                            <span className="font-mono text-zinc-500 tabular-nums">
                              {adjustments[slider.key]}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={slider.min}
                            max={slider.max}
                            value={adjustments[slider.key]}
                            onChange={(e) =>
                              setAdjustments((prev) => ({
                                ...prev,
                                [slider.key]: Number(e.target.value),
                              }))
                            }
                            className="w-full accent-sky-600"
                          />
                        </label>
                      ))}

                      <button
                        type="button"
                        onClick={() => setAdjustments(DEFAULT_ADJUSTMENTS)}
                        className="w-full rounded-lg border border-zinc-200 py-2 text-xs font-medium text-zinc-600 hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-900"
                      >
                        Redefinir ajustes
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                      Legenda
                    </label>
                    <textarea
                      rows={4}
                      maxLength={400}
                      value={caption}
                      onChange={(e) => setCaption(e.target.value)}
                      placeholder="Escreva uma legenda, use #hashtags ou @menções..."
                      className="w-full resize-none rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-sm text-zinc-900 focus:border-zinc-400 focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                    />
                    <p className="mt-1 text-right text-[11px] text-zinc-400 tabular-nums">
                      {caption.length}/400
                    </p>
                  </div>

                  <div>
                    <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                      <MapPin className="h-3.5 w-3.5" />
                      <span>Localização</span>
                    </label>
                    <input
                      type="text"
                      value={location}
                      onChange={(e) => setLocation(e.target.value)}
                      placeholder="Ex: São Paulo, Brasil"
                      className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-900 focus:border-zinc-400 focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                    />
                  </div>

                  {mode !== 'story' && (
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                        Categoria no Explorar
                      </label>
                      <select
                        value={category}
                        onChange={(e) => setCategory(e.target.value as PostCategory)}
                        className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-900 focus:border-zinc-400 focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                      >
                        {CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {mode === 'story' && storyMusicEnabled && (
                    <div className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-50/80 p-3 dark:border-zinc-800 dark:bg-zinc-900/50">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                          <Music className="h-3.5 w-3.5 text-sky-500" />
                          <span>Música MP3 na foto (opcional)</span>
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={uploadingAudio}
                            onClick={() => musicInputRef.current?.click()}
                            className="inline-flex h-7 items-center gap-1 rounded-lg bg-zinc-900 px-2.5 text-[11px] font-semibold text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-white dark:text-zinc-950"
                          >
                            <Upload className="h-3 w-3" />
                            <span>
                              {uploadingAudio
                                ? `Enviando ${audioUploadProgress}%`
                                : storyMusicUrl
                                ? 'Trocar MP3'
                                : 'Selecionar MP3'}
                            </span>
                          </button>
                          {storyMusicUrl && (
                            <button
                              type="button"
                              onClick={() => {
                                setStoryMusicUrl('');
                                setStoryMusicTitle('');
                              }}
                              aria-label="Remover música"
                              className="flex h-7 w-7 items-center justify-center rounded-lg border border-zinc-200 text-zinc-500 hover:text-rose-600 dark:border-zinc-700"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                      {storyMusicUrl && (
                        <div className="space-y-2 pt-1">
                          <input
                            type="text"
                            value={storyMusicTitle}
                            onChange={(e) => setStoryMusicTitle(e.target.value)}
                            placeholder="Nome da música..."
                            className="h-8 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                          />
                          <audio
                            src={resolvePlayableMediaUrl(storyMusicUrl)}
                            controls
                            className="h-8 w-full"
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {mode === 'reel' && (
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                        Trilha sonora
                      </label>
                      <input
                        type="text"
                        value={audioTrack}
                        onChange={(e) => setAudioTrack(e.target.value)}
                        className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-900 focus:border-zinc-400 focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                      />
                    </div>
                  )}

                  {siteMeta.contentModeration?.violentContentMode === 'cover' && (
                    <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-zinc-50/70 px-3 py-2.5 text-xs dark:border-zinc-800 dark:bg-zinc-900/50">
                      <span className="font-medium text-zinc-700 dark:text-zinc-300">
                        Marcar como conteúdo sensível / violento (cobrir com aviso)
                      </span>
                      <input
                        type="checkbox"
                        checked={sensitiveContent}
                        onChange={(e) => setSensitiveContent(e.target.checked)}
                        className="h-4 w-4 accent-amber-600"
                      />
                    </label>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

