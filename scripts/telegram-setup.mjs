const token = process.env.TELEGRAM_BOT_TOKEN ?? '';
const appUrl = (process.env.NEXT_PUBLIC_APP_URL || process.env.APP_BASE_URL || '').replace(/\/$/, '');
const apiUrl = (process.env.RELAY_API_PUBLIC_URL || process.env.APP_BASE_URL || '').replace(/\/$/, '');
const secret = process.env.TELEGRAM_WEBHOOK_SECRET ?? '';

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

const me = await telegram('getMe', {});
console.log(`bot=@${me.username}`);

if (appUrl.startsWith('https://')) {
  await telegram('setChatMenuButton', {
    menu_button: { type: 'web_app', text: 'Open Relay', web_app: { url: appUrl } },
  });
  console.log(`menu_button=${appUrl}`);
} else {
  console.log('skip menu button: NEXT_PUBLIC_APP_URL must be a public https URL');
}

if (apiUrl.startsWith('https://') && secret) {
  await telegram('setWebhook', {
    url: `${apiUrl}/api/telegram/webhook`,
    secret_token: secret,
    allowed_updates: ['message', 'callback_query'],
    drop_pending_updates: false,
  });
  console.log(`webhook=${apiUrl}/api/telegram/webhook`);
} else {
  console.log('skip webhook: need https RELAY_API_PUBLIC_URL and TELEGRAM_WEBHOOK_SECRET');
}
