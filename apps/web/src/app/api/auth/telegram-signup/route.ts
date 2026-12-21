import { randomBytes } from 'node:crypto';
import { ApiError, json, throwDbError, withApi } from '../../../../lib/server/http';
import { createAdminClient } from '../../../../lib/server/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const USERNAME = /^[A-Za-z0-9_]{5,32}$/;
const PASSWORD = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9\s])\S{8,}$/;

export const POST = withApi(async (request) => {
  const body = (await request.json()) as {
    name?: string;
    email?: string;
    password?: string;
    telegram?: string;
  };
  const name = String(body.name ?? '').trim();
  const email = String(body.email ?? '').trim().toLowerCase();
  const password = String(body.password ?? '');
  const telegram = String(body.telegram ?? '').trim().replace(/^@/, '');

  if (!name) throw new ApiError(400, 'BAD_REQUEST', 'Add your name.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError(400, 'BAD_REQUEST', 'Enter a valid email.');
  if (!PASSWORD.test(password)) throw new ApiError(400, 'BAD_REQUEST', 'The password does not meet the rules.');
  if (!USERNAME.test(telegram)) throw new ApiError(400, 'BAD_REQUEST', 'Add the Telegram username for this account.');

  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new ApiError(500, 'INTERNAL_ERROR', 'The Telegram bot is not configured.');
  const me = await fetch(`https://api.telegram.org/bot${token}/getMe`);
  const meBody = (await me.json()) as { ok?: boolean; result?: { username?: string } };
  const botUsername = meBody.result?.username;
  if (!me.ok || !botUsername) throw new ApiError(502, 'INTERNAL_ERROR', 'The Telegram bot did not answer.');

  const admin = createAdminClient();
  const { data: existingUsers, error: listError } = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
  if (listError) throw new ApiError(502, 'INTERNAL_ERROR', 'Could not check existing accounts.');
  if (existingUsers.users.some((user) => user.email?.toLowerCase() === email)) {
    throw new ApiError(409, 'CONFLICT', 'An account with that email already exists. Log in instead.');
  }
  const { data: linked, error: linkedError } = await admin
    .from('users')
    .select('id')
    .ilike('telegram_username', telegram)
    .limit(1);
  if (linkedError) throwDbError(linkedError);
  if (linked && linked.length > 0) {
    throw new ApiError(409, 'CONFLICT', 'That Telegram username is already linked to an account.');
  }

  const code = randomBytes(8).toString('hex');
  const { error: deleteError } = await admin.from('signup_requests').delete().eq('email', email);
  if (deleteError) throwDbError(deleteError);
  const { error } = await admin.from('signup_requests').insert({
    code,
    email,
    full_name: name,
    password,
    telegram_username: telegram,
  });
  if (error) throwDbError(error);

  return json({
    botUrl: `https://t.me/${botUsername}?start=su_${code}`,
    botUsername,
  });
});
