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

export const NOTIFICATION_TYPES = [
  'batch_ready',
  'revisions_requested',
  'approved',
  'new_comment',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const DELIVERY_STATUSES = ['pending', 'sent', 'failed'] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

export const JOB_STATES = ['queued', 'running', 'done', 'failed'] as const;
export type JobState = (typeof JOB_STATES)[number];

export const PROJECT_COLORS = ['#2F6FEB', '#C5F23A', '#F59E5B', '#7C5CE0', '#15171C'] as const;
export type ProjectColor = (typeof PROJECT_COLORS)[number];

export const INVITE_ROLES = ['reviewer', 'editor', 'admin'] as const;
export type InviteRole = (typeof INVITE_ROLES)[number];
