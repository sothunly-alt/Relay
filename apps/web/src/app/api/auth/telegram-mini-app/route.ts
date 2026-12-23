import { createClient } from '@supabase/supabase-js';
import { telegramMiniAppSchema, validateTelegramInitData, type Database } from '@relay/shared';
import { ApiError, json, throwDbError, withApi } from '../../../../lib/server/http';
import { getServerEnv } from '../../../../lib/server/env';
import { createAdminClient } from '../../../../lib/server/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = withApi(async (request) => {
  const body = telegramMiniAppSchema.parse(await request.json());
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new ApiError(500, 'INTERNAL_ERROR', 'The Telegram bot is not configured.');

  let session;
  try {
    session = validateTelegramInitData(body.initData, token);
  } catch (error) {
    throw new ApiError(401, 'UNAUTHORIZED', error instanceof Error ? error.message : 'Telegram Mini App data is invalid');
  }

  const admin = createAdminClient();
  const { data: byId, error: byIdError } = await admin
    .from('users')
    .select('id, email, telegram_username, telegram_user_id')
    .eq('telegram_user_id', session.user.id)
    .maybeSingle();
  if (byIdError) throwDbError(byIdError);

  let user = byId;
  if (!user && session.user.username) {
    const { data: byName, error: byNameError } = await admin
      .from('users')
      .select('id, email, telegram_username, telegram_user_id')
      .ilike('telegram_username', session.user.username)
      .maybeSingle();
    if (byNameError) throwDbError(byNameError);
    if (byName?.telegram_user_id && Number(byName.telegram_user_id) !== session.user.id) {
      throw new ApiError(403, 'FORBIDDEN', 'This Telegram account is not linked to that Relay user.');
    }
    if (byName) {
      const { error: bindError } = await admin
        .from('users')
        .update({ telegram_user_id: session.user.id, telegram_username: session.user.username })
        .eq('id', byName.id);
      if (bindError) throwDbError(bindError);
      user = { ...byName, telegram_user_id: session.user.id };
    }
  }

  if (!user?.email) {
    throw new ApiError(404, 'NOT_FOUND', 'No Relay account is linked to this Telegram user. Sign up first.');
  }

  const { data: link, error: linkError } = await admin.auth.admin.generateLink({
    type: 'magiclink',
    email: user.email,
  });
  if (linkError || !link.properties?.hashed_token) {
    throw new ApiError(500, 'INTERNAL_ERROR', 'Could not start a Telegram session.');
  }

  const env = getServerEnv();
  const anon = createClient<Database>(env.supabaseUrl, env.supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const verified = await anon.auth.verifyOtp({
    token_hash: link.properties.hashed_token,
    type: 'email',
  });
  if (verified.error || !verified.data.session) {
    throw new ApiError(500, 'INTERNAL_ERROR', 'Could not start a Telegram session.');
  }

  return json({
    accessToken: verified.data.session.access_token,
    refreshToken: verified.data.session.refresh_token,
    startParam: session.startParam,
  });
});
