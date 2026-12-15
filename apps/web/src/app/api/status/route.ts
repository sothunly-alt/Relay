import { updateVideoStatusSchema } from '@relay/shared';
import { getVersionAccess, requireMember, requireUser } from '../../../lib/server/auth';
import { ApiError, json, throwDbError, withApi } from '../../../lib/server/http';
import { createAdminClient } from '../../../lib/server/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = withApi(async (request) => {
  const user = await requireUser();
  const body = updateVideoStatusSchema.parse(await request.json());
  const access = await getVersionAccess(body.versionId);
  if (!access || access.version.video_id !== body.videoId) throw new ApiError(404, 'NOT_FOUND', 'Not found');
  await requireMember(user.id, access.projectId, ['admin', 'reviewer']);
  if (access.upload.state !== 'ready') {
    throw new ApiError(409, 'CONFLICT', 'Only a ready version can be reviewed');
  }

  const admin = createAdminClient();
  const { data, error } = await admin.rpc('apply_review_decision', {
    p_video_id: body.videoId,
    p_version_id: access.version.id,
    p_reviewer_id: user.id,
    p_decision: body.decision,
    p_message: body.message ?? null,
  });
  if (error) throwDbError(error);
  return json(data);
});
