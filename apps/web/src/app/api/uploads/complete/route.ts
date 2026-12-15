import { completeUploadSchema } from '@relay/shared';
import { getVersionAccess, getVersionFile, requireMember, requireUser } from '../../../../lib/server/auth';
import { ApiError, json, throwDbError, withApi } from '../../../../lib/server/http';
import { isSafeStorageKey, uploadPartCount } from '../../../../lib/server/keys';
import { enqueueTranscode } from '../../../../lib/server/notifications';
import { completeMultipartUpload } from '../../../../lib/server/r2';
import { createAdminClient } from '../../../../lib/server/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = withApi(async (request) => {
  const user = await requireUser();
  const body = completeUploadSchema.parse(await request.json());
  const access = await getVersionAccess(body.versionId);
  const original = access ? await getVersionFile(access.version.id, 'original') : null;
  if (!access || !original?.size_bytes || !isSafeStorageKey(original.storage_key)) {
    throw new ApiError(404, 'NOT_FOUND', 'Not found');
  }
  await requireMember(user.id, access.projectId, ['admin', 'editor']);

  if (access.upload.state === 'processing' || access.upload.state === 'ready') {
    return json({ state: 'processing' as const });
  }
  if (access.upload.state !== 'uploading' || access.upload.upload_id !== body.uploadId) {
    throw new ApiError(409, 'CONFLICT', 'This upload cannot be completed');
  }

  const expected = uploadPartCount(original.size_bytes);
  const numbers = body.parts.map((part) => part.partNumber).sort((a, b) => a - b);
  const contiguous = numbers.length === expected && numbers.every((number, index) => number === index + 1);
  if (!contiguous) throw new ApiError(400, 'BAD_REQUEST', 'Upload parts are incomplete');

  await completeMultipartUpload(original.storage_key, body.uploadId, body.parts);
  const admin = createAdminClient();
  const { error } = await admin
    .from('video_uploads')
    .update({ state: 'processing', progress_pct: 0, error: null })
    .eq('version_id', access.version.id)
    .eq('state', 'uploading');
  if (error) throwDbError(error);
  await enqueueTranscode(access.version.id);
  return json({ state: 'processing' as const });
});
