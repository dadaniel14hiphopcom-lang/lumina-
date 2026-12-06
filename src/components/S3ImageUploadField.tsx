import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  CloudUpload,
  ImagePlus,
  Loader2,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { S3StorageProvider, useS3Upload } from '../hooks/useS3Upload';
import {
  getConfiguredS3ApiBaseUrl,
  MediaStatusInfo,
  normalizeApiBaseUrl,
} from '../utils/media';

export interface UploadedS3ImageItem {
  id: string;
  url: string;
  key?: string;
  bucket?: string;
  region?: string;
  storageProvider: S3StorageProvider;
  fileName: string;
  sizeBytes: number;
  originalBytes?: number;
  savedPercent?: number;
}

interface QueuedImageItem {
  id: string;
  file: File;
  previewUrl: string;
  status: 'queued' | 'uploading' | 'uploaded' | 'error';
  progress: number;
  stage: string;
  loadedBytes: number;
  totalBytes: number;
  error?: string;
  result?: UploadedS3ImageItem;
}

export interface S3ImageUploadFieldProps {
  apiBaseUrl?: string;
  multiple?: boolean;
  maxFiles?: number;
  maxImageSizeMB?: number;
  disabled?: boolean;
  mediaDeliveryStatus?: MediaStatusInfo | null;
  title?: string;
  subtitle?: string;
  buttonLabel?: string;
  onImagesUploaded: (items: UploadedS3ImageItem[]) => void;
  onContinue?: (items: UploadedS3ImageItem[]) => void;
  onError?: (message: string) => void;
  continueLabel?: string;
  extraActions?: React.ReactNode;
}

const VALID_IMAGE_EXT_RE = /\.(jpe?g|png|webp|gif|avif|bmp)$/i;

