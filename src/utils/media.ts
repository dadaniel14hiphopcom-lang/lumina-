import { MediaAsset } from '../types';

export function isVideoAsset(media?: Partial<MediaAsset> | null): boolean {
  if (!media?.url) return false;
  if (media.mediaType === 'video') return true;
  if (media.url.startsWith('data:video/')) return true;
  if (/\.(mp4|webm|mov|m4v|ogg|ogv|3gp|3g2|mkv|mpg)(\?|#|$)/i.test(media.url)) return true;
  return false;
}

/**
 * Rewrites /api/media/... URLs saved on another preview origin (e.g. ais-dev vs ais-pre)
 * to a relative path on the active origin so auth proxies do not block <video> playback.
 */
export function resolvePlayableMediaUrl(rawUrl?: string): string {
  const url = (rawUrl || '').trim();
  if (!url) return '';
  if (url.startsWith('data:') || url.startsWith('blob:')) {
    return url;
  }
  const configuredBase = getConfiguredS3ApiBaseUrl();
  if (url.startsWith('/')) {
    if ((url.startsWith('/api/media/') || url.startsWith('/cdn/media/')) && configuredBase) {
      return `${configuredBase}${url}`;
    }
    return url;
  }
  try {
    const parsed = new URL(url);
    const configuredOrigin = configuredBase ? new URL(configuredBase).origin : '';
    const isTransientPreviewOrigin =
      /^ais-(dev|pre)-/i.test(parsed.hostname) || parsed.hostname === 'localhost';
    if (
      parsed.pathname.startsWith('/api/media/') &&
      isTransientPreviewOrigin &&
      typeof window !== 'undefined' &&
      parsed.origin !== window.location.origin &&
      (!configuredOrigin || parsed.origin !== configuredOrigin)
    ) {
      return configuredBase
        ? `${configuredBase}${parsed.pathname}${parsed.search}`
        : `${parsed.pathname}${parsed.search}`;
    }
  } catch {
    // Keep original URL
  }
  return url;
}

export async function diagnoseVideoPlaybackError(
  playableSrc: string
): Promise<string> {
  if (!playableSrc) return 'Endereço do vídeo não encontrado.';
  if (playableSrc.startsWith('blob:')) {
    return 'Este vídeo expirou porque foi salvo apenas na sessão local anterior. Publique novamente para enviá-lo à nuvem.';
  }
  if (playableSrc.startsWith('/api/media/') || playableSrc.includes('/cdn/media/')) {
    try {
      const res = await fetch(playableSrc, {
        method: 'GET',
        headers: { Range: 'bytes=0-1' },
      });
      if (res.status === 404) {
        return 'Este vídeo antigo não existe mais no armazenamento do servidor/CDN. Publique o Reel novamente ou verifique o bucket S3 no Painel ADM.';
      }
      if (res.status === 503) {
        return 'As credenciais da Amazon AWS S3 não estão configuradas no servidor para reproduzir este vídeo.';
      }
    } catch {
      return 'Não foi possível conectar ao servidor para carregar este vídeo.';
    }
  }
  return 'O codec do vídeo não é compatível com este navegador ou o arquivo não pôde ser carregado.';
}

export interface ShardCloudCdnStatusInfo {
  enabled: boolean;
  fallbackOnS3Failure: boolean;
  cdnBaseUrl?: string;
  maxStorageGB: number;
  usedBytes: number;
  maxBytes: number;
  remainingBytes: number;
  usedPercent: number;
  fileCount: number;
}

export type CloudStorageProvider =
  | 'aws-cloudfront'
  | 'aws-s3'
  | 'google-cloud-storage'
  | 'cloudflare-cdn'
  | 'shardcloud-cdn'
  | 'server-disk';

export interface MediaStatusInfo {
  uploadAvailable: boolean;
  storageProvider:
    | 'aws-s3'
    | 'google-cloud-storage'
    | 'cloudflare-cdn'
    | 'shardcloud-cdn'
    | 'server-disk';
  awsCredentialsConfigured: boolean;
  s3Enabled: boolean;
  cloudFrontActive: boolean;
  cloudflareActive?: boolean;
  cloudflareCdnDomain?: string | null;
  region: string;
  bucket: string;
  endpoint?: string | null;
  protocolMode?: 's3-compatible-path-style' | 'aws-virtual-hosted';
  maxVideoSizeMB?: number;
  shardCloudCdn?: ShardCloudCdnStatusInfo;
}

export interface MediaUploadResult {
  url: string;
  storageProvider: CloudStorageProvider;
  fallbackFromS3?: boolean;
  sizeBytes?: number;
  originalSizeBytes?: number;
  fallbackNeeded: false;
}

export interface MediaUploadFallback {
  fallbackNeeded: true;
}

const S3_API_BASE_STORAGE_KEY = 'lumina_s3_api_base_url';

export function normalizeApiBaseUrl(raw?: string | null): string {
  const trimmed = (raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function getConfiguredS3ApiBaseUrl(): string {
  const envUrl =
    typeof import.meta !== 'undefined' &&
    import.meta.env &&
    typeof import.meta.env.VITE_S3_API_URL === 'string'
      ? normalizeApiBaseUrl(import.meta.env.VITE_S3_API_URL)
      : '';
  if (typeof window !== 'undefined') {
    try {
      const stored = normalizeApiBaseUrl(window.localStorage.getItem(S3_API_BASE_STORAGE_KEY));
      if (stored) return stored;
    } catch {
      // Ignore storage access errors
    }
  }
  return envUrl;
}

export function setConfiguredS3ApiBaseUrl(rawUrl: string): string {
  const normalized = normalizeApiBaseUrl(rawUrl);
  if (typeof window !== 'undefined') {
    try {
      if (normalized) {
        window.localStorage.setItem(S3_API_BASE_STORAGE_KEY, normalized);
      } else {
        window.localStorage.removeItem(S3_API_BASE_STORAGE_KEY);
      }
    } catch {
      // Ignore storage access errors
    }
  }
  return normalized;
}

export function inferMediaMimeType(blob: Blob, fileName?: string): string {
  const raw = (blob.type || '').split(';')[0].trim().toLowerCase();
  if (
    raw &&
    raw !== 'application/octet-stream' &&
    raw !== 'binary/octet-stream'
  ) {
    return raw;
  }
  const ext = (fileName || '').split('.').pop()?.toLowerCase() || '';
  if (ext === 'webm') return 'video/webm';
  if (ext === 'weba') return 'audio/webm';
  if (ext === 'mov') return 'video/quicktime';
  if (ext === 'm4v') return 'video/x-m4v';
  if (ext === 'ogv') return 'video/ogg';
  if (ext === '3gp') return 'video/3gpp';
  if (ext === '3g2') return 'video/3gpp2';
  if (ext === 'mkv') return 'video/x-matroska';
  if (ext === 'mpg' || ext === 'mpeg') return 'video/mpeg';
  if (ext === 'mp3') return 'audio/mpeg';
  if (ext === 'm4a') return 'audio/mp4';
  if (ext === 'ogg' || ext === 'oga') return 'audio/ogg';
  if (ext === 'wav') return 'audio/wav';
  if (ext === 'aac') return 'audio/aac';
  if (ext === 'opus') return 'audio/opus';
  if (ext === 'flac') return 'audio/flac';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'gif') return 'image/gif';
  if (ext === 'pdf') return 'application/pdf';
  if (ext === 'txt') return 'text/plain';
  if (ext === 'csv') return 'text/csv';
  if (ext === 'json') return 'application/json';
  if (ext === 'zip') return 'application/zip';
  if (ext === 'doc') return 'application/msword';
  if (ext === 'docx') return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (ext === 'xls') return 'application/vnd.ms-excel';
  if (ext === 'xlsx') return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  if (ext === 'ppt') return 'application/vnd.ms-powerpoint';
  if (ext === 'pptx') return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  return 'video/mp4';
}

function isStaticSpaFallbackResponse(res: Response): boolean {
  if (
    res.status === 404 ||
    res.status === 405 ||
    res.status === 501 ||
    res.status === 502 ||
    res.status === 503
  ) {
    return true;
  }
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (res.ok && ct && !ct.includes('application/json')) {
    return true;
  }
  return false;
}

export async function fetchMediaDeliveryStatus(
  apiBaseUrlOverride?: string
): Promise<MediaStatusInfo | null> {
  const baseUrl = normalizeApiBaseUrl(apiBaseUrlOverride) || getConfiguredS3ApiBaseUrl();
  try {
    const res = await fetch(`${baseUrl}/api/media/status`, { cache: 'no-store' });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok || !ct.includes('application/json')) return null;
    const raw = (await res.json()) as Partial<MediaStatusInfo> & {
      ok?: boolean;
      cloudFrontDomain?: string | null;
    };
    if (typeof raw.uploadAvailable === 'boolean') {
      return raw as MediaStatusInfo;
    }
    if (typeof raw.awsCredentialsConfigured === 'boolean') {
      return {
        uploadAvailable: Boolean(raw.ok ?? raw.awsCredentialsConfigured),
        storageProvider: raw.awsCredentialsConfigured ? 'aws-s3' : 'server-disk',
        awsCredentialsConfigured: raw.awsCredentialsConfigured,
        s3Enabled: Boolean(raw.ok ?? raw.awsCredentialsConfigured),
        cloudFrontActive: Boolean(raw.cloudFrontDomain),
        region: raw.region || 'sa-east-1',
        bucket: raw.bucket || 'lumina-media-prod',
        maxVideoSizeMB: raw.maxVideoSizeMB,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export type MediaUploadProgressCallback = (
  percent: number,
  stage?: string,
  loadedBytes?: number,
  totalBytes?: number
) => void;

interface XhrUploadResponse {
  status: number;
  contentType: string;
  text: string;
}

function sendXhrBinary(
  url: string,
  body: Blob,
  headers: Record<string, string>,
  onByteProgress?: (loaded: number, total: number) => void
): Promise<XhrUploadResponse> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url, true);
    Object.entries(headers).forEach(([k, v]) => xhr.setRequestHeader(k, v));

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onByteProgress) {
        onByteProgress(ev.loaded, ev.total);
      }
    };

    xhr.onload = () => {
      resolve({
        status: xhr.status,
        contentType: (xhr.getResponseHeader('content-type') || '').toLowerCase(),
        text: xhr.responseText || '',
      });
    };
    xhr.onerror = () => reject(new Error('Falha de conexão durante o envio do vídeo.'));
    xhr.onabort = () => reject(new Error('Envio do vídeo cancelado.'));
    xhr.send(body);
  });
}

