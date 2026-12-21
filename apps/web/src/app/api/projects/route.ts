import { createProjectSchema } from '@relay/shared';
import { requireUser } from '../../../lib/server/auth';
import { json, throwDbError, withApi } from '../../../lib/server/http';
import { createAdminClient } from '../../../lib/server/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = withApi(async (request) => {
  const user = await requireUser();
  const body = createProjectSchema.parse(await request.json());

  const admin = createAdminClient();
  const { data, error } = await admin.rpc('create_project', {
    p_user_id: user.id,
    p_name: body.name,
    p_color: body.color,
    p_invite_role: body.inviteRole,
    p_emails: body.emails,
  });
  if (error) throwDbError(error);

  // The project is already saved, so a failed email is logged, not thrown. email_exists: the account is real and create_project handled it.
  await Promise.all(
    body.emails.map(async (email) => {
      const { error: mailError } = await admin.auth.admin.inviteUserByEmail(email);
      if (mailError && mailError.code !== 'email_exists') console.error(mailError);
    }),
  );
  return json({ projectId: data.projectId, inviteToken: data.inviteToken }, 201);
});
