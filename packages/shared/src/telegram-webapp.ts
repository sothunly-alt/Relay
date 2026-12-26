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

const GROUP_CODE_MS = 60 * 60_000;

function groupCodeMac(body: string, botToken: string): string {
  return createHmac('sha256', botToken).update(`relay-group:${body}`).digest().subarray(0, 16).toString('base64url');
}

// Signed start parameter that ties a Telegram group to a project. Works for one hour.
// "cg_" + project id (32 hex) + issue time (base36 seconds) + MAC: Telegram allows 64 characters.
export function createGroupCode(projectId: string, botToken: string, now = Date.now()): string {
  if (!botToken) throw new Error('TELEGRAM_BOT_TOKEN is missing');
  const body = projectId.replaceAll('-', '') + Math.floor(now / 1000).toString(36);
  return `cg_${body}${groupCodeMac(body, botToken)}`;
}

export function readGroupCode(text: string, botToken: string, now = Date.now()): { projectId: string; issuedAt: number } | null {
  const match = text.match(/cg_(([0-9a-f]{32})([0-9a-z]{6}))([\w-]{22})(?![\w-])/);
  if (!match || !botToken) return null;
  const [, body, hex, time, mac] = match as unknown as [string, string, string, string, string];
  if (!timingSafeEqual(Buffer.from(mac), Buffer.from(groupCodeMac(body, botToken)))) return null;
  const issuedAt = parseInt(time, 36) * 1000;
  if (now - issuedAt > GROUP_CODE_MS) return null;
  return { projectId: hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5'), issuedAt };
}

export function telegramMiniAppLink(botUsername: string, startParam?: string | null): string {
  const bot = botUsername.replace(/^@/, '');
  const base = `https://t.me/${bot}?startapp`;
  return startParam ? `${base}=${encodeURIComponent(startParam)}` : base;
}
