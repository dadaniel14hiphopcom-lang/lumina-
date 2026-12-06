import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

interface FfprobeStream {
  codec_type?: string;
  codec_name?: string;
  pix_fmt?: string;
  width?: number;
  height?: number;
  bit_rate?: string;
  r_frame_rate?: string;
  avg_frame_rate?: string;
}

interface FfprobeFormat {
  format_name?: string;
  bit_rate?: string;
  duration?: string;
  size?: string;
}

interface FfprobeOutput {
  streams?: FfprobeStream[];
  format?: FfprobeFormat;
}

export interface NormalizedVideoFileResult {
  filePath: string;
  contentType: string;
  ext: string;
  transcoded: boolean;
  originalBytes: number;
  finalBytes: number;
  cleanupTempFiles: () => void;
}

let cachedFfmpegSupport: boolean | null = null;

export async function hasFfmpegSupport(): Promise<boolean> {
  if (cachedFfmpegSupport !== null) {
    return cachedFfmpegSupport;
  }
  try {
    await execFileAsync('ffmpeg', ['-version'], { timeout: 4_000, maxBuffer: 512 * 1024 });
    await execFileAsync('ffprobe', ['-version'], { timeout: 4_000, maxBuffer: 512 * 1024 });
    cachedFfmpegSupport = true;
  } catch {
    cachedFfmpegSupport = false;
  }
  return cachedFfmpegSupport;
}

async function probeVideoFile(filePath: string): Promise<FfprobeOutput | null> {
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      [
        '-v',
        'quiet',
        '-print_format',
        'json',
        '-show_streams',
        '-show_format',
        filePath,
      ],
      { timeout: 15_000, maxBuffer: 2 * 1024 * 1024 }
    );
    return JSON.parse(stdout || '{}') as FfprobeOutput;
  } catch {
    return null;
  }
}

function parseFps(rate?: string): number {
  if (!rate) return 0;
  const parts = rate.split('/');
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0) {
      return num / den;
    }
  }
  const single = Number(rate);
  return Number.isFinite(single) ? single : 0;
}

function isWebReadyMp4(probe: FfprobeOutput | null): boolean {
  if (!probe?.streams?.length) return false;
  const formatName = (probe.format?.format_name || '').toLowerCase();
  const isMp4Container = formatName.split(',').includes('mp4');
  if (!isMp4Container) return false;

  const video = probe.streams.find((s) => s.codec_type === 'video');
  if (!video || video.codec_name !== 'h264') return false;
  if (video.pix_fmt && video.pix_fmt !== 'yuv420p') return false;

  const audio = probe.streams.find((s) => s.codec_type === 'audio');
  if (audio && audio.codec_name !== 'aac' && audio.codec_name !== 'mp3') {
    return false;
  }

  return true;
}

function isWebReadyH264Stream(probe: FfprobeOutput | null): boolean {
  if (!probe?.streams?.length) return false;
  const video = probe.streams.find((s) => s.codec_type === 'video');
  if (!video || video.codec_name !== 'h264') return false;
  if (video.pix_fmt && video.pix_fmt !== 'yuv420p') return false;

  const audio = probe.streams.find((s) => s.codec_type === 'audio');
  if (audio && audio.codec_name !== 'aac' && audio.codec_name !== 'mp3') {
    return false;
  }
  return true;
}

function shouldKeepWithoutReencode(probe: FfprobeOutput, originalBytes: number): boolean {
  if (!isWebReadyMp4(probe) && !isWebReadyH264Stream(probe)) {
    return false;
  }
  const video = probe.streams?.find((s) => s.codec_type === 'video');
  if (!video) return false;

  const width = Number(video.width || 0);
  const height = Number(video.height || 0);
  const longEdge = Math.max(width, height);
  const shortEdge = Math.min(width, height);
  // Downscale 4K/oversized streams cleanly to Full HD (1920x1080)
  if (longEdge > 1920 || shortEdge > 1080) {
    return false;
  }

  const fps = parseFps(video.avg_frame_rate) || parseFps(video.r_frame_rate);
  if (fps > 33) {
    return false;
  }

  const durationSec = Number(probe.format?.duration || 0);
  const formatBitrate = Number(probe.format?.bit_rate || 0);
  const videoBitrate = Number(video.bit_rate || 0);
  const effectiveBitrate =
    videoBitrate ||
    formatBitrate ||
    (durationSec > 0 ? Math.round((originalBytes * 8) / durationSec) : 0);

  // Only skip re-encoding if already web-ready H.264 MP4 AND compact (<= 1.85 Mbps)
  return effectiveBitrate > 0 && effectiveBitrate <= 1_850_000;
}

/**
 * Optimizes and normalizes uploaded videos/Reels/Stories into web-universal H.264 + AAC MP4
 * with visually-lossless CRF 21 compression, +faststart streaming atom placement, and smart
 * Full-HD (1080p) ceiling so storage space drops dramatically without losing visual sharpness.
 */
