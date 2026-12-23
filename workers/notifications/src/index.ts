import { NOTIFICATION_TYPES, type NotificationDeliveryRow, type NotificationType } from '@relay/shared';
import { formatNotification } from './formatter.js';
import { createAdmin } from './supabase.js';
import { sendTelegram } from './telegram.js';

const MAX_DELIVERIES = 3;
let stopping = false;

process.on('SIGINT', () => {
  stopping = true;
});
process.on('SIGTERM', () => {
  stopping = true;
});

async function deliver(row: NotificationDeliveryRow): Promise<void> {
  const admin = createAdmin();
  const { data: notification, error } = await admin
    .from('notifications')
    .select('project_id, type_id, payload')
    .eq('id', row.notification_id)
    .maybeSingle();
  if (error || !notification) throw new Error(error?.message || 'Notification was not found');

  const { data: typeRow, error: typeError } = await admin
    .from('notification_types')
    .select('name')
    .eq('id', notification.type_id)
    .maybeSingle();
  if (typeError || !typeRow) throw new Error(typeError?.message || 'Notification type was not found');

  const { data: project, error: projectError } = await admin
    .from('projects')
    .select('name')
    .eq('id', notification.project_id)
    .maybeSingle();
  if (projectError || !project) throw new Error(projectError?.message || 'Project was not found');

  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = row.chat_id || process.env.TELEGRAM_DEFAULT_CHAT_ID;
  if (!token || !chatId) throw new Error('Telegram bot token or chat id is not configured');

  const threadRaw =
    chatId === process.env.TELEGRAM_DEFAULT_CHAT_ID ? (process.env.TELEGRAM_DEFAULT_THREAD_ID ?? '') : '';
  const thread = /^-?\d+$/.test(threadRaw) ? Number(threadRaw) : undefined;
  const appBaseUrl = (process.env.NEXT_PUBLIC_APP_URL || process.env.APP_BASE_URL || 'http://localhost:3001').replace(/\/$/, '');
  const type = (NOTIFICATION_TYPES as readonly string[]).includes(typeRow.name)
    ? (typeRow.name as NotificationType)
    : null;
  const botUsername = process.env.TELEGRAM_BOT_USERNAME || (await lookupBotUsername(token));

  await sendTelegram({
    token,
    chatId,
    ...(thread === undefined ? {} : { threadId: thread }),
    text: formatNotification({
      type,
      payload: notification.payload,
      projectId: notification.project_id,
      projectName: project.name,
      appBaseUrl,
      ...(botUsername ? { botUsername } : {}),
    }),
  });
  await markSent(row.id);
}

async function markSent(id: string): Promise<void> {
  const admin = createAdmin();
  const { error } = await admin
    .from('notification_deliveries')
    .update({ status: 'sent', sent_at: new Date().toISOString(), error: null })
    .eq('id', id);
  if (error) throw new Error(error.message);
}

async function markFailed(row: NotificationDeliveryRow, message: string): Promise<void> {
  const admin = createAdmin();
  const { count, error: countError } = await admin
    .from('notification_deliveries')
    .select('id', { count: 'exact', head: true })
    .eq('notification_id', row.notification_id);
  if (countError) throw new Error(countError.message);

  const { error } = await admin
    .from('notification_deliveries')
    .update({ status: 'failed', error: message.slice(0, 1000) })
    .eq('id', row.id);
  if (error) throw new Error(error.message);
  if ((count ?? 0) >= MAX_DELIVERIES) return;

  const delayMs = Math.min(300, 2 ** (count ?? 1)) * 1000;
  const { error: insertError } = await admin.from('notification_deliveries').insert({
    notification_id: row.notification_id,
    chat_id: row.chat_id,
    send_after: new Date(Date.now() + delayMs).toISOString(),
  });
  if (insertError) throw new Error(insertError.message);
}

let cachedBotUsername: string | undefined;

async function lookupBotUsername(token: string): Promise<string | undefined> {
  if (cachedBotUsername) return cachedBotUsername;
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/getMe`, { method: 'POST' });
    const body = (await response.json()) as { ok?: boolean; result?: { username?: string } };
    cachedBotUsername = body.ok ? body.result?.username : undefined;
  } catch {
    cachedBotUsername = undefined;
  }
  return cachedBotUsername;
}

async function tick(): Promise<void> {
  const admin = createAdmin();
  const { data, error } = await admin.rpc('claim_notification_deliveries', { p_limit: 20 });
  if (error) throw new Error(error.message);
  for (const row of data ?? []) {
    try {
      await deliver(row);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : 'Notification failed';
      console.error(message);
      await markFailed(row, message);
    }
  }
}

async function main(): Promise<void> {
  console.log('notification worker started');
  while (!stopping) {
    try {
      await tick();
    } catch (error) {
      console.error(error instanceof Error ? error.message : error);
    }
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
  console.log('notification worker stopped');
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