function isStaticSpaFallbackRaw(status: number, contentType: string): boolean {
  if (
    status === 404 ||
    status === 405 ||
    status === 501 ||
    status === 502 ||
    status === 503
  ) {
    return true;
  }
  if (status >= 200 && status < 300 && contentType && !contentType.includes('application/json')) {
    return true;
  }
  return false;
}

async function uploadMediaChunked(
  blob: Blob,
  contentType: string,
  onProgress?: MediaUploadProgressCallback,
  apiBaseUrl?: string,
  preferCdnFallback?: boolean
): Promise<MediaUploadResult | MediaUploadFallback> {
  const baseUrl = normalizeApiBaseUrl(apiBaseUrl) || getConfiguredS3ApiBaseUrl();
  onProgress?.(
    2,
    preferCdnFallback
      ? 'Supabase S3 indisponível — iniciando envio no CDN da ShardCloud...'
      : 'Iniciando envio para o servidor de mídia...',
    0,
    blob.size
  );

  let initRes: Response;
  try {
    initRes = await fetch(`${baseUrl}/api/media/upload-init`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(preferCdnFallback ? { 'x-prefer-cdn-fallback': '1' } : {}),
      },
      body: JSON.stringify({
        contentType,
        sizeBytes: blob.size,
        preferCdnFallback: Boolean(preferCdnFallback),
      }),
    });
  } catch {
    return { fallbackNeeded: true };
  }

  if (isStaticSpaFallbackResponse(initRes)) {
    return { fallbackNeeded: true };
  }

  const initData = (await initRes.json().catch(() => ({}))) as {
    ok?: boolean;
    uploadId?: string;
    chunkSizeBytes?: number;
    error?: string;
  };
  if (!initRes.ok || !initData.ok || !initData.uploadId) {
    throw new Error(
      initData.error ||
        `Não foi possível iniciar o envio do vídeo (HTTP ${initRes.status}).`
    );
  }

  const chunkSize = Math.max(512 * 1024, initData.chunkSizeBytes || 3 * 1024 * 1024);
  const totalChunks = Math.max(1, Math.ceil(blob.size / chunkSize));

  for (let index = 0; index < totalChunks; index++) {
    const start = index * chunkSize;
    const end = Math.min(blob.size, start + chunkSize);
    const slice = blob.slice(start, end);

    const chunkXhr = await sendXhrBinary(
      `${baseUrl}/api/media/upload-chunk`,
      slice,
      {
        'Content-Type': 'application/octet-stream',
        'x-upload-id': initData.uploadId,
        'x-chunk-index': String(index),
      },
      (chunkLoaded) => {
        const overallLoaded = Math.min(blob.size, start + chunkLoaded);
        const pct = Math.min(92, Math.max(4, Math.round((overallLoaded / blob.size) * 92)));
        onProgress?.(
          pct,
          `Enviando parte ${index + 1} de ${totalChunks}...`,
          overallLoaded,
          blob.size
        );
      }
    );

    const chunkData = (() => {
      try {
        return JSON.parse(chunkXhr.text || '{}') as { ok?: boolean; error?: string };
      } catch {
        return {};
      }
    })();

    if (chunkXhr.status < 200 || chunkXhr.status >= 300 || !chunkData.ok) {
      throw new Error(
        chunkData.error ||
          `Falha ao enviar parte ${index + 1}/${totalChunks} do vídeo (HTTP ${chunkXhr.status}).`
      );
    }
  }

  onProgress?.(
    95,
    preferCdnFallback
      ? 'Salvando no CDN da ShardCloud...'
      : contentType.startsWith('video/')
      ? 'Otimizando vídeo sem perda de qualidade...'
      : 'Finalizando e preparando envio...',
    blob.size,
    blob.size
  );

  const completeRes = await fetch(`${baseUrl}/api/media/upload-complete`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(preferCdnFallback ? { 'x-prefer-cdn-fallback': '1' } : {}),
    },
    body: JSON.stringify({
      uploadId: initData.uploadId,
      preferCdnFallback: Boolean(preferCdnFallback),
    }),
  });

  const completeData = (await completeRes.json().catch(() => ({}))) as {
    ok?: boolean;
    url?: string;
    storageProvider?: CloudStorageProvider;
    fallbackFromS3?: boolean;
    sizeBytes?: number;
    originalSizeBytes?: number;
    error?: string;
  };
  if (!completeRes.ok || !completeData.ok || !completeData.url) {
    throw new Error(
      completeData.error ||
        `Não foi possível concluir o armazenamento do vídeo (HTTP ${completeRes.status}).`
    );
  }

  const finalUrl =
    baseUrl && completeData.url.startsWith('/') ? `${baseUrl}${completeData.url}` : completeData.url;

  onProgress?.(
    100,
    completeData.storageProvider === 'aws-s3' ||
      completeData.storageProvider === 'aws-cloudfront'
      ? 'Upload concluído no Storage S3!'
      : completeData.storageProvider === 'cloudflare-cdn'
      ? 'Distribuído no CDN da Cloudflare!'
      : completeData.storageProvider === 'shardcloud-cdn'
      ? 'Salvo no CDN da ShardCloud!'
      : 'Upload concluído!',
    blob.size,
    blob.size
  );
  return {
    url: finalUrl,
    storageProvider: completeData.storageProvider || 'shardcloud-cdn',
    fallbackFromS3: Boolean(completeData.fallbackFromS3),
    sizeBytes: completeData.sizeBytes,
    originalSizeBytes: completeData.originalSizeBytes,
    fallbackNeeded: false,
  };
}

