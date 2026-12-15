import { stat } from 'node:fs/promises';
import type { TranscodeProvider, TranscodeRequest, TranscodeResult } from './interface.js';
import { runProcess } from './process.js';

interface Probe {
  format?: { duration?: string };
  streams?: Array<{ codec_type?: string; width?: number; height?: number; r_frame_rate?: string }>;
}

export class FfmpegProvider implements TranscodeProvider {
  readonly name = 'ffmpeg';

  constructor(
    private readonly ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg',
    private readonly ffprobe = process.env.FFPROBE_PATH || 'ffprobe',
  ) {}

  async transcode(input: TranscodeRequest): Promise<TranscodeResult> {
    const probe = await runProcess(this.ffprobe, [
      '-v',
      'error',
      '-print_format',
      'json',
      '-show_format',
      '-show_streams',
      input.sourcePath,
    ]);
    const parsed = JSON.parse(probe.stdout) as Probe;
    const video = parsed.streams?.find((stream) => stream.codec_type === 'video');
    const duration = parsed.format?.duration ? Number(parsed.format.duration) : Number.NaN;

    await runProcess(this.ffmpeg, [
      '-y',
      '-i',
      input.sourcePath,
      '-vf',
      "scale='min(1280,iw)':-2",
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '23',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-movflags',
      '+faststart',
      input.proxyPath,
    ]);

    let hasThumb = true;
    try {
      await runProcess(this.ffmpeg, [
        '-y',
        '-ss',
        thumbnailSeconds(duration).toFixed(3),
        '-i',
        input.sourcePath,
        '-frames:v',
        '1',
        '-vf',
        'scale=640:-2',
        '-q:v',
        '3',
        input.thumbPath,
      ]);
    } catch (error) {
      hasThumb = false;
      console.error('thumbnail failed', error instanceof Error ? error.message : 'unknown');
    }

    const proxy = await stat(input.proxyPath);

    return {
      durationMs: Number.isFinite(duration) && duration >= 0 ? Math.round(duration * 1000) : null,
      width: positive(video?.width),
      height: positive(video?.height),
      fps: parseFps(video?.r_frame_rate),
      proxySizeBytes: proxy.size,
      hasThumb,
    };
  }
}

// Edited videos often open on black, so the thumbnail is taken a little way in.
function thumbnailSeconds(duration: number): number {
  return Number.isFinite(duration) && duration > 0 ? Math.min(duration * 0.1, 3) : 0;
}

function positive(value: number | undefined): number | null {
  return value && value > 0 ? value : null;
}

function parseFps(rate: string | undefined): number | null {
  if (!rate) return null;
  const [numerator, denominator] = rate.split('/').map(Number);
  if (!numerator || !denominator) return null;
  const fps = numerator / denominator;
  if (!Number.isFinite(fps) || fps <= 0 || fps >= 1000) return null;
  return Math.round(fps * 1000) / 1000;
}
