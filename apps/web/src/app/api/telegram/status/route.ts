import { requireUser } from '../../../../lib/server/auth';
import { json, throwDbError, withApi } from '../../../../lib/server/http';
import { createAdminClient } from '../../../../lib/server/supabase';
import { telegramStatus } from '../../../../lib/server/telegram-group';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Telegram state of each project the caller belongs to. Only admins get the reason for an error.
export const GET = withApi(async () => {
  const user = await requireUser();
  const { data, error } = await createAdminClient().from('user_roles').select('project_id, roles(name)').eq('user_id', user.id);
  if (error) throwDbError(error);
  const roles = data as unknown as { project_id: string; roles: { name: string } | null }[];
  const status = await telegramStatus(roles.map((r) => r.project_id));
  return json(
    Object.fromEntries(
      roles.map((r) => {
        const { state, error: reason } = status[r.project_id]!;
        return [r.project_id, { state, error: r.roles?.name === 'admin' ? reason : null }];
      }),
    ),
  );
});