export async function uploadMediaToCloud(
  blob: Blob,
  fileName?: string,
  onProgress?: MediaUploadProgressCallback,
  options?: { fastChat?: boolean; apiBaseUrl?: string; preferCdnFallback?: boolean }
): Promise<MediaUploadResult | MediaUploadFallback> {
  const contentType = inferMediaMimeType(blob, fileName);
  const baseUrl = normalizeApiBaseUrl(options?.apiBaseUrl) || getConfiguredS3ApiBaseUrl();

  // Videos/files larger than 8 MB use chunked upload to avoid reverse-proxy payload caps
  // while keeping normal chat files/clips fast in a single HTTP request.
  if (blob.size > 8_000_000) {
    return uploadMediaChunked(blob, contentType, onProgress, baseUrl, options?.preferCdnFallback);
  }

  onProgress?.(
    5,
    options?.preferCdnFallback
      ? 'Supabase S3 indisponível — salvando no CDN da ShardCloud...'
      : 'Enviando arquivo para o servidor de mídia...',
    0,
    blob.size
  );

  const headers: Record<string, string> = { 'Content-Type': contentType };
  if (options?.fastChat) {
    headers['x-upload-fast'] = '1';
  }
  if (options?.preferCdnFallback) {
    headers['x-prefer-cdn-fallback'] = '1';
  }

  let xhrRes: XhrUploadResponse;
  try {
    xhrRes = await sendXhrBinary(
      `${baseUrl}/api/media/upload`,
      blob,
      headers,
      (loaded, total) => {
        const effectiveTotal = total > 0 ? total : blob.size;
        const pct = Math.min(92, Math.max(8, Math.round((loaded / effectiveTotal) * 92)));
        onProgress?.(
          pct,
          options?.preferCdnFallback
            ? 'Enviando arquivo para o CDN da ShardCloud...'
            : 'Enviando arquivo para o servidor...',
          loaded,
          effectiveTotal
        );
      }
    );
  } catch {
    return { fallbackNeeded: true };
  }

  if (isStaticSpaFallbackRaw(xhrRes.status, xhrRes.contentType)) {
    return { fallbackNeeded: true };
  }

  const data = (() => {
    try {
      return JSON.parse(xhrRes.text || '{}') as {
        ok?: boolean;
        url?: string;
        storageProvider?: CloudStorageProvider;
        fallbackFromS3?: boolean;
        sizeBytes?: number;
        originalSizeBytes?: number;
        error?: string;
      };
    } catch {
      return {};
    }
  })();

  if (xhrRes.status === 413) {
    if (!data.error) {
      return uploadMediaChunked(blob, contentType, onProgress, baseUrl, options?.preferCdnFallback);
    }
    throw new Error(data.error);
  }

  if (xhrRes.status < 200 || xhrRes.status >= 300 || !data.ok || !data.url) {
    throw new Error(
      data.error ||
        `O servidor rejeitou o envio deste arquivo de mídia (HTTP ${xhrRes.status}).`
    );
  }

  const finalUrl = baseUrl && data.url.startsWith('/') ? `${baseUrl}${data.url}` : data.url;

  onProgress?.(
    100,
    data.storageProvider === 'aws-s3' || data.storageProvider === 'aws-cloudfront'
      ? 'Upload concluído no Storage S3!'
      : data.storageProvider === 'cloudflare-cdn'
      ? 'Distribuído no CDN da Cloudflare!'
      : data.storageProvider === 'shardcloud-cdn'
      ? 'Salvo no CDN da ShardCloud!'
      : 'Upload concluído!',
    blob.size,
    blob.size
  );
  return {
    url: finalUrl,
    storageProvider: data.storageProvider || 'shardcloud-cdn',
    fallbackFromS3: Boolean(data.fallbackFromS3),
    sizeBytes: data.sizeBytes,
    originalSizeBytes: data.originalSizeBytes,
    fallbackNeeded: false,
  };
}

