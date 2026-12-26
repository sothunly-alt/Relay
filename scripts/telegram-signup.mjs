import { createClient } from '@supabase/supabase-js';
import { readGroupCode } from '@relay/shared';

process.loadEnvFile(new URL('../.env.local', import.meta.url));

const token = process.env.TELEGRAM_BOT_TOKEN ?? '';
const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? '', process.env.SUPABASE_SERVICE_ROLE_KEY ?? '', {
  auth: { persistSession: false, autoRefreshToken: false },
});
const appUrl = (process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3001').replace(/\/$/, '');

if (!token) {
  console.error('TELEGRAM_BOT_TOKEN is missing');
  process.exit(1);
}

async function telegram(method, body) {
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const payload = await response.json();
  if (!payload.ok) throw new Error(String(payload.description ?? 'Telegram request failed').replaceAll(token, '[redacted]'));
  return payload.result;
}

async function confirm(request, telegramUserId) {
  const { data, error } = await supabase.auth.admin.createUser({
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
  await supabase.from('users').update({ telegram_user_id: telegramUserId, telegram_username: request.telegram_username }).eq('id', data.user.id);
  await supabase.from('signup_requests').delete().eq('id', request.id);
  return null;
}

// Same as connectGroup in apps/web/src/lib/server/telegram-bot.ts.
async function connectGroup(chat, text) {
  const reply = (message) => telegram('sendMessage', { chat_id: chat.id, text: message });
  if (chat.type !== 'group' && chat.type !== 'supergroup') return reply('Press "Add bot to group" in Relay and pick a group.');
  const code = readGroupCode(text, token);
  const { data: project } = code
    ? await supabase.from('projects').select('id, name').eq('id', code.projectId).maybeSingle()
    : { data: null };
  if (!project) return reply('This link expired. Open Telegram settings in Relay and press "Add bot to group" again.');
  const { data: current } = await supabase.from('project_telegram_settings').select('chat_id, updated_at').eq('project_id', project.id).maybeSingle();
  // The link is visible in the group, so it must not work a second time somewhere else.
  if (current && current.chat_id !== String(chat.id) && Date.parse(current.updated_at) > code.issuedAt) {
    return reply('This link was already used. Press "Add bot to group" in Relay again.');
  }
  const { error } = await supabase
    .from('project_telegram_settings')
    .upsert({ project_id: project.id, chat_id: String(chat.id) }, { onConflict: 'project_id' });
  console.log(`connect_group ok=${!error}`);
  return reply(error ? 'Could not connect this group. Try again.' : `Connected. Relay posts updates for ${project.name} here.`);
}

async function handleMessage(message) {
  const text = String(message.text ?? '').trim();
  if (!text.startsWith('/start')) return;
  if (text.includes('cg_')) return connectGroup(message.chat, text);
  const codeMatch = text.match(/su_([0-9a-f]{16})/i);
  const code = codeMatch?.[1];
  const from = message.from ?? {};
  console.log(`start from=@${from.username ?? 'none'} has_code=${Boolean(code)}`);
  if (!code) {
    await telegram('sendMessage', {
      chat_id: message.chat.id,
      text: 'Open Relay, create an account with your Telegram username, then press the button there. I can only confirm a signup that you start yourself.',
    });
    return;
  }
  const { data: request } = await supabase.from('signup_requests').select('*').eq('code', code).maybeSingle();
  if (!request || new Date(request.expires_at).getTime() < Date.now()) {
    await telegram('sendMessage', { chat_id: message.chat.id, text: 'This signup link expired. Create the account again.' });
    return;
  }
  const actual = String(from.username ?? '');
  if (!actual) {
    await telegram('sendMessage', {
      chat_id: message.chat.id,
      text: 'Set a Telegram username first (Settings → Username), then press Start again from the signup page.',
    });
    return;
  }
  if (actual.toLowerCase() !== request.telegram_username.toLowerCase()) {
    await telegram('sendMessage', {
      chat_id: message.chat.id,
      text: `This signup is for @${request.telegram_username}. You are @${actual}.`,
    });
    return;
  }
  await supabase.from('signup_requests').update({ telegram_user_id: from.id }).eq('id', request.id);
  await telegram('sendMessage', {
    chat_id: message.chat.id,
    text: `Confirm ${request.email} for Relay? This locks the account to this Telegram user.`,
    reply_markup: { inline_keyboard: [[{ text: 'Confirm account', callback_data: `suok_${code}` }]] },
  });
}

async function handleCallback(callback) {
  const data = String(callback.data ?? '');
  const code = data.startsWith('suok_') ? data.slice(5) : '';
  const from = callback.from ?? {};
  if (!code) return;
  const { data: request } = await supabase.from('signup_requests').select('*').eq('code', code).maybeSingle();
  if (!request || Number(request.telegram_user_id) !== Number(from.id)) {
    await telegram('answerCallbackQuery', { callback_query_id: callback.id, text: 'This confirmation is not for this Telegram account.' });
    return;
  }
  console.log(`confirm from=@${from.username ?? 'none'} email=${request.email}`);
  const failure = await confirm(request, from.id);
  if (failure) console.log(`confirm_failed=${failure}`);
  await telegram('answerCallbackQuery', { callback_query_id: callback.id, text: failure ? 'Could not confirm.' : 'Confirmed.' });
  await telegram('sendMessage', {
    chat_id: callback.message.chat.id,
    text: failure
      ? failure
      : appUrl.startsWith('https://')
        ? `Confirmed. This Telegram account is now locked to ${request.email}. Open Relay from the button below.`
        : `Confirmed. This Telegram account is now locked to ${request.email}.\nOpen Relay and log in:\n${appUrl}/login`,
    ...(!failure && appUrl.startsWith('https://')
      ? { reply_markup: { inline_keyboard: [[{ text: 'Open Relay', web_app: { url: appUrl } }]] } }
      : {}),
  });
}

let offset = 0;
console.log('Telegram signup bot listening');
while (true) {
  try {
    const updates = await telegram('getUpdates', { offset, timeout: 20, allowed_updates: ['message', 'callback_query'] });
    for (const update of updates) {
      offset = update.update_id + 1;
      if (update.message) await handleMessage(update.message);
      if (update.callback_query) await handleCallback(update.callback_query);
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
}
