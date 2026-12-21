import { uuidSchema } from '@relay/shared';
import { requireMember, requireUser } from '../../../../lib/server/auth';
import { ApiError, json, throwDbError, withApi } from '../../../../lib/server/http';
import { createAdminClient } from '../../../../lib/server/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const DELETE = withApi(async (_request, context) => {
  const user = await requireUser();
  const id = uuidSchema.parse((await context.params).id);

  const admin = createAdminClient();
  const { data: invite, error } = await admin.from('project_invites').select('project_id').eq('id', id).maybeSingle();
  if (error) throwDbError(error);
  if (!invite) throw new ApiError(404, 'NOT_FOUND', 'Not found');
  await requireMember(user.id, invite.project_id, ['admin']);

  const { error: deleteError } = await admin.from('project_invites').delete().eq('id', id);
  if (deleteError) throwDbError(deleteError);
  return json({ deleted: true });
});
