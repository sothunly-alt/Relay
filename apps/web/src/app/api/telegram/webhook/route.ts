import { ApiError, json, withApi } from '../../../../lib/server/http';
import { handleTelegramUpdate, type TelegramUpdate } from '../../../../lib/server/telegram-bot';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = withApi(async (request) => {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret) throw new ApiError(500, 'INTERNAL_ERROR', 'The Telegram webhook is not configured.');
  if (request.headers.get('x-telegram-bot-api-secret-token') !== secret) {
    throw new ApiError(401, 'UNAUTHORIZED', 'Invalid Telegram webhook secret');
  }
  const update = (await request.json()) as TelegramUpdate;
  await handleTelegramUpdate(update);
  return json({ ok: true });
});
