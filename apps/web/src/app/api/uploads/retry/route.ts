import { retryUploadSchema } from '@relay/shared';
import { getVersionAccess, requireMember, requireUser } from '../../../../lib/server/auth';
import { ApiError, json, throwDbError, withApi } from '../../../../lib/server/http';
import { enqueueTranscode } from '../../../../lib/server/notifications';
import { createAdminClient } from '../../../../lib/server/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = withApi(async (request) => {
  const user = await requireUser();
  const body = retryUploadSchema.parse(await request.json());
  const access = await getVersionAccess(body.versionId);
  if (!access) throw new ApiError(404, 'NOT_FOUND', 'Not found');
  await requireMember(user.id, access.projectId, ['admin', 'editor']);

  if (access.upload.state === 'processing') return json({ state: 'processing' as const });
  if (access.upload.state !== 'failed') throw new ApiError(409, 'CONFLICT', 'Only a failed upload can be retried');

  const admin = createAdminClient();
  const { error } = await admin
    .from('video_uploads')
    .update({ state: 'processing', progress_pct: 0, error: null })
    .eq('version_id', access.version.id)
    .eq('state', 'failed');
  if (error) throwDbError(error);
  await enqueueTranscode(access.version.id);
  return json({ state: 'processing' as const });
});
