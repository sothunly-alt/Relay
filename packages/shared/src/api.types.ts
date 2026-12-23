import type { z } from 'zod';
import type { CommentStatus } from './enums.js';
import type { CommentReplyRow, CommentRow, SubtitleRow, VideoRow } from './database.types.js';
import {
  acceptInviteSchema,
  completeUploadSchema,
  telegramMiniAppSchema,
  createBatchSchema,
  createCommentSchema,
  createProjectSchema,
  initUploadsSchema,
  retryUploadSchema,
  updateCommentSchema,
  updateVideoStatusSchema,
} from './schemas.js';

export const API_ROUTES = {
  batches: '/api/batches',
  uploadsInit: '/api/uploads/init',
  uploadsComplete: '/api/uploads/complete',
  uploadsRetry: '/api/uploads/retry',
  playback: (versionId: string) => `/api/playback/${versionId}`,
  comments: '/api/comments',
  commentById: (id: string) => `/api/comments/${id}`,
  status: '/api/status',
  subtitles: '/api/subtitles',
  projects: '/api/projects',
  invitesAccept: '/api/invites/accept',
  telegramMiniApp: '/api/auth/telegram-mini-app',
} as const;

export type ApiErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'BAD_REQUEST'
  | 'CONFLICT'
  | 'UNPROCESSABLE_ENTITY'
  | 'STORAGE_ERROR'
  | 'INTERNAL_ERROR';

export interface ApiErrorResponse {
  error: {
    code: ApiErrorCode;
    message: string;
    details?: unknown;
  };
}

export type CreateBatchRequest = z.infer<typeof createBatchSchema>;
export interface CreateBatchResponse {
  batchId: string;
}

export type InitUploadsRequest = z.infer<typeof initUploadsSchema>;
export interface InitUploadVideoResult {
  videoId: string;
  versionId: string;
  uploadId: string;
  partUrls: string[];
}
export interface InitUploadsResponse {
  videos: InitUploadVideoResult[];
}

export type CompleteUploadRequest = z.infer<typeof completeUploadSchema>;
export interface CompleteUploadResponse {
  state: 'processing';
}

export interface PlaybackSubtitleTrack {
  lang: string;
  url: string;
}
export interface GetPlaybackResponse {
  proxyUrl: string;
  thumbUrl: string | null;
  subtitles: PlaybackSubtitleTrack[];
}

export type CreateCommentRequest = z.infer<typeof createCommentSchema>;
export type CreateCommentResponse = CommentRow | CommentReplyRow;

export type UpdateCommentRequest = z.infer<typeof updateCommentSchema>;
export type UpdateCommentResponse = CommentRow & { status: CommentStatus };

export type UpdateVideoStatusRequest = z.infer<typeof updateVideoStatusSchema>;
export type UpdateVideoStatusResponse = VideoRow;

export interface CreateSubtitleRequest {
  versionId: string;
  lang: string;
  file: Blob;
}
export type CreateSubtitleResponse = SubtitleRow;

export type RetryUploadRequest = z.infer<typeof retryUploadSchema>;
export interface RetryUploadResponse {
  state: 'processing';
}

export type CreateProjectRequest = z.input<typeof createProjectSchema>;
export interface CreateProjectResponse {
  projectId: string;
  inviteToken: string;
}

export type AcceptInviteRequest = z.infer<typeof acceptInviteSchema>;
export interface AcceptInviteResponse {
  projectId: string;
}

export type TelegramMiniAppRequest = z.infer<typeof telegramMiniAppSchema>;
export interface TelegramMiniAppResponse {
  accessToken: string;
  refreshToken: string;
  startParam: string | null;
}

export interface RelayApiContract {
  'POST /api/batches': { request: CreateBatchRequest; response: CreateBatchResponse };
  'POST /api/uploads/init': { request: InitUploadsRequest; response: InitUploadsResponse };
  'POST /api/uploads/complete': { request: CompleteUploadRequest; response: CompleteUploadResponse };
  'GET /api/playback/[versionId]': { request: undefined; response: GetPlaybackResponse };
  'POST /api/comments': { request: CreateCommentRequest; response: CreateCommentResponse };
  'PATCH /api/comments/[id]': { request: UpdateCommentRequest; response: UpdateCommentResponse };
  'POST /api/status': { request: UpdateVideoStatusRequest; response: UpdateVideoStatusResponse };
  'POST /api/subtitles': { request: CreateSubtitleRequest; response: CreateSubtitleResponse };
  'POST /api/uploads/retry': { request: RetryUploadRequest; response: RetryUploadResponse };
  'POST /api/projects': { request: CreateProjectRequest; response: CreateProjectResponse };
  'POST /api/invites/accept': { request: AcceptInviteRequest; response: AcceptInviteResponse };
  'POST /api/auth/telegram-mini-app': { request: TelegramMiniAppRequest; response: TelegramMiniAppResponse };
}
