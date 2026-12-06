import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getConfiguredS3ApiBaseUrl,
  inferMediaMimeType,
  normalizeApiBaseUrl,
  optimizeImageBlob,
  uploadMediaToCloud,
} from '../utils/media';

export type S3StorageProvider =
  | 'aws-cloudfront'
  | 'aws-s3'
  | 'google-cloud-storage'
  | 'cloudflare-cdn'
  | 'shardcloud-cdn'
  | 'server-disk'
  | 'local-inline';

export interface S3UploadResult {
  url: string;
  key?: string;
  bucket?: string;
  region?: string;
  storageProvider: S3StorageProvider;
  fallbackFromS3?: boolean;
  originalBytes?: number;
  finalBytes?: number;
  savedPercent?: number;
}

export interface UseS3UploadOptions {
  apiBaseUrl?: string;
  fallbackToChunkedServer?: boolean;
  fallbackToInlineMaxBytes?: number;
  optimizeImages?: boolean;
  onError?: (message: string) => void;
}

export interface UseS3UploadReturn {
  uploadFile: (file: Blob, fileName?: string) => Promise<S3UploadResult | null>;
  cancelUpload: () => void;
  reset: () => void;
  isUploading: boolean;
  progress: number;
  stage: string;
  loadedBytes: number;
  totalBytes: number;
  error: string | null;
  lastResult: S3UploadResult | null;
}

interface PresignResponse {
  ok?: boolean;
  uploadUrl?: string;
  playbackUrl?: string;
  key?: string;
  bucket?: string;
  region?: string;
  storageProvider?: S3StorageProvider;
  requiredHeaders?: Record<string, string>;
  directUploadSupported?: boolean;
  directUploadReason?: string;
  error?: string;
}

class S3DirectCorsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'S3DirectCorsError';
  }
}

function getCorsBlockedMessage(): string {
  const originHint =
    typeof window !== 'undefined' && window.location?.origin
      ? ` a partir de ${window.location.origin}`
      : '';
  return `Falha de conexão/CORS ao enviar diretamente para o Amazon S3${originHint}. Verifique a regra CORS do bucket (Permissões > CORS).`;
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Falha ao ler o arquivo selecionado.'));
    reader.readAsDataURL(blob);
  });
}

function putFileToPresignedUrl(params: {
  uploadUrl: string;
  file: Blob;
  headers: Record<string, string>;
  onProgress: (loaded: number, total: number) => void;
  registerXhr: (xhr: XMLHttpRequest | null) => void;
}): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    params.registerXhr(xhr);
    xhr.open('PUT', params.uploadUrl, true);

    Object.entries(params.headers).forEach(([key, value]) => {
      if (value) {
        xhr.setRequestHeader(key, value);
      }
    });

    xhr.upload.onprogress = (ev) => {
      const total = ev.lengthComputable && ev.total > 0 ? ev.total : params.file.size;
      params.onProgress(ev.loaded, total);
    };

    xhr.onload = () => {
      params.registerXhr(null);
      if (xhr.status === 0) {
        reject(new S3DirectCorsError(getCorsBlockedMessage()));
        return;
      }
      resolve({ status: xhr.status, text: xhr.responseText || '' });
    };

    xhr.onerror = () => {
      params.registerXhr(null);
      reject(new S3DirectCorsError(getCorsBlockedMessage()));
    };

    xhr.onabort = () => {
      params.registerXhr(null);
      reject(new DOMException('Envio cancelado pelo usuário.', 'AbortError'));
    };

    xhr.send(params.file);
  });
}

