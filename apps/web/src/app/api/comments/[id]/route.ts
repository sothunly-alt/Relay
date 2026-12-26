import { canSetCommentStatus, updateCommentSchema, uuidSchema } from '@relay/shared';
import { getComment, getVersionAccess, requireMember, requireUser } from '../../../../lib/server/auth';
import { ApiError, json, throwDbError, withApi } from '../../../../lib/server/http';
import { createAdminClient } from '../../../../lib/server/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const PATCH = withApi(async (request, context) => {
  const user = await requireUser();
  const { id: rawId } = await context.params;
  const id = uuidSchema.parse(rawId);
  const body = updateCommentSchema.parse(await request.json());
  const comment = await getComment(id);
  if (!comment) throw new ApiError(404, 'NOT_FOUND', 'Not found');
  const access = await getVersionAccess(comment.version_id);
  if (!access) throw new ApiError(404, 'NOT_FOUND', 'Not found');
  const role = await requireMember(user.id, access.projectId, ['admin', 'editor', 'reviewer']);
  if (role === 'reviewer' && access.upload.state !== 'ready') {
    throw new ApiError(404, 'NOT_FOUND', 'Not found');
  }

  const admin = createAdminClient();
  const { data: latest, error: latestError } = await admin
    .from('comment_status_changes')
    .select('status')
    .eq('comment_id', comment.id)
    .order('changed_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (latestError) throwDbError(latestError);
  if (!canSetCommentStatus(role, latest?.status ?? 'open', body.status)) {
    throw new ApiError(
      403,
      'FORBIDDEN',
      role === 'editor' ? 'Only a reviewer can resolve a note or reopen a resolved one' : 'Only an editor can mark a note fixed',
    );
  }

  const { data, error } = await admin.rpc('set_comment_status', {
    p_comment_id: comment.id,
    p_user_id: user.id,
    p_status: body.status,
  });
  if (error || !data) throwDbError(error ?? { message: 'Status was not saved' });
  return json({ ...comment, status: data.status });
});
