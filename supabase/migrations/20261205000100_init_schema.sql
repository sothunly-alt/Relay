-- Relay schema, rebuilt 15 Dec 2026 from the Cutroom level-2 diagram.
-- 21 tables. A video reaches its project through its batch. Upload progress lives in
-- video_uploads, stored files live in video_files, and a comment's status is the
-- latest comment_status_changes row. carried_from_id is stored for later; copying
-- comments onto a new version is not part of this schema.

CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- ============================================================================
-- Enums
-- ============================================================================

CREATE TYPE public.video_status AS ENUM ('pending', 'revisions', 'approved');

CREATE TYPE public.upload_state AS ENUM ('uploading', 'processing', 'ready', 'failed');

CREATE TYPE public.file_kind AS ENUM ('original', 'review_copy', 'thumbnail');

CREATE TYPE public.review_decision AS ENUM ('approved', 'revisions');

CREATE TYPE public.job_state AS ENUM ('queued', 'running', 'done', 'failed');

CREATE TYPE public.comment_status AS ENUM ('open', 'fixed', 'resolved');

CREATE TYPE public.delivery_status AS ENUM ('pending', 'sent', 'failed');

-- ============================================================================
-- Shared trigger
-- ============================================================================

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- ============================================================================
-- users (id = auth.users.id)
-- ============================================================================

CREATE TABLE public.users (
  id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  full_name text,
  email text,
  telegram_username text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_email_unique UNIQUE (email),
  CONSTRAINT users_full_name_not_blank CHECK (full_name IS NULL OR char_length(trim(full_name)) > 0),
  CONSTRAINT users_email_not_blank CHECK (email IS NULL OR char_length(trim(email)) > 0),
  CONSTRAINT users_telegram_not_blank CHECK (
    telegram_username IS NULL OR char_length(trim(telegram_username)) > 0
  )
);

-- ============================================================================
-- roles
-- ============================================================================

CREATE TABLE public.roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT roles_name_unique UNIQUE (name),
  CONSTRAINT roles_name_known CHECK (name IN ('editor', 'reviewer', 'admin')),
  CONSTRAINT roles_description_not_blank CHECK (description IS NULL OR char_length(trim(description)) > 0)
);

INSERT INTO public.roles (id, name, description)
VALUES
  (
    '12121212-1212-4121-8121-121212121201',
    'editor',
    'Uploads videos, replies to comments, and marks comments fixed'
  ),
  (
    '12121212-1212-4121-8121-121212121202',
    'reviewer',
    'Watches ready videos, comments, and approves or requests revisions'
  ),
  (
    '12121212-1212-4121-8121-121212121203',
    'admin',
    'Everything an editor or reviewer can do, plus people and projects'
  )
ON CONFLICT (id) DO NOTHING;

-- ============================================================================
-- projects
-- ============================================================================

CREATE TABLE public.projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(trim(name)) > 0),
  created_by uuid REFERENCES public.users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- user_roles: one role per person per project
-- ============================================================================

CREATE TABLE public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES public.projects (id) ON DELETE CASCADE,
  role_id uuid NOT NULL REFERENCES public.roles (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_roles_one_role_per_project UNIQUE (user_id, project_id)
);

CREATE INDEX idx_user_roles_project ON public.user_roles (project_id);
CREATE INDEX idx_user_roles_user ON public.user_roles (user_id);

-- ============================================================================
-- project_telegram_settings: one group per project
-- ============================================================================

CREATE TABLE public.project_telegram_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL UNIQUE REFERENCES public.projects (id) ON DELETE CASCADE,
  chat_id text NOT NULL CHECK (char_length(trim(chat_id)) > 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_project_telegram_settings_set_updated_at
  BEFORE UPDATE ON public.project_telegram_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- review_batches
-- ============================================================================

CREATE TABLE public.review_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects (id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(trim(title)) > 0),
  created_by uuid NOT NULL REFERENCES public.users (id) ON DELETE RESTRICT,
  sent_for_review_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_review_batches_project_created
  ON public.review_batches (project_id, created_at DESC)
  WHERE deleted_at IS NULL;

-- ============================================================================
-- videos
-- ============================================================================

CREATE TABLE public.videos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id uuid NOT NULL REFERENCES public.review_batches (id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(trim(title)) > 0),
  position integer NOT NULL CHECK (position >= 0),
  status public.video_status NOT NULL DEFAULT 'pending',
  created_by uuid NOT NULL REFERENCES public.users (id) ON DELETE RESTRICT,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT videos_position_unique UNIQUE (batch_id, position)
);

CREATE INDEX idx_videos_batch_position ON public.videos (batch_id, position) WHERE deleted_at IS NULL;

-- ============================================================================
-- video_versions
-- ============================================================================

