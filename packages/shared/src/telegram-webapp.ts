import { createHmac, timingSafeEqual } from 'node:crypto';

const MAX_AGE_SECONDS = 60 * 60 * 24;

export interface TelegramMiniAppUser {
  id: number;
  username?: string;
  firstName?: string;
  lastName?: string;
}

export interface TelegramMiniAppSession {
  user: TelegramMiniAppUser;
  authDate: number;
  startParam: string | null;
}

export function validateTelegramInitData(
  initData: string,
  botToken: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): TelegramMiniAppSession {
  if (!initData.trim()) throw new Error('Telegram Mini App data is missing');
  if (!botToken) throw new Error('Telegram bot token is missing');

  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) throw new Error('Telegram Mini App hash is missing');

  const pairs: string[] = [];
  for (const [key, value] of params.entries()) {
    if (key === 'hash' || key === 'signature') continue;
    pairs.push(`${key}=${value}`);
  }
  pairs.sort();

  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const expected = createHmac('sha256', secret).update(pairs.join('\n')).digest('hex');
  const actual = Buffer.from(hash, 'hex');
  const wanted = Buffer.from(expected, 'hex');
  if (actual.length !== wanted.length || !timingSafeEqual(actual, wanted)) {
    throw new Error('Telegram Mini App data is invalid');
  }

  const authDate = Number(params.get('auth_date'));
  if (!Number.isInteger(authDate) || authDate <= 0) throw new Error('Telegram Mini App auth date is missing');
  if (nowSeconds - authDate > MAX_AGE_SECONDS) throw new Error('Telegram Mini App data expired');

  const rawUser = params.get('user');
  if (!rawUser) throw new Error('Telegram Mini App user is missing');
  const parsed = JSON.parse(rawUser) as {
    id?: unknown;
    username?: unknown;
    first_name?: unknown;
    last_name?: unknown;
  };
  const id = Number(parsed.id);
  if (!Number.isInteger(id) || id <= 0) throw new Error('Telegram Mini App user is invalid');

  return {
    user: {
      id,
      ...(typeof parsed.username === 'string' && parsed.username ? { username: parsed.username } : {}),
      ...(typeof parsed.first_name === 'string' && parsed.first_name ? { firstName: parsed.first_name } : {}),
      ...(typeof parsed.last_name === 'string' && parsed.last_name ? { lastName: parsed.last_name } : {}),
    },
    authDate,
    startParam: params.get('start_param'),
  };
}

export function telegramMiniAppLink(botUsername: string, startParam?: string | null): string {
  const bot = botUsername.replace(/^@/, '');
  const base = `https://t.me/${bot}?startapp`;
  return startParam ? `${base}=${encodeURIComponent(startParam)}` : base;
}