export function useS3Upload(options?: UseS3UploadOptions): UseS3UploadReturn {
  const [isUploading, setIsUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState('');
  const [loadedBytes, setLoadedBytes] = useState(0);
  const [totalBytes, setTotalBytes] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<S3UploadResult | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const activeXhrRef = useRef<XMLHttpRequest | null>(null);

  const fallbackToChunkedServer = options?.fallbackToChunkedServer ?? true;
  const fallbackToInlineMaxBytes = options?.fallbackToInlineMaxBytes ?? 0;
  const optimizeImages = options?.optimizeImages ?? true;
  const onErrorRef = useRef(options?.onError);
  onErrorRef.current = options?.onError;

  const cancelUpload = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    if (activeXhrRef.current) {
      activeXhrRef.current.abort();
      activeXhrRef.current = null;
    }
    setIsUploading(false);
    setStage('Envio cancelado');
  }, []);

  const reset = useCallback(() => {
    setIsUploading(false);
    setProgress(0);
    setStage('');
    setLoadedBytes(0);
    setTotalBytes(0);
    setError(null);
  }, []);

  useEffect(() => {
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      if (activeXhrRef.current) {
        activeXhrRef.current.abort();
      }
    };
  }, []);

  const uploadFile = useCallback(
    async (file: Blob, fileName?: string): Promise<S3UploadResult | null> => {
      const initialName =
        fileName || (typeof File !== 'undefined' && file instanceof File ? file.name : undefined);
      const initialContentType = inferMediaMimeType(file, initialName);
      const baseUrl = normalizeApiBaseUrl(options?.apiBaseUrl) || getConfiguredS3ApiBaseUrl();

      if (
        !initialContentType.startsWith('image/') &&
        !initialContentType.startsWith('video/') &&
        !initialContentType.startsWith('audio/')
      ) {
        const msg = 'Selecione um arquivo de imagem, vídeo ou áudio válido.';
        setError(msg);
        onErrorRef.current?.(msg);
        return null;
      }

      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      if (activeXhrRef.current) {
        activeXhrRef.current.abort();
      }

      const controller = new AbortController();
      abortControllerRef.current = controller;

      const originalInputBytes = file.size;
      let payloadBlob = file;
      let resolvedName = initialName;
      let contentType = initialContentType;

      setError(null);
      setIsUploading(true);
      setProgress(2);
      setLoadedBytes(0);
      setTotalBytes(file.size);

      try {
        if (
          optimizeImages &&
          initialContentType.startsWith('image/') &&
          initialContentType !== 'image/gif'
        ) {
          setStage('Comprimindo imagem sem perda de qualidade...');
          const optimized = await optimizeImageBlob(file, initialName);
          if (controller.signal.aborted) {
            throw new DOMException('Envio cancelado pelo usuário.', 'AbortError');
          }
          payloadBlob = optimized.blob;
          contentType = optimized.contentType || initialContentType;
          resolvedName = optimized.fileName || initialName;
          setTotalBytes(payloadBlob.size);
        }

        setProgress(4);
        setStage('Solicitando URL assinada na API...');

        let presignRes: Response | null = null;
        try {
          presignRes = await fetch(`${baseUrl}/api/media/presign-upload`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contentType,
              sizeBytes: payloadBlob.size,
              fileName: resolvedName,
            }),
            signal: controller.signal,
          });
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') {
            throw err;
          }
          presignRes = null;
        }

        const presignCt = (presignRes?.headers.get('content-type') || '').toLowerCase();
        const presignJson =
          presignRes && presignCt.includes('application/json')
            ? ((await presignRes.json().catch(() => ({}))) as PresignResponse)
            : null;

        let browserCorsBlocked = false;
        let s3RejectedHttp = false;
        let s3FailureMessage: string | null = null;

        // 1. Direct upload to AWS S3 using SigV4 pre-signed PUT URL (when supported by endpoint CORS)
        if (
          presignRes &&
          presignRes.ok &&
          presignJson?.ok &&
          presignJson.uploadUrl &&
          presignJson.playbackUrl
        ) {
          if (presignJson.directUploadSupported === false) {
            // S3-compatible gateways (e.g. Supabase S3) or videos awaiting server compression
            // route cleanly through the Node server (/api/media/upload -> uploadReelToS3).
            setProgress(10);
            setStage(
              contentType.startsWith('video/')
                ? 'Enviando vídeo para compressão de alta qualidade e Storage S3...'
                : 'Enviando via servidor seguro para o Storage S3...'
            );
          } else {
            setProgress(8);
            setStage('Enviando arquivo diretamente para o Storage S3...');

            const putHeaders: Record<string, string> = {
              'Content-Type': contentType,
              ...(presignJson.requiredHeaders || {}),
            };

            try {
              const putRes = await putFileToPresignedUrl({
                uploadUrl: presignJson.uploadUrl,
                file: payloadBlob,
                headers: putHeaders,
                registerXhr: (xhr) => {
                  activeXhrRef.current = xhr;
                },
                onProgress: (loaded, total) => {
                  const effectiveTotal = total > 0 ? total : payloadBlob.size;
                  const pct =
                    effectiveTotal > 0
                      ? Math.min(99, Math.max(8, Math.round((loaded / effectiveTotal) * 99)))
                      : 50;
                  setLoadedBytes(loaded);
                  setTotalBytes(effectiveTotal);
                  setProgress(pct);
                  setStage('Enviando arquivo para o bucket S3...');
                },
              });

              if (putRes.status >= 200 && putRes.status < 300) {
                const storageProvider: S3StorageProvider =
                  presignJson.storageProvider ||
                  (presignJson.playbackUrl.startsWith('/api/media/s3/') ||
                  presignJson.playbackUrl.includes('.amazonaws.com') ||
                  presignJson.playbackUrl.includes('.storage.supabase.co')
                    ? 'aws-s3'
                    : 'aws-cloudfront');
                const savedPercent =
                  originalInputBytes > payloadBlob.size && originalInputBytes > 0
                    ? Math.round(((originalInputBytes - payloadBlob.size) / originalInputBytes) * 100)
                    : 0;
                const result: S3UploadResult = {
                  url: presignJson.playbackUrl,
                  key: presignJson.key,
                  bucket: presignJson.bucket,
                  region: presignJson.region,
                  storageProvider,
                  originalBytes: originalInputBytes,
                  finalBytes: payloadBlob.size,
                  savedPercent,
                };
                setProgress(100);
                setLoadedBytes(payloadBlob.size);
                setTotalBytes(payloadBlob.size);
                setStage('Upload concluído no Storage S3!');
                setLastResult(result);
                return result;
              }

              s3RejectedHttp = true;
              s3FailureMessage = `Storage S3 recusou o envio (HTTP ${putRes.status}).`;
            } catch (putErr) {
              if (putErr instanceof DOMException && putErr.name === 'AbortError') {
                throw putErr;
              }
              if (putErr instanceof S3DirectCorsError) {
                browserCorsBlocked = true;
              } else {
                s3RejectedHttp = true;
              }
              s3FailureMessage =
                putErr instanceof Error
                  ? putErr.message
                  : 'Falha ao enviar diretamente para o Storage S3.';
            }

            if (!fallbackToChunkedServer) {
              throw new Error(
                s3FailureMessage ||
                  'Falha ao enviar para o Storage S3 e o fallback para o servidor está desativado.'
              );
            }

            setProgress(12);
            setLoadedBytes(0);
            setStage(
              browserCorsBlocked
                ? 'CORS do bucket bloqueou envio direto — enviando via servidor para o S3...'
                : 'Storage S3 indisponível — usando CDN da ShardCloud...'
            );
          }
        }

        // Handle explicit file-validation rejections from the Node API (400 / 413 / 415)
        if (
          presignRes &&
          (presignRes.status === 400 || presignRes.status === 413 || presignRes.status === 415) &&
          presignJson?.error
        ) {
          throw new Error(presignJson.error);
        }

        if (presignRes && presignRes.status >= 500) {
          s3RejectedHttp = true;
        }

        // 2. Upload via Node API (/api/media/upload -> /api/media/upload-init):
        //    When only browser CORS blocked direct PUT (browserCorsBlocked), preferCdnFallback stays false
        //    so Node uploadReelToS3 still stores the file in S3 (with automatic ShardCloud fallback if S3 fails).
        if (fallbackToChunkedServer) {
          const cloudRes = await uploadMediaToCloud(
            payloadBlob,
            resolvedName,
            (pct, nextStage, loaded, total) => {
              setProgress(pct);
              if (nextStage) setStage(nextStage);
              if (typeof loaded === 'number') setLoadedBytes(loaded);
              if (typeof total === 'number') setTotalBytes(total);
            },
            {
              apiBaseUrl: baseUrl || undefined,
              preferCdnFallback: s3RejectedHttp,
            }
          );

          if (!cloudRes.fallbackNeeded) {
            const finalBytes = cloudRes.sizeBytes ?? payloadBlob.size;
            const reportedOriginalBytes = Math.max(
              originalInputBytes,
              cloudRes.originalSizeBytes ?? originalInputBytes
            );
            const savedPercent =
              reportedOriginalBytes > finalBytes && reportedOriginalBytes > 0
                ? Math.round(((reportedOriginalBytes - finalBytes) / reportedOriginalBytes) * 100)
                : 0;
            const result: S3UploadResult = {
              url: cloudRes.url,
              storageProvider: cloudRes.storageProvider,
              fallbackFromS3: Boolean(cloudRes.fallbackFromS3),
              originalBytes: reportedOriginalBytes,
              finalBytes,
              savedPercent,
            };
            setProgress(100);
            setLoadedBytes(payloadBlob.size);
            setTotalBytes(payloadBlob.size);
            setStage(
              cloudRes.storageProvider === 'aws-s3' ||
                cloudRes.storageProvider === 'aws-cloudfront'
                ? 'Upload concluído no Storage S3!'
                : cloudRes.storageProvider === 'cloudflare-cdn'
                ? 'Distribuído no CDN da Cloudflare!'
                : cloudRes.storageProvider === 'shardcloud-cdn'
                ? 'Salvo no CDN da ShardCloud!'
                : 'Upload concluído!'
            );
            setLastResult(result);
            return result;
          }
        }

        // 3. Static-only fallback for small media if enabled by caller
        if (fallbackToInlineMaxBytes > 0 && payloadBlob.size <= fallbackToInlineMaxBytes) {
          setProgress(85);
          setStage('Processando mídia localmente...');
          const dataUrl = await readBlobAsDataUrl(payloadBlob);
          const savedPercent =
            originalInputBytes > payloadBlob.size && originalInputBytes > 0
              ? Math.round(((originalInputBytes - payloadBlob.size) / originalInputBytes) * 100)
              : 0;
          const result: S3UploadResult = {
            url: dataUrl,
            storageProvider: 'local-inline',
            originalBytes: originalInputBytes,
            finalBytes: payloadBlob.size,
            savedPercent,
          };
          setProgress(100);
          setLoadedBytes(payloadBlob.size);
          setTotalBytes(payloadBlob.size);
          setStage('Pronto!');
          setLastResult(result);
          return result;
        }

        const serverHint = baseUrl
          ? `Não foi possível enviar o arquivo via servidor em ${baseUrl}/api/media/upload. Verifique se o servidor Node está acessível e configurado.`
          : 'Este endereço estático não possui servidor Node (/api) para receber arquivos acima de 3,5 MB. Conecte a URL do servidor Node no Painel Admin.';
        throw new Error(s3FailureMessage ? `${s3FailureMessage} ${serverHint}` : serverHint);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          setError(null);
          return null;
        }
        const msg =
          err instanceof Error
            ? err.message
            : 'Não foi possível concluir o envio do arquivo para o S3.';
        setError(msg);
        onErrorRef.current?.(msg);
        return null;
      } finally {
        abortControllerRef.current = null;
        activeXhrRef.current = null;
        setIsUploading(false);
      }
    },
    [options?.apiBaseUrl, fallbackToChunkedServer, fallbackToInlineMaxBytes, optimizeImages]
  );

  return {
    uploadFile,
    cancelUpload,
    reset,
    isUploading,
    progress,
    stage,
    loadedBytes,
    totalBytes,
    error,
    lastResult,
  };
}
