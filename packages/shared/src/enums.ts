export const MEMBER_ROLES = ['editor', 'reviewer', 'admin'] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];

export const VIDEO_STATUSES = ['pending', 'revisions', 'approved'] as const;
export type VideoStatus = (typeof VIDEO_STATUSES)[number];

export const UPLOAD_STATES = ['uploading', 'processing', 'ready', 'failed'] as const;
export type UploadState = (typeof UPLOAD_STATES)[number];

export const FILE_KINDS = ['original', 'review_copy', 'thumbnail'] as const;
export type FileKind = (typeof FILE_KINDS)[number];

export const REVIEW_DECISIONS = ['approved', 'revisions'] as const;
export type ReviewDecision = (typeof REVIEW_DECISIONS)[number];

export const COMMENT_STATUSES = ['open', 'fixed', 'resolved'] as const;
export type CommentStatus = (typeof COMMENT_STATUSES)[number];

// Open -> Fixed (the editor says it's done) -> Resolved (the reviewer confirmed it).
// Editors can't resolve a note or touch a resolved one. Admins can review and edit.
export function canSetCommentStatus(role: 'admin' | 'editor' | 'reviewer', from: CommentStatus, to: CommentStatus): boolean {
  if (role === 'editor') return from !== 'resolved' && to !== 'resolved';
  if (role === 'reviewer') return to !== 'fixed';
  return role === 'admin';
}

export const NOTIFICATION_TYPES = [
  'batch_ready',
  'revisions_requested',
  'approved',
  'new_comment',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const DELIVERY_STATUSES = ['pending', 'sent', 'failed'] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

export const DISCONNECTED_ERROR = 'The Telegram group was disconnected';

// True only when no attempt can have reached the group: Telegram refused every one, or it was never tried.
// Timeouts and server errors are left out, because Telegram may have posted the message anyway.
// The worker tries three times by itself; before that it can still add another attempt. Newest first.
export function canRetryDelivery(attempts: { status: DeliveryStatus; error: string | null }[]): boolean {
  const [last, ...earlier] = attempts;
  if (!last) return false;
  const refused = (a: { status: DeliveryStatus; error: string | null }) =>
    a.status === 'failed' &&
    /^(Bad Request|Forbidden|Unauthorized|Not Found|Too Many Requests)\b|^Telegram bot token or chat id is not configured$/.test(a.error ?? '');
  const cancelled = last.status === 'failed' && last.error === DISCONNECTED_ERROR;
  return (cancelled || (refused(last) && attempts.length >= 3)) && earlier.every(refused);
}

export const JOB_STATES = ['queued', 'running', 'done', 'failed'] as const;
export type JobState = (typeof JOB_STATES)[number];

export const PROJECT_COLORS = ['#2F6FEB', '#C5F23A', '#F59E5B', '#7C5CE0', '#15171C'] as const;
export type ProjectColor = (typeof PROJECT_COLORS)[number];

export const INVITE_ROLES = ['reviewer', 'editor', 'admin'] as const;
export type InviteRole = (typeof INVITE_ROLES)[number];

// Anyone holding a link can join with it, so admins are invited by email only.
export const LINK_ROLES = ['reviewer', 'editor'] as const;
export type LinkRole = (typeof LINK_ROLES)[number];
