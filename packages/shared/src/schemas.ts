import { z } from "zod";
import {
  COMMENT_STATUSES,
  INVITE_ROLES,
  LINK_ROLES,
  MEMBER_ROLES,
  NOTIFICATION_TYPES,
  PROJECT_COLORS,
  REVIEW_DECISIONS,
} from "./enums.js";
import { MAX_FILES_PER_INIT, MAX_UPLOAD_BYTES } from "./uploads.js";

export const uuidSchema = z.string().uuid();

export const createBatchSchema = z.object({
  projectId: uuidSchema,
  title: z.string().trim().min(1).max(200),
});

export const uploadFileSchema = z.object({
  name: z.string().trim().min(1).max(255),
  size: z.number().int().positive().max(MAX_UPLOAD_BYTES),
  type: z.string().trim().min(1).max(127),
});

export const initUploadsSchema = z.object({
  batchId: uuidSchema,
  files: z.array(uploadFileSchema).min(1).max(MAX_FILES_PER_INIT),
});

// A new version of an existing video; the note is shown to reviewers on that version.
export const newVersionSchema = z.object({
  file: uploadFileSchema,
  note: z.string().trim().min(1).max(2000).nullable().optional(),
});

export const completedPartSchema = z.object({
  partNumber: z.number().int().positive().max(10_000),
  etag: z.string().trim().min(1).max(200),
});

export const completeUploadSchema = z.object({
  versionId: uuidSchema,
  uploadId: z.string().trim().min(1).max(1024),
  parts: z.array(completedPartSchema).min(1).max(10_000),
});

export const retryUploadSchema = z.object({
  versionId: uuidSchema,
});

export const createCommentSchema = z.object({
  versionId: uuidSchema,
  body: z.string().trim().min(1).max(4000),
  timestampMs: z.number().int().nonnegative().nullable().optional(),
  parentId: uuidSchema.nullable().optional(),
});

export const updateCommentSchema = z.object({
  status: z.enum(COMMENT_STATUSES),
});

export const updateVideoStatusSchema = z.object({
  videoId: uuidSchema,
  versionId: uuidSchema,
  decision: z.enum(REVIEW_DECISIONS),
  message: z.string().trim().min(1).max(2000).nullable().optional(),
});

export const subtitleFieldsSchema = z.object({
  versionId: uuidSchema,
  lang: z
    .string()
    .trim()
    .regex(/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/),
});

export const createProjectSchema = z.object({
  name: z.string().trim().min(1).max(80),
  color: z.enum(PROJECT_COLORS),
  inviteRole: z.enum(LINK_ROLES),
  emails: z
    .array(z.string().trim().toLowerCase().pipe(z.email()))
    .max(50)
    .default([]),
});

export const acceptInviteSchema = z.object({
  token: z.string().regex(/^[0-9a-f]{24}$/),
});

export const resetInviteLinkSchema = z.object({
  role: z.enum(LINK_ROLES),
});

export const createInviteSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  role: z.enum(INVITE_ROLES),
});

// Stored without the leading @; empty clears it.
export const updateMemberSchema = z.object({
  role: z.enum(MEMBER_ROLES).optional(),
  telegramUsername: z
    .string()
    .trim()
    .transform((s) => s.replace(/^@/, ""))
    .pipe(
      z
        .string()
        .regex(
          /^(?:[A-Za-z0-9_]{5,32})?$/,
          "Telegram usernames are 5–32 letters, digits or _",
        ),
    )
    .optional(),
});

export const updateMeSchema = z.object({
  fullName: z.string().trim().min(1).max(80),
});

export const updateNotificationSchema = z.object({
  type: z.enum(NOTIFICATION_TYPES),
  enabled: z.boolean(),
});

export const telegramMiniAppSchema = z.object({
  initData: z.string().trim().min(1).max(4096),
});