let cachedWebPSupport: boolean | null = null;

export function supportsWebPEncoding(): boolean {
  if (cachedWebPSupport !== null) return cachedWebPSupport;
  if (typeof document === 'undefined') {
    cachedWebPSupport = false;
    return false;
  }
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    cachedWebPSupport = canvas.toDataURL('image/webp').startsWith('data:image/webp');
  } catch {
    cachedWebPSupport = false;
  }
  return cachedWebPSupport;
}

function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Falha ao ler imagem'));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Falha ao decodificar imagem'));
    img.src = src;
  });
}

function canvasToBlobAsync(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((result) => resolve(result), mimeType, quality);
  });
}

function hasTransparentAlpha(img: HTMLImageElement): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    probeCanvas.width = 64;
    probeCanvas.height = 64;
    const ctx = probeCanvas.getContext('2d');
    if (!ctx) return false;
    ctx.drawImage(img, 0, 0, 64, 64);
    const data = ctx.getImageData(0, 0, 64, 64).data;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 252) return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function replaceFileExtForMime(fileName: string | undefined, mimeType: string): string | undefined {
  if (!fileName) return undefined;
  const ext =
    mimeType === 'image/webp'
      ? 'webp'
      : mimeType === 'image/png'
      ? 'png'
      : mimeType === 'image/jpeg'
      ? 'jpg'
      : '';
  if (!ext) return fileName;
  const base = fileName.replace(/\.[^.]+$/, '');
  return `${base}.${ext}`;
}

