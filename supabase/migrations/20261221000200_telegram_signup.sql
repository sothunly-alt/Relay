-- Telegram signup confirmation. The password lives here only until the bot confirms
-- the account, then the row is deleted. Clients cannot read this table.

ALTER TABLE public.users
  ADD COLUMN telegram_user_id bigint;

CREATE UNIQUE INDEX users_telegram_user_id_unique
  ON public.users (telegram_user_id)
  WHERE telegram_user_id IS NOT NULL;

CREATE TABLE public.signup_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  email text NOT NULL,
  full_name text NOT NULL,
  password text NOT NULL,
  telegram_username text NOT NULL,
  telegram_user_id bigint,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '15 minutes',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT signup_requests_email_normalized CHECK (email = lower(trim(email))),
  CONSTRAINT signup_requests_username_shape CHECK (telegram_username ~ '^[A-Za-z0-9_]{5,32}$')
);

ALTER TABLE public.signup_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.signup_requests FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.signup_requests TO service_role;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_telegram_id text := NULLIF(trim(COALESCE(NEW.raw_user_meta_data ->> 'telegram_user_id', '')), '');
BEGIN
  INSERT INTO public.users (id, full_name, email, telegram_username, telegram_user_id)
  VALUES (
    NEW.id,
    NULLIF(trim(COALESCE(NEW.raw_user_meta_data ->> 'full_name', '')), ''),
    NULLIF(trim(COALESCE(NEW.email, '')), ''),
    NULLIF(trim(regexp_replace(trim(COALESCE(NEW.raw_user_meta_data ->> 'telegram_username', '')), '^@', '')), ''),
    CASE WHEN v_telegram_id ~ '^[0-9]+$' THEN v_telegram_id::bigint ELSE NULL END
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;
