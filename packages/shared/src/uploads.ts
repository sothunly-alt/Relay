export const UPLOAD_PART_SIZE_BYTES = 16 * 1024 * 1024;
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024 * 1024;
export const MAX_FILES_PER_INIT = 20;

export const VIDEO_MIME_TYPES = [
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'video/x-matroska',
  'video/mpeg',
  'video/x-msvideo',
] as const;

export type VideoMimeType = (typeof VIDEO_MIME_TYPES)[number];

export function isVideoMimeType(value: string): value is VideoMimeType {
  return (VIDEO_MIME_TYPES as readonly string[]).includes(value);
}

export function uploadPartCount(sizeBytes: number): number {
  return Math.ceil(sizeBytes / UPLOAD_PART_SIZE_BYTES);
}

export function versionStoragePrefix(projectId: string, versionId: string): string {
  return `projects/${projectId}/versions/${versionId}`;
}

export function masterStorageKey(projectId: string, versionId: string): string {
  return `${versionStoragePrefix(projectId, versionId)}/source`;
}

export function proxyStorageKey(projectId: string, versionId: string): string {
  return `${versionStoragePrefix(projectId, versionId)}/proxy.mp4`;
}

export function thumbStorageKey(projectId: string, versionId: string): string {
  return `${versionStoragePrefix(projectId, versionId)}/thumb.jpg`;
}

export function subtitleStorageKey(projectId: string, versionId: string, lang: string): string {
  return `${versionStoragePrefix(projectId, versionId)}/subtitles/${lang}.vtt`;
}

export function isSafeStorageKey(key: string): boolean {
  return key.startsWith('projects/') && !key.includes('..') && !key.includes('\\');
}
