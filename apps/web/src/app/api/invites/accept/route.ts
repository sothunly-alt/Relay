import { acceptInviteSchema } from '@relay/shared';
import { requireUser } from '../../../../lib/server/auth';
import { json, throwDbError, withApi } from '../../../../lib/server/http';
import { createAdminClient } from '../../../../lib/server/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = withApi(async (request) => {
  const user = await requireUser();
  const body = acceptInviteSchema.parse(await request.json());

  const admin = createAdminClient();
  const { data, error } = await admin.rpc('accept_invite', { p_token: body.token, p_user_id: user.id });
  if (error) throwDbError(error);
  return json({ projectId: data });
});
