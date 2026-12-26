import 'server-only';
import { createGroupCode } from '@relay/shared';
import { throwDbError } from './http';
import { createAdminClient } from './supabase';
import { telegramApi } from './telegram';

export interface TelegramStatus {
  state: 'off' | 'on' | 'error';
  title: string | null;
  error: string | null;
}

const CHECK_TIMEOUT_MS = 4000;
const CACHE_MS = 60_000;
const ERROR_CACHE_MS = 5_000; // someone may be fixing it right now
// A due message still unsent after this long means the notification worker isn't running.
const STUCK_MS = 10 * 60_000;

const checks = new Map<string, { at: number; result: Omit<TelegramStatus, 'state'> }>();
let botName: string | undefined;

/** Plain words for the errors Telegram returns. */
export function explainTelegramError(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  if (/upgraded to a supergroup/i.test(message)) return 'Telegram upgraded the group. Connect it again.';
  if (/kicked|not a member|chat not found|left the chat/i.test(message)) return 'The bot is no longer in the group. Add it again.';
  if (/not enough rights|have no rights|WRITE_FORBIDDEN|need administrator/i.test(message)) return 'The bot isn’t allowed to post in the group.';
  if (/TELEGRAM_BOT_TOKEN|unauthorized/i.test(message)) return 'The bot isn’t set up on the server.';
  return 'Couldn’t reach Telegram. Try again in a minute.';
}

// Asks Telegram whether the bot is still in the group and may post there.
async function checkGroup(chatId: string): Promise<Omit<TelegramStatus, 'state'>> {
  const known = checks.get(chatId);
  if (known && Date.now() - known.at < (known.result.error ? ERROR_CACHE_MS : CACHE_MS)) return known.result;
  let result: Omit<TelegramStatus, 'state'>;
  try {
    const botId = Number((process.env.TELEGRAM_BOT_TOKEN ?? '').split(':')[0]);
    const [chat, member] = await Promise.all([
      telegramApi<{ title?: string; permissions?: { can_send_messages?: boolean } }>('getChat', { chat_id: chatId }, CHECK_TIMEOUT_MS),
      telegramApi<{ status: string; can_send_messages?: boolean }>('getChatMember', { chat_id: chatId, user_id: botId }, CHECK_TIMEOUT_MS),
    ]);
    const muted =
      (member.status === 'restricted' && member.can_send_messages === false) ||
      (member.status === 'member' && chat.permissions?.can_send_messages === false);
    const error =
      member.status === 'left' || member.status === 'kicked'
        ? 'The bot is no longer in the group. Add it again.'
        : muted
          ? 'The bot isn’t allowed to post in the group.'
          : null;
    result = { title: chat.title ?? null, error };
  } catch (error) {
    result = { title: null, error: explainTelegramError(error) };
  }
  checks.set(chatId, { at: Date.now(), result });
  return result;
}

export async function telegramStatus(projectIds: string[]): Promise<Record<string, TelegramStatus>> {
  if (projectIds.length === 0) return {};
  const admin = createAdminClient();
  const [groups, stuck] = await Promise.all([
    admin.from('project_telegram_settings').select('project_id, chat_id').in('project_id', projectIds),
    admin
      .from('notification_deliveries')
      .select('id, notifications!inner(project_id)')
      .eq('status', 'pending')
      .lt('send_after', new Date(Date.now() - STUCK_MS).toISOString())
      .in('notifications.project_id', projectIds),
  ]);
  if (groups.error) throwDbError(groups.error);
  if (stuck.error) throwDbError(stuck.error);
  const waiting = new Set((stuck.data as unknown as { notifications: { project_id: string } }[]).map((d) => d.notifications.project_id));

  const entries = await Promise.all(
    projectIds.map(async (id): Promise<[string, TelegramStatus]> => {
      const group = groups.data.find((g) => g.project_id === id);
      if (!group) return [id, { state: 'off', title: null, error: null }];
      const { title, error } = await checkGroup(group.chat_id);
      const problem = error ?? (waiting.has(id) ? 'Messages are waiting: the notification worker is offline.' : null);
      return [id, { state: problem ? 'error' : 'on', title, error: problem }];
    }),
  );
  return Object.fromEntries(entries);
}

// Opens Telegram's group picker; the bot then receives "/start cg_…" in the chosen group.
export async function addToGroupUrl(projectId: string): Promise<string> {
  botName ??= process.env.TELEGRAM_BOT_USERNAME?.replace(/^@/, '') || (await telegramApi<{ username: string }>('getMe', {}, CHECK_TIMEOUT_MS)).username;
  return `https://t.me/${botName}?startgroup=${createGroupCode(projectId, process.env.TELEGRAM_BOT_TOKEN ?? '')}`;
}

export async function sendTestMessage(chatId: string, projectName: string): Promise<void> {
  // Same topic rule as the notification worker.
  const thread = chatId === process.env.TELEGRAM_DEFAULT_CHAT_ID ? (process.env.TELEGRAM_DEFAULT_THREAD_ID ?? '') : '';
  checks.delete(chatId); // show the fresh result on the next status check
  await telegramApi('sendMessage', {
    chat_id: chatId,
    ...(/^\d+$/.test(thread) ? { message_thread_id: Number(thread) } : {}),
    text: `Relay test message: ${projectName} is connected to this group.`,
  });
}