function formatCompactSize(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getEnvS3ApiUrl(): string {
  if (
    typeof import.meta !== 'undefined' &&
    import.meta.env &&
    typeof import.meta.env.VITE_S3_API_URL === 'string'
  ) {
    return normalizeApiBaseUrl(import.meta.env.VITE_S3_API_URL);
  }
  return '';
}

function formatEndpointLabel(url: string): string {
  if (!url) return 'Origem atual (/api/media/presign-upload)';
  try {
    const parsed = new URL(url);
    return parsed.host + (parsed.pathname !== '/' ? parsed.pathname : '');
  } catch {
    return url;
  }
}

function getProviderLabel(provider?: S3StorageProvider): string {
  if (provider === 'aws-cloudfront') return 'Amazon S3 + CloudFront';
  if (provider === 'aws-s3') return 'Storage S3';
  if (provider === 'google-cloud-storage') return 'Google Cloud Storage';
  if (provider === 'cloudflare-cdn') return 'Cloudflare CDN';
  if (provider === 'shardcloud-cdn') return 'CDN ShardCloud';
  if (provider === 'server-disk') return 'CDN Hospedagem';
  return 'Prévia local';
}

export function S3ImageUploadField({
  apiBaseUrl,
  multiple = true,
  maxFiles = 5,
  maxImageSizeMB = 15,
  disabled = false,
  mediaDeliveryStatus,
  title = 'Envie imagens diretamente para o Amazon S3',
  subtitle,
  buttonLabel = 'Selecionar imagens',
  onImagesUploaded,
  onContinue,
  onError,
  continueLabel = 'Avançar para edição',
  extraActions,
}: S3ImageUploadFieldProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const queueRef = useRef<QueuedImageItem[]>([]);
  const processingRef = useRef(false);
  const onImagesUploadedRef = useRef(onImagesUploaded);
  const onErrorRef = useRef(onError);
  onImagesUploadedRef.current = onImagesUploaded;
  onErrorRef.current = onError;

  const [queue, setQueue] = useState<QueuedImageItem[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [activeUploadId, setActiveUploadId] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const resolvedApiBaseUrl = useMemo(() => {
    return (
      normalizeApiBaseUrl(apiBaseUrl) ||
      getConfiguredS3ApiBaseUrl() ||
      getEnvS3ApiUrl()
    );
  }, [apiBaseUrl]);

  const s3RemoteConfigured = Boolean(
    resolvedApiBaseUrl || mediaDeliveryStatus?.storageProvider === 'aws-s3'
  );

  const lastUploadErrorRef = useRef<string | null>(null);

  const {
    uploadFile,
    cancelUpload,
    progress: hookProgress,
    stage: hookStage,
    loadedBytes: hookLoadedBytes,
    totalBytes: hookTotalBytes,
  } = useS3Upload({
    apiBaseUrl: resolvedApiBaseUrl || undefined,
    fallbackToChunkedServer: true,
    fallbackToInlineMaxBytes: s3RemoteConfigured ? 0 : 3_500_000,
    onError: (msg) => {
      lastUploadErrorRef.current = msg;
    },
  });

  useEffect(() => {
    queueRef.current = queue;
    const uploadedItems = queue
      .filter((item): item is QueuedImageItem & { result: UploadedS3ImageItem } =>
        item.status === 'uploaded' && Boolean(item.result)
      )
      .map((item) => item.result);
    onImagesUploadedRef.current(uploadedItems);
  }, [queue]);

  useEffect(() => {
    return () => {
      cancelUpload();
      queueRef.current.forEach((item) => {
        if (item.previewUrl.startsWith('blob:')) {
          URL.revokeObjectURL(item.previewUrl);
        }
      });
    };
  }, [cancelUpload]);

  const processNextInQueue = async () => {
    if (processingRef.current) return;
    const nextItem = queueRef.current.find((item) => item.status === 'queued');
    if (!nextItem) return;

    processingRef.current = true;
    lastUploadErrorRef.current = null;
    setActiveUploadId(nextItem.id);
    setQueue((prev) =>
      prev.map((item) =>
        item.id === nextItem.id
          ? {
              ...item,
              status: 'uploading',
              progress: 4,
              stage: 'Solicitando URL pré-assinada do S3...',
              error: undefined,
            }
          : item
      )
    );

    const uploadResult = await uploadFile(nextItem.file, nextItem.file.name);

    setActiveUploadId(null);
    processingRef.current = false;

    const stillExists = queueRef.current.some((item) => item.id === nextItem.id);
    if (!stillExists) {
      void processNextInQueue();
      return;
    }

    if (uploadResult?.url) {
      const finalSize = uploadResult.finalBytes ?? nextItem.file.size;
      const savedPct = uploadResult.savedPercent ?? 0;
      const uploadedRecord: UploadedS3ImageItem = {
        id: nextItem.id,
        url: uploadResult.url,
        key: uploadResult.key,
        bucket: uploadResult.bucket,
        region: uploadResult.region,
        storageProvider: uploadResult.storageProvider,
        fileName: nextItem.file.name,
        sizeBytes: finalSize,
        originalBytes: uploadResult.originalBytes ?? nextItem.file.size,
        savedPercent: savedPct,
      };
      setQueue((prev) =>
        prev.map((item) =>
          item.id === nextItem.id
            ? {
                ...item,
                status: 'uploaded',
                progress: 100,
                loadedBytes: finalSize,
                totalBytes: finalSize,
                stage: `Enviado (${getProviderLabel(uploadResult.storageProvider)})`,
                result: uploadedRecord,
              }
            : item
        )
      );
    } else {
      const failureMessage =
        lastUploadErrorRef.current ||
        'Não foi possível enviar a imagem para o Amazon S3. Verifique a conexão e tente novamente.';
      setQueue((prev) =>
        prev.map((item) =>
          item.id === nextItem.id
            ? {
                ...item,
                status: 'error',
                progress: 0,
                stage: 'Falha no envio',
                error: failureMessage,
              }
            : item
        )
      );
      onErrorRef.current?.(failureMessage);
    }

    void processNextInQueue();
  };

  useEffect(() => {
    const hasQueued = queue.some((item) => item.status === 'queued');
    if (hasQueued && !processingRef.current) {
      void processNextInQueue();
    }
  });

  const enqueueFiles = (incoming: FileList | File[]) => {
    if (disabled) return;
    setLocalError(null);

    const files = Array.from(incoming);
    if (files.length === 0) return;

    const allowedLimit = multiple ? maxFiles : 1;
    const currentCount = multiple ? queueRef.current.length : 0;
    const remainingSlots = Math.max(0, allowedLimit - currentCount);

    if (multiple && remainingSlots === 0) {
      const msg = `Limite máximo de ${maxFiles} imagens atingido.`;
      setLocalError(msg);
      onErrorRef.current?.(msg);
      return;
    }

    const maxBytes = maxImageSizeMB * 1024 * 1024;
    const accepted: QueuedImageItem[] = [];
    const rejectedMessages: string[] = [];

    for (const file of files.slice(0, remainingSlots)) {
      const isImage =
        file.type.startsWith('image/') || VALID_IMAGE_EXT_RE.test(file.name);
      if (!isImage) {
        rejectedMessages.push(`${file.name}: selecione apenas imagens (JPG, PNG, WebP ou GIF).`);
        continue;
      }
      if (file.size > maxBytes) {
        rejectedMessages.push(
          `${file.name}: tamanho (${formatCompactSize(file.size)}) excede o limite de ${maxImageSizeMB} MB.`
        );
        continue;
      }
      accepted.push({
        id: `s3img_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        file,
        previewUrl: URL.createObjectURL(file),
        status: 'queued',
        progress: 0,
        stage: 'Na fila para envio ao S3...',
        loadedBytes: 0,
        totalBytes: file.size,
      });
    }

    if (rejectedMessages.length > 0) {
      const msg = rejectedMessages[0];
      setLocalError(msg);
      onErrorRef.current?.(msg);
    }

    if (accepted.length === 0) return;

    setQueue((prev) => {
      if (!multiple) {
        prev.forEach((old) => {
          if (old.previewUrl.startsWith('blob:')) {
            URL.revokeObjectURL(old.previewUrl);
          }
        });
        return accepted.slice(0, 1);
      }
      return [...prev, ...accepted].slice(0, maxFiles);
    });
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      enqueueFiles(e.target.files);
    }
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (disabled) return;
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      enqueueFiles(e.dataTransfer.files);
    }
  };

  const handleRetryItem = (itemId: string) => {
    setLocalError(null);
    setQueue((prev) =>
      prev.map((item) =>
        item.id === itemId
          ? {
              ...item,
              status: 'queued',
              progress: 0,
              stage: 'Reenviando para o Amazon S3...',
              error: undefined,
            }
          : item
      )
    );
  };

  const handleRemoveItem = (itemId: string) => {
    if (activeUploadId === itemId) {
      cancelUpload();
      setActiveUploadId(null);
      processingRef.current = false;
    }
    setQueue((prev) => {
      const target = prev.find((i) => i.id === itemId);
      if (target?.previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter((i) => i.id !== itemId);
    });
  };

  const uploadedItems = queue
    .filter((item): item is QueuedImageItem & { result: UploadedS3ImageItem } =>
      item.status === 'uploaded' && Boolean(item.result)
    )
    .map((item) => item.result);

  const isUploadingAny = queue.some(
    (item) => item.status === 'uploading' || item.status === 'queued'
  );
  const canAddMore = multiple ? queue.length < maxFiles : true;

  return (
    <div className="space-y-4">
      <div
        onDragEnter={(e) => {
          e.preventDefault();
          if (!disabled) setIsDragging(true);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setIsDragging(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          if (e.currentTarget === e.target) setIsDragging(false);
        }}
        onDrop={handleDrop}
        className={`flex flex-col items-center justify-center rounded-2xl border border-dashed px-5 py-7 text-center transition-colors ${
          isDragging
            ? 'border-sky-500 bg-sky-50/70 dark:border-sky-400 dark:bg-sky-950/30'
            : 'border-zinc-300 bg-zinc-50/70 dark:border-zinc-700 dark:bg-zinc-900/40'
        }`}
      >
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-zinc-200/80 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200">
          <CloudUpload className="h-5 w-5" />
        </div>

        <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{title}</p>
        <p className="mt-1 max-w-md text-xs text-zinc-500 dark:text-zinc-400">
          {subtitle ||
            (multiple
              ? `Arraste e solte ou escolha até ${maxFiles} imagens (JPG, PNG, WebP até ${maxImageSizeMB} MB)`
              : `Arraste e solte ou escolha uma imagem (JPG, PNG, WebP até ${maxImageSizeMB} MB)`)}
        </p>

        <p className="mt-2 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
          Armazenamento:{' '}
          <span className="font-mono text-zinc-700 dark:text-zinc-300">
            {formatEndpointLabel(resolvedApiBaseUrl)}
          </span>
          {mediaDeliveryStatus?.storageProvider === 'aws-s3' && mediaDeliveryStatus.bucket
            ? ` · ${mediaDeliveryStatus.bucket}`
            : ''}
          {mediaDeliveryStatus?.shardCloudCdn?.enabled &&
          mediaDeliveryStatus?.shardCloudCdn?.fallbackOnS3Failure
            ? ` · Fallback CDN ShardCloud (${mediaDeliveryStatus.shardCloudCdn.maxStorageGB} GB)`
            : ''}
        </p>

        <input
          id={inputId}
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif,image/*"
          multiple={multiple}
          disabled={disabled || !canAddMore}
          onChange={handleFileInputChange}
          className="hidden"
        />

        <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
          {extraActions}
          <button
            type="button"
            disabled={disabled || !canAddMore}
            onClick={() => inputRef.current?.click()}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-zinc-900 px-5 text-sm font-semibold text-white transition-colors hover:bg-zinc-800 focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:outline-none disabled:opacity-50 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200"
          >
            <ImagePlus className="h-4 w-4" />
            <span>
              {queue.length > 0 && multiple && canAddMore
                ? `Adicionar mais (${queue.length}/${maxFiles})`
                : buttonLabel}
            </span>
          </button>
        </div>
      </div>

      {localError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:bg-rose-950/30 dark:text-rose-300"
        >
          <div className="flex min-w-0 items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span className="truncate">{localError}</span>
          </div>
          <button
            type="button"
            onClick={() => setLocalError(null)}
            aria-label="Fechar aviso"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-rose-600 hover:bg-rose-100 dark:text-rose-300 dark:hover:bg-rose-900/50"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {queue.length > 0 && (
        <div className="rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
          <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-2.5 dark:border-zinc-800">
            <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
              Fila de envio para Amazon S3 ({uploadedItems.length}/{queue.length})
            </span>
            {onContinue && uploadedItems.length > 0 && (
              <button
                type="button"
                disabled={isUploadingAny}
                onClick={() => onContinue(uploadedItems)}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-sky-700 focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:outline-none disabled:opacity-50"
              >
                <span>{continueLabel}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <ul className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
            {queue.map((item) => {
              const isCurrent = item.id === activeUploadId && item.status === 'uploading';
              const displayProgress = isCurrent ? hookProgress : item.progress;
              const displayStage = isCurrent && hookStage ? hookStage : item.stage;
              const displayLoaded = isCurrent ? hookLoadedBytes : item.loadedBytes;
              const displayTotal =
                isCurrent && hookTotalBytes > 0 ? hookTotalBytes : item.totalBytes;

              return (
                <li key={item.id} className="flex items-center gap-3 px-4 py-3">
                  <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-zinc-200 bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900">
                    <img
                      src={item.previewUrl}
                      alt={item.file.name}
                      className="h-full w-full object-cover"
                    />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        {item.file.name}
                      </p>
                      <span className="shrink-0 font-mono text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                        {item.status === 'uploading'
                          ? `${displayProgress}%`
                          : formatCompactSize(displayTotal)}
                      </span>
                    </div>

                    {item.status === 'uploading' ? (
                      <div className="mt-1.5 space-y-1">
                        <div
                          role="progressbar"
                          aria-label={`Progresso de envio de ${item.file.name}`}
                          aria-valuenow={displayProgress}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800"
                        >
                          <div
                            className="h-full rounded-full bg-sky-600 transition-[width] duration-150 dark:bg-sky-400"
                            style={{ width: `${Math.min(100, Math.max(4, displayProgress))}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                          <span className="flex items-center gap-1.5 truncate">
                            <Loader2 className="h-3 w-3 shrink-0 animate-spin text-sky-600 dark:text-sky-400" />
                            <span className="truncate">{displayStage}</span>
                          </span>
                          <span className="shrink-0 font-mono tabular-nums">
                            {formatCompactSize(displayLoaded)} / {formatCompactSize(displayTotal)}
                          </span>
                        </div>
                      </div>
                    ) : item.status === 'uploaded' ? (
                      <div className="mt-1 flex items-center gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">
                          {getProviderLabel(item.result?.storageProvider)}
                          {item.result?.savedPercent && item.result.savedPercent >= 5
                            ? ` · Otimizada (-${item.result.savedPercent}%)`
                            : ''}
                          {item.result?.key ? ` · ${item.result.key}` : ''}
                        </span>
                      </div>
                    ) : item.status === 'error' ? (
                      <div className="mt-1 flex items-center gap-1.5 text-[11px] text-rose-600 dark:text-rose-400">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{item.error || 'Erro ao enviar'}</span>
                      </div>
                    ) : (
                      <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                        {item.stage}
                      </p>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    {item.status === 'error' && (
                      <button
                        type="button"
                        onClick={() => handleRetryItem(item.id)}
                        aria-label={`Tentar novamente ${item.file.name}`}
                        className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-sky-600 hover:bg-sky-50 focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:outline-none dark:text-sky-400 dark:hover:bg-sky-950/40"
                      >
                        <RotateCcw className="h-4 w-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleRemoveItem(item.id)}
                      aria-label={
                        item.status === 'uploading'
                          ? `Cancelar envio de ${item.file.name}`
                          : `Remover ${item.file.name}`
                      }
                      className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-zinc-500 hover:bg-zinc-100 hover:text-rose-600 focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:outline-none dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-rose-400"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