CREATE TABLE public.video_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  video_id uuid NOT NULL REFERENCES public.videos (id) ON DELETE CASCADE,
  version_num integer NOT NULL CHECK (version_num >= 1),
  uploaded_by uuid NOT NULL REFERENCES public.users (id) ON DELETE RESTRICT,
  note_to_reviewer text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT video_versions_num_unique UNIQUE (video_id, version_num),
  CONSTRAINT video_versions_note_not_blank CHECK (
    note_to_reviewer IS NULL OR char_length(trim(note_to_reviewer)) > 0
  )
);

CREATE INDEX idx_video_versions_video_num
  ON public.video_versions (video_id, version_num DESC);

-- ============================================================================
-- video_uploads: one progress row per version
-- ============================================================================

CREATE TABLE public.video_uploads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version_id uuid NOT NULL UNIQUE REFERENCES public.video_versions (id) ON DELETE CASCADE,
  upload_id text,
  state public.upload_state NOT NULL DEFAULT 'uploading',
  progress_pct smallint NOT NULL DEFAULT 0 CHECK (progress_pct BETWEEN 0 AND 100),
  error text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT video_uploads_upload_id_not_blank CHECK (upload_id IS NULL OR char_length(trim(upload_id)) > 0)
);

CREATE TRIGGER trg_video_uploads_set_updated_at
  BEFORE UPDATE ON public.video_uploads
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- video_files: original, review copy, and thumbnail
-- ============================================================================

CREATE TABLE public.video_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version_id uuid NOT NULL REFERENCES public.video_versions (id) ON DELETE CASCADE,
  kind public.file_kind NOT NULL,
  storage_key text NOT NULL CHECK (char_length(trim(storage_key)) > 0),
  size_bytes bigint CHECK (size_bytes IS NULL OR size_bytes > 0),
  mime_type text,
  duration_ms integer CHECK (duration_ms IS NULL OR duration_ms >= 0),
  width integer CHECK (width IS NULL OR width > 0),
  height integer CHECK (height IS NULL OR height > 0),
  fps numeric CHECK (fps IS NULL OR (fps > 0 AND fps < 1000)),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT video_files_one_kind_per_version UNIQUE (version_id, kind),
  CONSTRAINT video_files_original_has_size CHECK (
    kind <> 'original' OR (size_bytes IS NOT NULL AND mime_type IS NOT NULL)
  ),
  CONSTRAINT video_files_mime_not_blank CHECK (mime_type IS NULL OR char_length(trim(mime_type)) > 0)
);

CREATE INDEX idx_video_files_version ON public.video_files (version_id);

-- A version cannot be marked ready until its review copy exists.
CREATE OR REPLACE FUNCTION public.video_upload_ready_requires_copy()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.state = 'ready' AND NOT EXISTS (
    SELECT 1
    FROM public.video_files
    WHERE version_id = NEW.version_id
      AND kind = 'review_copy'
  ) THEN
    RAISE EXCEPTION 'A ready upload needs a review copy';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_video_uploads_ready_requires_copy
  BEFORE INSERT OR UPDATE OF state ON public.video_uploads
  FOR EACH ROW
  EXECUTE FUNCTION public.video_upload_ready_requires_copy();

-- ============================================================================
-- subtitles
-- ============================================================================

CREATE TABLE public.subtitles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version_id uuid NOT NULL REFERENCES public.video_versions (id) ON DELETE CASCADE,
  lang text NOT NULL CHECK (lang ~ '^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$'),
  storage_key text NOT NULL CHECK (char_length(trim(storage_key)) > 0),
  original_format text NOT NULL CHECK (original_format IN ('vtt', 'srt')),
  uploaded_by uuid NOT NULL REFERENCES public.users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT subtitles_one_lang_per_version UNIQUE (version_id, lang)
);

CREATE INDEX idx_subtitles_version ON public.subtitles (version_id);

-- ============================================================================
-- comments, replies, and status history
-- ============================================================================

