import { acceptInviteSchema } from '@relay/shared';
import { requireUser } from '../../../../lib/server/auth';
import { ApiError, json, throwDbError, withApi } from '../../../../lib/server/http';
import { createAdminClient } from '../../../../lib/server/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = withApi(async (request) => {
  const user = await requireUser();
  const body = acceptInviteSchema.parse(await request.json());

  const admin = createAdminClient();
  // Admin links from before admins became email-only no longer work.
  const { data: invite, error: inviteError } = await admin.from('project_invites').select('roles(name)').eq('token', body.token).maybeSingle();
  if (inviteError) throwDbError(inviteError);
  if ((invite as unknown as { roles: { name: string } | null } | null)?.roles?.name === 'admin') {
    throw new ApiError(404, 'NOT_FOUND', 'This invite link expired or does not exist');
  }
  const { data, error } = await admin.rpc('accept_invite', { p_token: body.token, p_user_id: user.id });
  if (error) throwDbError(error);
  return json({ projectId: data });
});
