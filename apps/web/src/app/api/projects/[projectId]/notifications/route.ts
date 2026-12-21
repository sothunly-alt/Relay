import { updateNotificationSchema, uuidSchema } from '@relay/shared';
import { requireMember, requireUser } from '../../../../../lib/server/auth';
import { json, throwDbError, withApi } from '../../../../../lib/server/http';
import { createAdminClient } from '../../../../../lib/server/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Turns one Telegram message type on or off for the project. No row means on.
export const PATCH = withApi(async (request, context) => {
  const user = await requireUser();
  const projectId = uuidSchema.parse((await context.params).projectId);
  await requireMember(user.id, projectId, ['admin']);
  const body = updateNotificationSchema.parse(await request.json());

  const admin = createAdminClient();
  const { data: type, error: typeError } = await admin.from('notification_types').select('id').eq('name', body.type).single();
  if (typeError) throwDbError(typeError);
  const { error } = await admin
    .from('notification_preferences')
    .upsert({ project_id: projectId, type_id: type.id, enabled: body.enabled }, { onConflict: 'project_id,type_id' });
  if (error) throwDbError(error);
  return json({ type: body.type, enabled: body.enabled });
});
