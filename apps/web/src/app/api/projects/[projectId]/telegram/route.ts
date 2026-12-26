import { DISCONNECTED_ERROR, uuidSchema } from '@relay/shared';
import { requireMember, requireUser } from '../../../../../lib/server/auth';
import { ApiError, json, throwDbError, withApi } from '../../../../../lib/server/http';
import { createAdminClient } from '../../../../../lib/server/supabase';
import { addToGroupUrl, explainTelegramError, sendTestMessage, telegramStatus } from '../../../../../lib/server/telegram-group';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Context = { params: Promise<Record<string, string | string[] | undefined>> };

async function requireAdmin(context: Context): Promise<string> {
  const user = await requireUser();
  const projectId = uuidSchema.parse((await context.params).projectId);
  await requireMember(user.id, projectId, ['admin']);
  return projectId;
}

// The connected group, and a link that adds the bot to one.
export const GET = withApi(async (_request, context) => {
  const projectId = await requireAdmin(context);
  const [status, link] = await Promise.all([
    telegramStatus([projectId]),
    addToGroupUrl(projectId).then(
      (addUrl) => ({ addUrl, setupError: null }),
      (error: unknown) => ({ addUrl: null, setupError: explainTelegramError(error) }),
    ),
  ]);
  return json({ ...status[projectId]!, ...link });
});

// Sends a test message to the connected group.
export const POST = withApi(async (_request, context) => {
  const projectId = await requireAdmin(context);
  const { data, error } = await createAdminClient()
    .from('projects')
    .select('name, project_telegram_settings(chat_id)')
    .eq('id', projectId)
    .single();
  if (error) throwDbError(error);
  const project = data as unknown as { name: string; project_telegram_settings: { chat_id: string } | null };
  if (!project.project_telegram_settings) throw new ApiError(409, 'CONFLICT', 'No Telegram group is connected.');
  try {
    await sendTestMessage(project.project_telegram_settings.chat_id, project.name);
  } catch (caught) {
    throw new ApiError(502, 'INTERNAL_ERROR', explainTelegramError(caught));
  }
  return json({ sent: true });
});

// Disconnects the group. Messages still waiting must not reach it later.
export const DELETE = withApi(async (_request, context) => {
  const projectId = await requireAdmin(context);
  const admin = createAdminClient();
  const { error } = await admin.from('project_telegram_settings').delete().eq('project_id', projectId);
  if (error) throwDbError(error);
  const { data: waiting, error: waitingError } = await admin
    .from('notification_deliveries')
    .select('id, notifications!inner(project_id)')
    .eq('status', 'pending')
    .eq('notifications.project_id', projectId);
  if (waitingError) throwDbError(waitingError);
  if (waiting.length) {
    // Not started yet (error is empty), or already picked up by the worker. Only the first kind is safe to retry.
    const ids = waiting.map((d) => d.id);
    const { error: cancelError } = await admin
      .from('notification_deliveries')
      .update({ status: 'failed', error: DISCONNECTED_ERROR })
      .in('id', ids)
      .eq('status', 'pending')
      .is('error', null);
    if (cancelError) throwDbError(cancelError);
    const { error: startedError } = await admin
      .from('notification_deliveries')
      .update({ status: 'failed', error: `${DISCONNECTED_ERROR} while this was being sent` })
      .in('id', ids)
      .eq('status', 'pending');
    if (startedError) throwDbError(startedError);
  }
  return json({ connected: false });
});