export async function normalizeVideoFileForWeb(params: {
  inputPath: string;
  originalExt: string;
  originalContentType: string;
  workDir: string;
}): Promise<NormalizedVideoFileResult> {
  const safeInput = path.resolve(params.inputPath);
  const safeWorkDir = path.resolve(params.workDir);
  if (!safeInput.startsWith(safeWorkDir + path.sep)) {
    throw new Error('Caminho de vídeo inválido para processamento.');
  }

  const originalBytes = fs.existsSync(safeInput) ? fs.statSync(safeInput).size : 0;
  const probe = await probeVideoFile(safeInput);
  if (!probe) {
    return {
      filePath: safeInput,
      contentType: params.originalContentType,
      ext: params.originalExt,
      transcoded: false,
      originalBytes,
      finalBytes: originalBytes,
      cleanupTempFiles: () => {},
    };
  }

  const outName = `norm_${Date.now()}_${crypto.randomBytes(6).toString('hex')}.mp4`;
  const safeOutput = path.resolve(safeWorkDir, outName);
  if (!safeOutput.startsWith(safeWorkDir + path.sep)) {
    throw new Error('Caminho de saída inválido para processamento.');
  }

  const cleanupOut = () => {
    try {
      if (fs.existsSync(safeOutput)) fs.unlinkSync(safeOutput);
    } catch {
      // Ignore cleanup errors
    }
  };

  const alreadyWebReady = isWebReadyMp4(probe) || isWebReadyH264Stream(probe);

  // Fast lossless container remux (+faststart) when stream is already compact & <= 1080p
  if (shouldKeepWithoutReencode(probe, originalBytes)) {
    try {
      await execFileAsync(
        'ffmpeg',
        ['-y', '-i', safeInput, '-c', 'copy', '-movflags', '+faststart', safeOutput],
        { timeout: 30_000, maxBuffer: 2 * 1024 * 1024 }
      );
      if (fs.existsSync(safeOutput)) {
        const outSize = fs.statSync(safeOutput).size;
        if (outSize > 0) {
          return {
            filePath: safeOutput,
            contentType: 'video/mp4',
            ext: 'mp4',
            transcoded: true,
            originalBytes,
            finalBytes: outSize,
            cleanupTempFiles: cleanupOut,
          };
        }
      }
    } catch {
      cleanupOut();
    }
  }

  // High-efficiency visually-lossless H.264 compression (CRF 21, Lanczos 1080p ceiling, +faststart)
  const videoStream = probe.streams?.find((s) => s.codec_type === 'video');
  const audioStream = probe.streams?.find((s) => s.codec_type === 'audio');
  const detectedFps =
    parseFps(videoStream?.avg_frame_rate) || parseFps(videoStream?.r_frame_rate);

  const vfSteps = [
    "scale='min(iw,if(gt(iw,ih),1920,1080))':'min(ih,if(gt(iw,ih),1080,1920))':force_original_aspect_ratio=decrease:flags=lanczos",
    'scale=trunc(iw/2)*2:trunc(ih/2)*2',
  ];
  if (detectedFps > 33) {
    vfSteps.push('fps=30');
  }

  const audioBitrate = Number(audioStream?.bit_rate || 0);
  const canCopyAac =
    audioStream?.codec_name === 'aac' && audioBitrate > 0 && audioBitrate <= 160_000;
  const audioArgs = !audioStream
    ? ['-an']
    : canCopyAac
    ? ['-c:a', 'copy']
    : ['-c:a', 'aac', '-b:a', '128k', '-ac', '2'];

  const ffmpegPreset = originalBytes > 24 * 1024 * 1024 ? 'faster' : 'medium';

  try {
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-i',
        safeInput,
        '-map_metadata',
        '-1',
        '-c:v',
        'libx264',
        '-preset',
        ffmpegPreset,
        '-crf',
        '21',
        '-profile:v',
        'high',
        '-level',
        '4.1',
        '-maxrate',
        '4500k',
        '-bufsize',
        '9000k',
        '-pix_fmt',
        'yuv420p',
        '-vf',
        vfSteps.join(','),
        ...audioArgs,
        '-movflags',
        '+faststart',
        safeOutput,
      ],
      { timeout: 120_000, maxBuffer: 4 * 1024 * 1024 }
    );

    if (fs.existsSync(safeOutput)) {
      const compressedSize = fs.statSync(safeOutput).size;
      if (compressedSize > 0) {
        // Safeguard: never inflate an already web-ready H.264 MP4
        if (alreadyWebReady && compressedSize >= originalBytes * 0.98) {
          cleanupOut();
          try {
            await execFileAsync(
              'ffmpeg',
              ['-y', '-i', safeInput, '-c', 'copy', '-movflags', '+faststart', safeOutput],
              { timeout: 30_000, maxBuffer: 2 * 1024 * 1024 }
            );
            if (fs.existsSync(safeOutput) && fs.statSync(safeOutput).size > 0) {
              const remuxSize = fs.statSync(safeOutput).size;
              return {
                filePath: safeOutput,
                contentType: 'video/mp4',
                ext: 'mp4',
                transcoded: true,
                originalBytes,
                finalBytes: remuxSize,
                cleanupTempFiles: cleanupOut,
              };
            }
          } catch {
            cleanupOut();
          }
          return {
            filePath: safeInput,
            contentType: params.originalContentType,
            ext: params.originalExt,
            transcoded: false,
            originalBytes,
            finalBytes: originalBytes,
            cleanupTempFiles: () => {},
          };
        }

        return {
          filePath: safeOutput,
          contentType: 'video/mp4',
          ext: 'mp4',
          transcoded: true,
          originalBytes,
          finalBytes: compressedSize,
          cleanupTempFiles: cleanupOut,
        };
      }
    }
  } catch {
    cleanupOut();
  }

  return {
    filePath: safeInput,
    contentType: params.originalContentType,
    ext: params.originalExt,
    transcoded: false,
    originalBytes,
    finalBytes: originalBytes,
    cleanupTempFiles: () => {},
  };
}
