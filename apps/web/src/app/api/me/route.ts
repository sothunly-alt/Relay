import { updateMeSchema } from '@relay/shared';
import { requireUser } from '../../../lib/server/auth';
import { ApiError, json, throwDbError, withApi } from '../../../lib/server/http';
import { createAdminClient } from '../../../lib/server/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// People change their own display name. The profile is what teammates see; the login copy greets them.
export const PATCH = withApi(async (request) => {
  const user = await requireUser();
  const { fullName } = updateMeSchema.parse(await request.json());
  const admin = createAdminClient();
  const { error } = await admin.from('users').update({ full_name: fullName }).eq('id', user.id);
  if (error) throwDbError(error);
  const { error: authError } = await admin.auth.admin.updateUserById(user.id, {
    user_metadata: { ...user.user_metadata, full_name: fullName },
  });
  if (authError) throw new ApiError(502, 'INTERNAL_ERROR', 'Your name was saved, but not everywhere yet. Try again.');
  return json({ fullName });
});