CREATE TABLE public.comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version_id uuid NOT NULL REFERENCES public.video_versions (id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES public.users (id) ON DELETE RESTRICT,
  body text NOT NULL CHECK (char_length(trim(body)) > 0),
  timestamp_ms integer CHECK (timestamp_ms IS NULL OR timestamp_ms >= 0),
  carried_from_id uuid REFERENCES public.comments (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT comments_not_carried_from_self CHECK (carried_from_id IS DISTINCT FROM id)
);

CREATE INDEX idx_comments_version_created ON public.comments (version_id, created_at);

CREATE TRIGGER trg_comments_set_updated_at
  BEFORE UPDATE ON public.comments
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.comment_replies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  comment_id uuid NOT NULL REFERENCES public.comments (id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES public.users (id) ON DELETE RESTRICT,
  body text NOT NULL CHECK (char_length(trim(body)) > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_comment_replies_comment ON public.comment_replies (comment_id, created_at);

CREATE TABLE public.comment_status_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  comment_id uuid NOT NULL REFERENCES public.comments (id) ON DELETE CASCADE,
  status public.comment_status NOT NULL,
  changed_by uuid NOT NULL REFERENCES public.users (id) ON DELETE RESTRICT,
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX idx_comment_status_latest
  ON public.comment_status_changes (comment_id, changed_at DESC);

-- ============================================================================
-- review_decisions: videos.status follows the latest row
-- ============================================================================

CREATE TABLE public.review_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version_id uuid NOT NULL REFERENCES public.video_versions (id) ON DELETE CASCADE,
  reviewer_id uuid NOT NULL REFERENCES public.users (id) ON DELETE RESTRICT,
  decision public.review_decision NOT NULL,
  message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT review_decisions_message_not_blank CHECK (message IS NULL OR char_length(trim(message)) > 0)
);

CREATE INDEX idx_review_decisions_version_created
  ON public.review_decisions (version_id, created_at DESC);

-- ============================================================================
-- notification_types, preferences, events, deliveries
-- ============================================================================

CREATE TABLE public.notification_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  message_template text NOT NULL CHECK (char_length(trim(message_template)) > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT notification_types_name_unique UNIQUE (name),
  CONSTRAINT notification_types_name_known CHECK (
    name IN ('batch_ready', 'revisions_requested', 'approved', 'new_comment')
  )
);

INSERT INTO public.notification_types (id, name, message_template)
VALUES
  ('13131313-1313-4131-8131-131313131301', 'batch_ready', 'New batch ready: {{title}}'),
  ('13131313-1313-4131-8131-131313131302', 'revisions_requested', 'Revisions requested on {{video}} by {{name}}'),
  ('13131313-1313-4131-8131-131313131303', 'approved', '{{video}} approved'),
  ('13131313-1313-4131-8131-131313131304', 'new_comment', '{{count}} new comments on {{video}}')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE public.notification_preferences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects (id) ON DELETE CASCADE,
  type_id uuid NOT NULL REFERENCES public.notification_types (id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT notification_preferences_one_per_type UNIQUE (project_id, type_id)
);

CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects (id) ON DELETE CASCADE,
  type_id uuid NOT NULL REFERENCES public.notification_types (id) ON DELETE RESTRICT,
  batch_id uuid REFERENCES public.review_batches (id) ON DELETE CASCADE,
  video_id uuid REFERENCES public.videos (id) ON DELETE CASCADE,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT notifications_payload_object CHECK (jsonb_typeof(payload) = 'object'),
  CONSTRAINT notifications_has_subject CHECK (batch_id IS NOT NULL OR video_id IS NOT NULL)
);

-- One batch-level event per type. Comment and review events set video_id, so they are not limited here.
CREATE UNIQUE INDEX notifications_one_batch_level_per_type
  ON public.notifications (type_id, batch_id)
  WHERE video_id IS NULL;

CREATE INDEX idx_notifications_project_created
  ON public.notifications (project_id, created_at DESC);

CREATE TABLE public.notification_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_id uuid NOT NULL REFERENCES public.notifications (id) ON DELETE CASCADE,
  chat_id text NOT NULL CHECK (char_length(trim(chat_id)) > 0),
  status public.delivery_status NOT NULL DEFAULT 'pending',
  send_after timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT notification_deliveries_sent_has_time CHECK (status <> 'sent' OR sent_at IS NOT NULL)
);

CREATE INDEX idx_notification_deliveries_due
  ON public.notification_deliveries (send_after, created_at)
  WHERE status = 'pending';

-- ============================================================================
-- processing_jobs and converter_status
-- ============================================================================

CREATE TABLE public.processing_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version_id uuid NOT NULL REFERENCES public.video_versions (id) ON DELETE CASCADE,
  state public.job_state NOT NULL DEFAULT 'queued',
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  run_after timestamptz NOT NULL DEFAULT now(),
  locked_at timestamptz,
  locked_by text,
  last_error text,
  finished_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT processing_jobs_locked_by_not_blank CHECK (locked_by IS NULL OR char_length(trim(locked_by)) > 0)
);

CREATE UNIQUE INDEX processing_jobs_one_active
  ON public.processing_jobs (version_id)
  WHERE state IN ('queued', 'running');

CREATE INDEX idx_processing_jobs_due
  ON public.processing_jobs (run_after, created_at)
  WHERE state = 'queued';

CREATE TABLE public.converter_status (
  converter_id text PRIMARY KEY CHECK (char_length(trim(converter_id)) > 0),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  current_job_id uuid REFERENCES public.processing_jobs (id) ON DELETE SET NULL
);

-- ============================================================================
-- Realtime: the screens subscribe to these five tables
-- ============================================================================

ALTER TABLE public.video_uploads REPLICA IDENTITY FULL;
ALTER TABLE public.comments REPLICA IDENTITY FULL;
ALTER TABLE public.comment_replies REPLICA IDENTITY FULL;
ALTER TABLE public.comment_status_changes REPLICA IDENTITY FULL;
ALTER TABLE public.videos REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE
      public.video_uploads,
      public.comments,
      public.comment_replies,
      public.comment_status_changes,
      public.videos;
  END IF;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN insufficient_privilege THEN NULL;
END $$;

REVOKE ALL ON FUNCTION public.set_updated_at() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.video_upload_ready_requires_copy() FROM PUBLIC, anon, authenticated;
