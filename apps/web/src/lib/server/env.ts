import 'server-only';

export interface ServerEnv {
  supabaseUrl: string;
  supabaseAnonKey: string;
  serviceRoleKey: string;
  r2AccountId: string;
  r2AccessKeyId: string;
  r2SecretAccessKey: string;
  r2Bucket: string;
  r2Endpoint: string;
  playbackTtlSeconds: number;
  uploadTtlSeconds: number;
  transcodeMaxAttempts: number;
}

const REQUIRED = [
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'R2_ACCOUNT_ID',
  'R2_ACCESS_KEY_ID',
  'R2_SECRET_ACCESS_KEY',
  'R2_BUCKET_NAME',
  'R2_PUBLIC_ENDPOINT',
] as const;

let cached: ServerEnv | undefined;

export function getServerEnv(): ServerEnv {
  if (cached) return cached;
  const missing = REQUIRED.filter((key) => !process.env[key]);
  if (missing.length > 0) {
    throw new Error(`Missing server environment: ${missing.join(', ')}`);
  }
  cached = {
    supabaseUrl: required('NEXT_PUBLIC_SUPABASE_URL'),
    supabaseAnonKey: required('NEXT_PUBLIC_SUPABASE_ANON_KEY'),
    serviceRoleKey: required('SUPABASE_SERVICE_ROLE_KEY'),
    r2AccountId: required('R2_ACCOUNT_ID'),
    r2AccessKeyId: required('R2_ACCESS_KEY_ID'),
    r2SecretAccessKey: required('R2_SECRET_ACCESS_KEY'),
    r2Bucket: required('R2_BUCKET_NAME'),
    r2Endpoint: required('R2_PUBLIC_ENDPOINT'),
    playbackTtlSeconds: positiveInt('R2_PLAYBACK_URL_TTL_SECONDS', 3600),
    uploadTtlSeconds: positiveInt('R2_UPLOAD_PART_URL_TTL_SECONDS', 3600),
    transcodeMaxAttempts: positiveInt('TRANSCODE_MAX_ATTEMPTS', 3),
  };
  return cached;
}

function required(key: (typeof REQUIRED)[number]): string {
  return process.env[key] ?? '';
}

function positiveInt(key: string, fallback: number): number {
  const raw = process.env[key];
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${key} must be a positive integer`);
  }
  return value;
}