export interface OptimizedImageResult {
  blob: Blob;
  contentType: string;
  fileName?: string;
  compressed: boolean;
  originalBytes: number;
  finalBytes: number;
}

/**
 * Compresses photos/images on the client before upload without perceptible quality loss:
 * uses high-efficiency WebP (0.88) or JPEG (0.90) with a crisp 1920px Full-HD ceiling
 * and never keeps a re-encoded output unless it actually reduces file size.
 */
export async function optimizeImageBlob(
  blob: Blob,
  fileName?: string,
  options?: {
    maxDimension?: number;
    quality?: number;
  }
): Promise<OptimizedImageResult> {
  const inputMime = inferMediaMimeType(blob, fileName);
  const originalBytes = blob.size;
  if (!inputMime.startsWith('image/') || inputMime === 'image/gif') {
    return {
      blob,
      contentType: inputMime,
      fileName,
      compressed: false,
      originalBytes,
      finalBytes: originalBytes,
    };
  }

  const maxDimension = options?.maxDimension ?? 1920;
  const webpOk = supportsWebPEncoding();
  const targetQuality = options?.quality ?? (webpOk ? 0.88 : 0.9);

  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await loadImageElement(objectUrl);
    const naturalW = img.naturalWidth || img.width;
    const naturalH = img.naturalHeight || img.height;
    if (!naturalW || !naturalH) {
      return {
        blob,
        contentType: inputMime,
        fileName,
        compressed: false,
        originalBytes,
        finalBytes: originalBytes,
      };
    }

    const scale = Math.min(1, maxDimension / Math.max(naturalW, naturalH));
    const wasDownscaled = scale < 0.999;

    // Skip already compact images that do not exceed maxDimension
    if (!wasDownscaled && originalBytes <= 95_000) {
      return {
        blob,
        contentType: inputMime,
        fileName,
        compressed: false,
        originalBytes,
        finalBytes: originalBytes,
      };
    }

    const outW = Math.max(1, Math.round(naturalW * scale));
    const outH = Math.max(1, Math.round(naturalH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return {
        blob,
        contentType: inputMime,
        fileName,
        compressed: false,
        originalBytes,
        finalBytes: originalBytes,
      };
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, outW, outH);

    const hasAlpha =
      (inputMime === 'image/png' || inputMime === 'image/webp') && hasTransparentAlpha(img);
    const targetMime = webpOk
      ? 'image/webp'
      : hasAlpha
      ? 'image/png'
      : 'image/jpeg';

    const candidate = await canvasToBlobAsync(canvas, targetMime, targetQuality);
    if (!candidate || candidate.size === 0) {
      return {
        blob,
        contentType: inputMime,
        fileName,
        compressed: false,
        originalBytes,
        finalBytes: originalBytes,
      };
    }

    // Never inflate the file; require at least 4% savings unless oversized dimensions were shrunk
    const meaningfulSaving = candidate.size < originalBytes * 0.96;
    if (candidate.size <= originalBytes && (meaningfulSaving || wasDownscaled)) {
      return {
        blob: candidate,
        contentType: targetMime,
        fileName: replaceFileExtForMime(fileName, targetMime),
        compressed: candidate.size < originalBytes,
        originalBytes,
        finalBytes: candidate.size,
      };
    }

    return {
      blob,
      contentType: inputMime,
      fileName,
      compressed: false,
      originalBytes,
      finalBytes: originalBytes,
    };
  } catch {
    return {
      blob,
      contentType: inputMime,
      fileName,
      compressed: false,
      originalBytes,
      finalBytes: originalBytes,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Resizes and compresses image files so avatars, covers, stories, and feed photos
 * sync reliably across devices via Firestore and fit cleanly within document limits
 * without noticeable visual quality loss.
 */
export async function compressImageFile(
  file: File,
  options?: {
    maxWidth?: number;
    maxHeight?: number;
    quality?: number;
    maxChars?: number;
  }
): Promise<string> {
  const maxWidth = options?.maxWidth ?? 1600;
  const maxHeight = options?.maxHeight ?? 1600;
  const initialQuality = options?.quality ?? 0.88;
  const maxChars = options?.maxChars ?? 360_000;
  const encodeMime = supportsWebPEncoding() ? 'image/webp' : 'image/jpeg';

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl);
    const targetWidthRaw = img.naturalWidth || img.width || maxWidth;
    const targetHeightRaw = img.naturalHeight || img.height || maxHeight;

    const widthRatio = maxWidth / targetWidthRaw;
    const heightRatio = maxHeight / targetHeightRaw;
    const scale = Math.min(1, widthRatio, heightRatio);

    const targetWidth = Math.max(1, Math.round(targetWidthRaw * scale));
    const targetHeight = Math.max(1, Math.round(targetHeightRaw * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return await readAsDataUrl(file);
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    let quality = initialQuality;
    let output = canvas.toDataURL(encodeMime, quality);
    while (output.length > maxChars && quality > 0.56) {
      quality = Math.max(0.54, quality - 0.08);
      output = canvas.toDataURL(encodeMime, quality);
    }

    // If still larger than maxChars, shrink dimensions smoothly rather than crushing quality
    if (output.length > maxChars) {
      const shrink = Math.sqrt(maxChars / output.length) * 0.92;
      const smallCanvas = document.createElement('canvas');
      smallCanvas.width = Math.max(240, Math.round(targetWidth * shrink));
      smallCanvas.height = Math.max(240, Math.round(targetHeight * shrink));
      const smallCtx = smallCanvas.getContext('2d');
      if (smallCtx) {
        smallCtx.imageSmoothingEnabled = true;
        smallCtx.imageSmoothingQuality = 'high';
        smallCtx.drawImage(canvas, 0, 0, smallCanvas.width, smallCanvas.height);
        output = smallCanvas.toDataURL(encodeMime, 0.8);
      }
    }

    return output;
  } catch {
    return await readAsDataUrl(file);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
