-- Project creation and invites. Only service_role touches invites; the API checks the caller.

ALTER TABLE public.projects
  ADD COLUMN color text NOT NULL DEFAULT '#2F6FEB'
  CONSTRAINT projects_color_hex CHECK (color ~ '^#[0-9A-Fa-f]{6}$');

CREATE TABLE public.project_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects (id) ON DELETE CASCADE,
  role_id uuid NOT NULL REFERENCES public.roles (id) ON DELETE RESTRICT,
  token text UNIQUE,
  email text,
  created_by uuid REFERENCES public.users (id) ON DELETE SET NULL,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '7 days',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT project_invites_token_or_email CHECK ((token IS NULL) <> (email IS NULL)),
  CONSTRAINT project_invites_email_normalized CHECK (email IS NULL OR email = lower(trim(email)))
);

CREATE UNIQUE INDEX project_invites_project_email_unique
  ON public.project_invites (project_id, email)
  WHERE email IS NOT NULL;
CREATE INDEX idx_project_invites_email ON public.project_invites (email) WHERE email IS NOT NULL;

ALTER TABLE public.project_invites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.project_invites FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.project_invites TO service_role;

-- ============================================================================
-- Sign-up also saves the Telegram username, without a leading @.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.users (id, full_name, email, telegram_username)
  VALUES (
    NEW.id,
    NULLIF(trim(COALESCE(NEW.raw_user_meta_data ->> 'full_name', '')), ''),
    NULLIF(trim(COALESCE(NEW.email, '')), ''),
    NULLIF(trim(regexp_replace(trim(COALESCE(NEW.raw_user_meta_data ->> 'telegram_username', '')), '^@', '')), '')
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

-- ============================================================================
-- create_project: project, admin membership, link invite, email invites.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.create_project(
  p_user_id uuid,
  p_name text,
  p_color text,
  p_invite_role text,
  p_emails text[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_project_id uuid;
  v_role_id uuid;
  v_token text;
BEGIN
  IF p_invite_role IS NULL OR p_invite_role NOT IN ('editor', 'reviewer') THEN
    RAISE EXCEPTION 'Invite role must be editor or reviewer';
  END IF;
  SELECT id INTO v_role_id FROM public.roles WHERE name = p_invite_role;

  INSERT INTO public.projects (name, color, created_by)
  VALUES (trim(p_name), p_color, p_user_id)
  RETURNING id INTO v_project_id;

  INSERT INTO public.user_roles (user_id, project_id, role_id)
  SELECT p_user_id, v_project_id, id FROM public.roles WHERE name = 'admin';

  v_token := encode(extensions.gen_random_bytes(12), 'hex');
  INSERT INTO public.project_invites (project_id, role_id, token, created_by)
  VALUES (v_project_id, v_role_id, v_token, p_user_id);

  -- Only a confirmed account joins right away; anyone else waits for confirmation.
  WITH emails AS (
    SELECT DISTINCT lower(trim(e)) AS email
    FROM unnest(COALESCE(p_emails, ARRAY[]::text[])) AS e
    WHERE char_length(trim(COALESCE(e, ''))) > 0
  ),
  known AS (
    SELECT e.email, u.id AS user_id
    FROM emails e
    JOIN public.users u ON lower(u.email) = e.email
    JOIN auth.users au ON au.id = u.id AND au.email_confirmed_at IS NOT NULL
  ),
  added AS (
    INSERT INTO public.user_roles (user_id, project_id, role_id)
    SELECT user_id, v_project_id, v_role_id FROM known
    ON CONFLICT (user_id, project_id) DO NOTHING
  )
  INSERT INTO public.project_invites (project_id, role_id, email, created_by)
  SELECT v_project_id, v_role_id, e.email, p_user_id
  FROM emails e
  WHERE NOT EXISTS (SELECT 1 FROM known k WHERE k.email = e.email)
  ON CONFLICT (project_id, email) WHERE email IS NOT NULL DO NOTHING;

  RETURN jsonb_build_object('projectId', v_project_id, 'inviteToken', v_token);
END;
$$;

-- Link invites work many times until they expire.
CREATE OR REPLACE FUNCTION public.accept_invite(p_token text, p_user_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_invite public.project_invites;
BEGIN
  SELECT * INTO v_invite
  FROM public.project_invites
  WHERE token = p_token
    AND expires_at > now();

  IF v_invite.id IS NULL THEN
    RAISE EXCEPTION 'This invite link expired or does not exist';
  END IF;

  INSERT INTO public.user_roles (user_id, project_id, role_id)
  VALUES (p_user_id, v_invite.project_id, v_invite.role_id)
  ON CONFLICT (user_id, project_id) DO NOTHING;

  RETURN v_invite.project_id;
END;
$$;

-- ============================================================================
-- Pending email invites are used once the email is confirmed.
-- Named to fire after on_auth_user_created, which creates public.users.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.handle_email_confirmed()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.email_confirmed_at IS NULL OR NEW.email IS NULL THEN
    RETURN NEW;
  END IF;

  WITH used AS (
    DELETE FROM public.project_invites
    WHERE email = lower(trim(NEW.email))
      AND expires_at > now()
    RETURNING project_id, role_id
  )
  INSERT INTO public.user_roles (user_id, project_id, role_id)
  SELECT NEW.id, project_id, role_id FROM used
  ON CONFLICT (user_id, project_id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_email_confirmed ON auth.users;
CREATE TRIGGER on_auth_user_email_confirmed
  AFTER INSERT OR UPDATE OF email_confirmed_at ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_email_confirmed();

REVOKE ALL ON FUNCTION public.create_project(uuid, text, text, text, text[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.accept_invite(text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.handle_email_confirmed() FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.create_project(uuid, text, text, text, text[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.accept_invite(text, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.handle_email_confirmed() TO service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'supabase_auth_admin') THEN
    GRANT EXECUTE ON FUNCTION public.handle_email_confirmed() TO supabase_auth_admin;
  END IF;
END $$;
