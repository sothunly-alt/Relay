import 'server-only';
import { readGroupCode } from '@relay/shared';
import { createAdminClient } from './supabase';
import { appBaseUrl, miniAppReady, telegramApi } from './telegram';

interface TelegramUser {
  id: number;
  username?: string;
}

interface TelegramMessage {
  chat: { id: number; type?: string; title?: string };
  text?: string;
  from?: TelegramUser;
}

interface TelegramCallback {
  id: string;
  data?: string;
  from?: TelegramUser;
  message?: { chat: { id: number } };
}

export interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
  callback_query?: TelegramCallback;
}

export async function handleTelegramUpdate(update: TelegramUpdate): Promise<void> {
  if (update.message) await handleMessage(update.message);
  if (update.callback_query) await handleCallback(update.callback_query);
}

async function handleMessage(message: TelegramMessage): Promise<void> {
  const text = String(message.text ?? '').trim();
  if (!text.startsWith('/start')) return;
  if (text.includes('cg_')) return connectGroup(message.chat, text);
  const codeMatch = text.match(/su_([0-9a-f]{16})/i);
  const code = codeMatch?.[1];
  const from = message.from ?? { id: 0 };
  if (!code) {
    await telegramApi('sendMessage', {
      chat_id: message.chat.id,
      text: miniAppReady()
        ? 'Open Relay from the menu button, or create an account with your Telegram username and press Start from the signup page.'
        : 'Open Relay, create an account with your Telegram username, then press the button there. I can only confirm a signup that you start yourself.',
      ...(miniAppReady()
        ? { reply_markup: { inline_keyboard: [[{ text: 'Open Relay', web_app: { url: appBaseUrl() } }]] } }
        : {}),
    });
    return;
  }

  const admin = createAdminClient();
  const { data: request } = await admin.from('signup_requests').select('*').eq('code', code).maybeSingle();
  if (!request || new Date(request.expires_at).getTime() < Date.now()) {
    await telegramApi('sendMessage', { chat_id: message.chat.id, text: 'This signup link expired. Create the account again.' });
    return;
  }
  const actual = String(from.username ?? '');
  if (!actual) {
    await telegramApi('sendMessage', {
      chat_id: message.chat.id,
      text: 'Set a Telegram username first (Settings → Username), then press Start again from the signup page.',
    });
    return;
  }
  if (actual.toLowerCase() !== request.telegram_username.toLowerCase()) {
    await telegramApi('sendMessage', {
      chat_id: message.chat.id,
      text: `This signup is for @${request.telegram_username}. You are @${actual}.`,
    });
    return;
  }
  await admin.from('signup_requests').update({ telegram_user_id: from.id }).eq('id', request.id);
  await telegramApi('sendMessage', {
    chat_id: message.chat.id,
    text: `Confirm ${request.email} for Relay? This locks the account to this Telegram user.`,
    reply_markup: { inline_keyboard: [[{ text: 'Confirm account', callback_data: `suok_${code}` }]] },
  });
}

// "/start cg_…" in a group: an admin pressed "Add bot to group" in Relay's Telegram settings.
// scripts/telegram-signup.mjs does the same for local polling.
async function connectGroup(chat: TelegramMessage['chat'], text: string): Promise<void> {
  const reply = (message: string) => telegramApi('sendMessage', { chat_id: chat.id, text: message });
  if (chat.type !== 'group' && chat.type !== 'supergroup') {
    await reply('Press "Add bot to group" in Relay and pick a group.');
    return;
  }
  const code = readGroupCode(text, process.env.TELEGRAM_BOT_TOKEN ?? '');
  const admin = createAdminClient();
  const { data: project } = code ? await admin.from('projects').select('id, name').eq('id', code.projectId).maybeSingle() : { data: null };
  if (!code || !project) {
    await reply('This link expired. Open Telegram settings in Relay and press "Add bot to group" again.');
    return;
  }
  const { data: current } = await admin.from('project_telegram_settings').select('chat_id, updated_at').eq('project_id', project.id).maybeSingle();
  // The link is visible in the group, so it must not work a second time somewhere else.
  if (current && current.chat_id !== String(chat.id) && Date.parse(current.updated_at) > code.issuedAt) {
    await reply('This link was already used. Press "Add bot to group" in Relay again.');
    return;
  }
  const { error } = await admin
    .from('project_telegram_settings')
    .upsert({ project_id: project.id, chat_id: String(chat.id) }, { onConflict: 'project_id' });
  await reply(error ? 'Could not connect this group. Try again.' : `Connected. Relay posts updates for ${project.name} here.`);
}

async function handleCallback(callback: TelegramCallback): Promise<void> {
  const data = String(callback.data ?? '');
  const code = data.startsWith('suok_') ? data.slice(5) : '';
  const from = callback.from ?? { id: 0 };
  const chatId = callback.message?.chat.id;
  if (!code || !chatId) return;

  const admin = createAdminClient();
  const { data: request } = await admin.from('signup_requests').select('*').eq('code', code).maybeSingle();
  if (!request || Number(request.telegram_user_id) !== Number(from.id)) {
    await telegramApi('answerCallbackQuery', {
      callback_query_id: callback.id,
      text: 'This confirmation is not for this Telegram account.',
    });
    return;
  }

  const failure = await confirmSignup(request, from.id);
  await telegramApi('answerCallbackQuery', {
    callback_query_id: callback.id,
    text: failure ? 'Could not confirm.' : 'Confirmed.',
  });
  await telegramApi('sendMessage', {
    chat_id: chatId,
    text: failure
      ? failure
      : miniAppReady()
        ? `Confirmed. This Telegram account is now locked to ${request.email}. Open Relay from the button below.`
        : `Confirmed. This Telegram account is now locked to ${request.email}.\nOpen Relay and log in:\n${appBaseUrl()}/login`,
    ...(!failure && miniAppReady()
      ? { reply_markup: { inline_keyboard: [[{ text: 'Open Relay', web_app: { url: appBaseUrl() } }]] } }
      : {}),
  });
}

async function confirmSignup(
  request: {
    id: string;
    email: string;
    password: string;
    full_name: string;
    telegram_username: string;
  },
  telegramUserId: number,
): Promise<string | null> {
  const admin = createAdminClient();
  const { data, error } = await admin.auth.admin.createUser({
    email: request.email,
    password: request.password,
    email_confirm: true,
    user_metadata: {
      full_name: request.full_name,
      telegram_username: request.telegram_username,
      telegram_user_id: String(telegramUserId),
    },
  });
  if (error) return error.message;
  await admin
    .from('users')
    .update({ telegram_user_id: telegramUserId, telegram_username: request.telegram_username })
    .eq('id', data.user.id);
  await admin.from('signup_requests').delete().eq('id', request.id);
  return null;
}
