import { FfmpegProvider } from './ffmpeg.js';
import type { TranscodeProvider, TranscodeRequest, TranscodeResult } from './interface.js';

export class ExternalFallbackProvider implements TranscodeProvider {
  readonly name: string;

  constructor(name: string) {
    this.name = name;
  }

  transcode(_input: TranscodeRequest): Promise<TranscodeResult> {
    return Promise.reject(new Error(`External transcode provider "${this.name}" is not configured`));
  }
}

export function createProviders(): TranscodeProvider[] {
  const providers: TranscodeProvider[] = [new FfmpegProvider()];
  const fallback = process.env.TRANSCODE_FALLBACK_PROVIDER?.trim();
  if (fallback) providers.push(new ExternalFallbackProvider(fallback));
  return providers;
}
