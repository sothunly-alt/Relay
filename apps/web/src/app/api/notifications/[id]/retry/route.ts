import { canRetryDelivery, uuidSchema } from '@relay/shared';
import { requireMember, requireUser } from '../../../../../lib/server/auth';
import { ApiError, json, throwDbError, withApi } from '../../../../../lib/server/http';
import { createAdminClient } from '../../../../../lib/server/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Queues a message again, only when it certainly never reached Telegram.
export const POST = withApi(async (_request, context) => {
  const user = await requireUser();
  const id = uuidSchema.parse((await context.params).id);
  const admin = createAdminClient();

  const { data: notification, error } = await admin.from('notifications').select('project_id').eq('id', id).maybeSingle();
  if (error) throwDbError(error);
  if (!notification) throw new ApiError(404, 'NOT_FOUND', 'Not found');
  await requireMember(user.id, notification.project_id, ['admin']);

  const [deliveries, group] = await Promise.all([
    admin.from('notification_deliveries').select('id, status, error').eq('notification_id', id).order('created_at', { ascending: false }),
    admin.from('project_telegram_settings').select('chat_id').eq('project_id', notification.project_id).maybeSingle(),
  ]);
  if (deliveries.error) throwDbError(deliveries.error);
  if (group.error) throwDbError(group.error);
  if (!group.data) throw new ApiError(409, 'CONFLICT', 'Connect a Telegram group first.');
  const refuse = () => new ApiError(409, 'CONFLICT', 'This message can’t be sent again: it may already be in the group or on its way.');
  if (!canRetryDelivery(deliveries.data)) throw refuse();

  // Reuses the failed row, so two admins pressing Retry together still send one message.
  const { data: queued, error: queueError } = await admin
    .from('notification_deliveries')
    .update({ status: 'pending', error: null, chat_id: group.data.chat_id, send_after: new Date().toISOString() })
    .eq('id', deliveries.data[0]!.id)
    .eq('status', 'failed')
    .select('id');
  if (queueError) throwDbError(queueError);
  if (!queued.length) throw refuse();
  return json({ queued: true });
});
