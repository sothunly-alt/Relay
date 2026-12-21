import { MEMBER_ROLES, updateMemberSchema, uuidSchema } from '@relay/shared';
import { requireMember, requireUser } from '../../../../../../lib/server/auth';
import { json, throwDbError, withApi } from '../../../../../../lib/server/http';
import { createAdminClient } from '../../../../../../lib/server/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// An admin sets a member's Telegram username, used for @mentions in the project's group.
export const PATCH = withApi(async (request, context) => {
  const user = await requireUser();
  const params = await context.params;
  const projectId = uuidSchema.parse(params.projectId);
  const userId = uuidSchema.parse(params.userId);
  await requireMember(user.id, projectId, ['admin']);
  await requireMember(userId, projectId, MEMBER_ROLES); // 404 unless they're in this project
  const body = updateMemberSchema.parse(await request.json());

  const admin = createAdminClient();
  const { error } = await admin
    .from('users')
    .update({ telegram_username: body.telegramUsername || null })
    .eq('id', userId);
  if (error) throwDbError(error);
  return json({ telegramUsername: body.telegramUsername || null });
});
