export interface TranscodeRequest {
  sourcePath: string;
  proxyPath: string;
  thumbPath: string;
}

export interface TranscodeResult {
  durationMs: number | null;
  width: number | null;
  height: number | null;
  fps: number | null;
  proxySizeBytes: number;
  hasThumb: boolean;
}

export interface TranscodeProvider {
  readonly name: string;
  transcode(input: TranscodeRequest): Promise<TranscodeResult>;
}
