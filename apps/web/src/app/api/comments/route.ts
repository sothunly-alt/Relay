import { createCommentSchema } from '@relay/shared';
import { getComment, getVersionAccess, requireMember, requireUser } from '../../../lib/server/auth';
import { ApiError, json, throwDbError, withApi } from '../../../lib/server/http';
import { createAdminClient } from '../../../lib/server/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = withApi(async (request) => {
  const user = await requireUser();
  const body = createCommentSchema.parse(await request.json());
  const access = await getVersionAccess(body.versionId);
  if (!access) throw new ApiError(404, 'NOT_FOUND', 'Not found');
  const role = await requireMember(user.id, access.projectId, ['admin', 'editor', 'reviewer']);
  if (role === 'reviewer' && access.upload.state !== 'ready') {
    throw new ApiError(404, 'NOT_FOUND', 'Not found');
  }

  const admin = createAdminClient();
  if (body.parentId) {
    const parent = await getComment(body.parentId);
    if (!parent || parent.version_id !== access.version.id) throw new ApiError(404, 'NOT_FOUND', 'Not found');
    const { data, error } = await admin.rpc('create_reply', {
      p_comment_id: body.parentId,
      p_author_id: user.id,
      p_body: body.body,
    });
    if (error) throwDbError(error);
    return json(data);
  }
  const { data, error } = await admin.rpc('create_comment', {
    p_version_id: access.version.id,
    p_author_id: user.id,
    p_body: body.body,
    p_timestamp_ms: body.timestampMs ?? null,
  });
  if (error) throwDbError(error);
  return json(data);
});
