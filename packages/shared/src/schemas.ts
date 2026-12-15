import { z } from 'zod';
import { REVIEW_DECISIONS } from './enums.js';
import { MAX_FILES_PER_INIT, MAX_UPLOAD_BYTES } from './uploads.js';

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

export const completedPartSchema = z.object({
  partNumber: z.number().int().positive().max(10_000),
  etag: z.string().trim().min(1).max(200),
});

export const completeUploadSchema = z.object({
  versionId: uuidSchema,
  uploadId: z.string().trim().min(1).max(200),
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
  resolved: z.boolean(),
});

export const updateVideoStatusSchema = z.object({
  videoId: uuidSchema,
  versionId: uuidSchema,
  decision: z.enum(REVIEW_DECISIONS),
  message: z.string().trim().min(1).max(2000).nullable().optional(),
});

export const subtitleFieldsSchema = z.object({
  versionId: uuidSchema,
  lang: z.string().trim().regex(/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/),
});
