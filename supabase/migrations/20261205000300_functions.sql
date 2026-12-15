-- Service-role functions for the 15 Dec 2026 schema.
-- Signed-in users cannot call them. The API checks the caller's role, and these
-- functions check it again before writing.

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.users (id, full_name, email)
  VALUES (
    NEW.id,
    NULLIF(trim(COALESCE(NEW.raw_user_meta_data ->> 'full_name', '')), ''),
    NULLIF(trim(COALESCE(NEW.email, '')), '')
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.handle_new_user() TO service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'supabase_auth_admin') THEN
    GRANT EXECUTE ON FUNCTION public.handle_new_user() TO supabase_auth_admin;
  END IF;
END $$;

-- ============================================================================
-- Shared lookups
-- ============================================================================

CREATE OR REPLACE FUNCTION public.member_has_role(
  p_user_id uuid,
  p_project_id uuid,
  p_roles text[]
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    WHERE ur.user_id = p_user_id
      AND ur.project_id = p_project_id
      AND r.name = ANY (p_roles)
  );
$$;

CREATE OR REPLACE FUNCTION public.queue_notification(
  p_project_id uuid,
  p_type_name text,
  p_batch_id uuid,
  p_video_id uuid,
  p_payload jsonb,
  p_send_after timestamptz
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_type_id uuid;
  v_enabled boolean;
  v_chat_id text;
  v_notification_id uuid;
BEGIN
  SELECT id INTO v_type_id FROM public.notification_types WHERE name = p_type_name;
  IF v_type_id IS NULL THEN
    RAISE EXCEPTION 'Unknown notification type %', p_type_name;
  END IF;

  SELECT enabled INTO v_enabled
  FROM public.notification_preferences
  WHERE project_id = p_project_id
    AND type_id = v_type_id;
  IF v_enabled IS FALSE THEN
    RETURN NULL;
  END IF;

  IF p_video_id IS NULL THEN
    INSERT INTO public.notifications (project_id, type_id, batch_id, video_id, payload)
    VALUES (p_project_id, v_type_id, p_batch_id, NULL, COALESCE(p_payload, '{}'::jsonb))
    ON CONFLICT (type_id, batch_id) WHERE video_id IS NULL
    DO NOTHING
    RETURNING id INTO v_notification_id;

    IF v_notification_id IS NULL THEN
      SELECT id INTO v_notification_id
      FROM public.notifications
      WHERE type_id = v_type_id
        AND batch_id IS NOT DISTINCT FROM p_batch_id
        AND video_id IS NULL;
    END IF;
  ELSE
    INSERT INTO public.notifications (project_id, type_id, batch_id, video_id, payload)
    VALUES (p_project_id, v_type_id, p_batch_id, p_video_id, COALESCE(p_payload, '{}'::jsonb))
    RETURNING id INTO v_notification_id;
  END IF;

  IF v_notification_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT chat_id INTO v_chat_id
  FROM public.project_telegram_settings
  WHERE project_id = p_project_id;

  IF v_chat_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.notification_deliveries
    WHERE notification_id = v_notification_id
  ) THEN
    INSERT INTO public.notification_deliveries (notification_id, chat_id, send_after)
    VALUES (v_notification_id, v_chat_id, COALESCE(p_send_after, now()));
  END IF;

  RETURN v_notification_id;
END;
$$;

-- Comments on one video share a single pending delivery for five minutes.
CREATE OR REPLACE FUNCTION public.queue_comment_notification(
  p_project_id uuid,
  p_batch_id uuid,
  p_video_id uuid,
  p_version_id uuid,
  p_video_title text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_type_id uuid;
  v_enabled boolean;
  v_notification_id uuid;
  v_chat_id text;
  v_count integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('new_comment:' || p_video_id::text, 0));

  SELECT id INTO v_type_id FROM public.notification_types WHERE name = 'new_comment';
  SELECT enabled INTO v_enabled
  FROM public.notification_preferences
  WHERE project_id = p_project_id
    AND type_id = v_type_id;
  IF v_enabled IS FALSE THEN
    RETURN;
  END IF;

  SELECT n.id INTO v_notification_id
  FROM public.notifications n
  JOIN public.notification_deliveries d ON d.notification_id = n.id
  WHERE n.type_id = v_type_id
    AND n.video_id = p_video_id
    AND d.status = 'pending'
    AND d.error IS NULL
    AND d.send_after > now()
  ORDER BY n.created_at DESC
  LIMIT 1;

  IF v_notification_id IS NOT NULL THEN
    UPDATE public.notifications
    SET payload = jsonb_set(
      payload,
      '{count}',
      to_jsonb(COALESCE((payload ->> 'count')::integer, 1) + 1)
    )
    WHERE id = v_notification_id;
    RETURN;
  END IF;

  INSERT INTO public.notifications (project_id, type_id, batch_id, video_id, payload)
  VALUES (
    p_project_id,
    v_type_id,
    p_batch_id,
    p_video_id,
    jsonb_build_object(
      'projectId', p_project_id,
      'batchId', p_batch_id,
      'videoId', p_video_id,
      'videoTitle', p_video_title,
      'versionId', p_version_id,
      'count', 1
    )
  )
  RETURNING id INTO v_notification_id;

  SELECT chat_id INTO v_chat_id
  FROM public.project_telegram_settings
  WHERE project_id = p_project_id;

  IF v_chat_id IS NOT NULL THEN
    INSERT INTO public.notification_deliveries (notification_id, chat_id, send_after)
    VALUES (v_notification_id, v_chat_id, now() + interval '5 minutes');
  END IF;
END;
$$;

-- ============================================================================
-- Comments
-- ============================================================================

CREATE OR REPLACE FUNCTION public.create_comment(
  p_version_id uuid,
  p_author_id uuid,
  p_body text,
  p_timestamp_ms integer
)
RETURNS public.comments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_comment public.comments;
  v_project_id uuid;
  v_batch_id uuid;
  v_video_id uuid;
  v_title text;
BEGIN
  SELECT b.project_id, b.id, v.id, v.title
  INTO v_project_id, v_batch_id, v_video_id, v_title
  FROM public.video_versions vv
  JOIN public.videos v ON v.id = vv.video_id AND v.deleted_at IS NULL
  JOIN public.review_batches b ON b.id = v.batch_id AND b.deleted_at IS NULL
  WHERE vv.id = p_version_id;

  IF v_project_id IS NULL THEN
    RAISE EXCEPTION 'Version was not found';
  END IF;
  IF NOT public.member_has_role(p_author_id, v_project_id, ARRAY['admin', 'editor', 'reviewer']) THEN
    RAISE EXCEPTION 'You are not a member of this project';
  END IF;

  INSERT INTO public.comments (version_id, author_id, body, timestamp_ms)
  VALUES (p_version_id, p_author_id, p_body, p_timestamp_ms)
  RETURNING * INTO v_comment;

  INSERT INTO public.comment_status_changes (comment_id, status, changed_by)
  VALUES (v_comment.id, 'open', p_author_id);

  PERFORM public.queue_comment_notification(v_project_id, v_batch_id, v_video_id, p_version_id, v_title);
  RETURN v_comment;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_reply(
  p_comment_id uuid,
  p_author_id uuid,
  p_body text
)
RETURNS public.comment_replies
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_reply public.comment_replies;
  v_project_id uuid;
  v_batch_id uuid;
  v_video_id uuid;
  v_version_id uuid;
  v_title text;
BEGIN
  SELECT b.project_id, b.id, v.id, vv.id, v.title
  INTO v_project_id, v_batch_id, v_video_id, v_version_id, v_title
  FROM public.comments c
  JOIN public.video_versions vv ON vv.id = c.version_id
  JOIN public.videos v ON v.id = vv.video_id AND v.deleted_at IS NULL
  JOIN public.review_batches b ON b.id = v.batch_id AND b.deleted_at IS NULL
  WHERE c.id = p_comment_id;

  IF v_project_id IS NULL THEN
    RAISE EXCEPTION 'Comment was not found';
  END IF;
  IF NOT public.member_has_role(p_author_id, v_project_id, ARRAY['admin', 'editor', 'reviewer']) THEN
    RAISE EXCEPTION 'You are not a member of this project';
  END IF;

  INSERT INTO public.comment_replies (comment_id, author_id, body)
  VALUES (p_comment_id, p_author_id, p_body)
  RETURNING * INTO v_reply;

  PERFORM public.queue_comment_notification(v_project_id, v_batch_id, v_video_id, v_version_id, v_title);
  RETURN v_reply;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_comment_status(
  p_comment_id uuid,
  p_user_id uuid,
  p_status public.comment_status
)
RETURNS public.comment_status_changes
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_change public.comment_status_changes;
  v_project_id uuid;
BEGIN
  SELECT b.project_id INTO v_project_id
  FROM public.comments c
  JOIN public.video_versions vv ON vv.id = c.version_id
  JOIN public.videos v ON v.id = vv.video_id AND v.deleted_at IS NULL
  JOIN public.review_batches b ON b.id = v.batch_id AND b.deleted_at IS NULL
  WHERE c.id = p_comment_id;

  IF v_project_id IS NULL THEN
    RAISE EXCEPTION 'Comment was not found';
  END IF;
  IF NOT public.member_has_role(p_user_id, v_project_id, ARRAY['admin', 'editor', 'reviewer']) THEN
    RAISE EXCEPTION 'You are not a member of this project';
  END IF;

  INSERT INTO public.comment_status_changes (comment_id, status, changed_by)
  VALUES (p_comment_id, p_status, p_user_id)
  RETURNING * INTO v_change;
  RETURN v_change;
END;
$$;

-- ============================================================================
-- Review decision. videos.status follows the latest decision.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.apply_review_decision(
  p_video_id uuid,
  p_version_id uuid,
  p_reviewer_id uuid,
  p_decision public.review_decision,
  p_message text
)
RETURNS public.videos
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_video public.videos;
  v_project_id uuid;
  v_batch_id uuid;
  v_title text;
  v_reviewer_name text;
BEGIN
  SELECT b.project_id, b.id, v.title
  INTO v_project_id, v_batch_id, v_title
  FROM public.videos v
  JOIN public.video_versions vv ON vv.id = p_version_id AND vv.video_id = v.id
  JOIN public.review_batches b ON b.id = v.batch_id AND b.deleted_at IS NULL
  WHERE v.id = p_video_id
    AND v.deleted_at IS NULL;

  IF v_project_id IS NULL THEN
    RAISE EXCEPTION 'Version does not belong to this video';
  END IF;
  IF NOT public.member_has_role(p_reviewer_id, v_project_id, ARRAY['admin', 'reviewer']) THEN
    RAISE EXCEPTION 'Your role cannot review this video';
  END IF;

  SELECT full_name INTO v_reviewer_name FROM public.users WHERE id = p_reviewer_id;

  INSERT INTO public.review_decisions (version_id, reviewer_id, decision, message)
  VALUES (p_version_id, p_reviewer_id, p_decision, NULLIF(trim(COALESCE(p_message, '')), ''));

  UPDATE public.videos
  SET status = CASE
    WHEN p_decision = 'approved' THEN 'approved'::public.video_status
    ELSE 'revisions'::public.video_status
  END
  WHERE id = p_video_id
  RETURNING * INTO v_video;

  PERFORM public.queue_notification(
    v_project_id,
    CASE WHEN p_decision = 'approved' THEN 'approved' ELSE 'revisions_requested' END,
    v_batch_id,
    p_video_id,
    jsonb_build_object(
      'projectId', v_project_id,
      'batchId', v_batch_id,
      'videoId', p_video_id,
      'videoTitle', v_title,
      'versionId', p_version_id,
      'decision', p_decision,
      'reviewerName', v_reviewer_name
    ),
    now()
  );

  RETURN v_video;
END;
$$;

-- The bot announces a batch when an editor sends it, not when each file finishes.
CREATE OR REPLACE FUNCTION public.send_batch_for_review(p_batch_id uuid)
RETURNS public.review_batches
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_batch public.review_batches;
  v_ready integer;
  v_failed integer;
  v_total integer;
BEGIN
  UPDATE public.review_batches
  SET sent_for_review_at = COALESCE(sent_for_review_at, now())
  WHERE id = p_batch_id
    AND deleted_at IS NULL
  RETURNING * INTO v_batch;

  IF v_batch.id IS NULL THEN
    RAISE EXCEPTION 'Batch was not found';
  END IF;

  SELECT
    count(*) FILTER (WHERE u.state = 'ready'),
    count(*) FILTER (WHERE u.state = 'failed'),
    count(*)
  INTO v_ready, v_failed, v_total
  FROM public.videos v
  JOIN public.video_versions vv ON vv.video_id = v.id
  JOIN public.video_uploads u ON u.version_id = vv.id
  WHERE v.batch_id = p_batch_id
    AND v.deleted_at IS NULL
    AND vv.version_num = (
      SELECT max(newer.version_num)
      FROM public.video_versions newer
      WHERE newer.video_id = v.id
    );

  PERFORM public.queue_notification(
    v_batch.project_id,
    'batch_ready',
    v_batch.id,
    NULL,
    jsonb_build_object(
      'projectId', v_batch.project_id,
      'batchId', v_batch.id,
      'batchTitle', v_batch.title,
      'readyCount', v_ready,
      'failedCount', v_failed,
      'videoCount', v_total
    ),
    now()
  );

  RETURN v_batch;
END;
$$;

-- ============================================================================
-- Transcode queue. A lock older than 30 minutes can be claimed again.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.enqueue_transcode_job(p_version_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.processing_jobs (version_id)
  VALUES (p_version_id)
  ON CONFLICT (version_id) WHERE state IN ('queued', 'running')
  DO NOTHING;
END;
$$;

CREATE OR REPLACE FUNCTION public.claim_job(
  p_worker text,
  p_limit integer,
  p_max_attempts integer
)
RETURNS SETOF public.processing_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_worker IS NULL OR char_length(trim(p_worker)) = 0 THEN
    RAISE EXCEPTION 'Worker id is required';
  END IF;
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 20 THEN
    RAISE EXCEPTION 'Claim limit must be between 1 and 20';
  END IF;
  IF p_max_attempts IS NULL OR p_max_attempts < 1 THEN
    RAISE EXCEPTION 'Max attempts must be at least 1';
  END IF;

  UPDATE public.video_uploads u
  SET state = 'failed',
      error = 'Transcode lease expired'
  FROM public.processing_jobs j
  WHERE j.version_id = u.version_id
    AND j.state = 'running'
    AND j.locked_at < now() - interval '30 minutes'
    AND j.attempts >= p_max_attempts
    AND u.state = 'processing';

  UPDATE public.processing_jobs
  SET state = 'failed',
      finished_at = now(),
      last_error = 'Transcode lease expired',
      locked_at = NULL,
      locked_by = NULL
  WHERE state = 'running'
    AND locked_at < now() - interval '30 minutes'
    AND attempts >= p_max_attempts;

  UPDATE public.processing_jobs
  SET state = 'queued',
      locked_at = NULL,
      locked_by = NULL
  WHERE state = 'running'
    AND locked_at < now() - interval '30 minutes'
    AND attempts < p_max_attempts;

  RETURN QUERY
  WITH claimed AS (
    SELECT id
    FROM public.processing_jobs
    WHERE state = 'queued'
      AND run_after <= now()
      AND attempts < p_max_attempts
    ORDER BY run_after, created_at
    LIMIT p_limit
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.processing_jobs j
  SET state = 'running',
      locked_at = now(),
      locked_by = p_worker,
      attempts = j.attempts + 1
  FROM claimed
  WHERE j.id = claimed.id
  RETURNING j.*;
END;
$$;

CREATE OR REPLACE FUNCTION public.touch_converter(
  p_converter_id text,
  p_current_job_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_converter_id IS NULL OR char_length(trim(p_converter_id)) = 0 THEN
    RAISE EXCEPTION 'Converter id is required';
  END IF;

  INSERT INTO public.converter_status (converter_id, last_seen_at, current_job_id)
  VALUES (p_converter_id, now(), p_current_job_id)
  ON CONFLICT (converter_id) DO UPDATE
  SET last_seen_at = now(),
      current_job_id = EXCLUDED.current_job_id;
END;
$$;

-- ============================================================================
-- Delivery claim. send_after is the batching window and the crash lease.
-- A leased row keeps status pending and stores "leased" in error, so a crash
-- makes it claimable again once send_after passes. A failed send inserts a new row.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.claim_notification_deliveries(
  p_limit integer
)
RETURNS SETOF public.notification_deliveries
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 50 THEN
    RAISE EXCEPTION 'Claim limit must be between 1 and 50';
  END IF;

  UPDATE public.notification_deliveries
  SET error = NULL
  WHERE status = 'pending'
    AND error LIKE 'leased%'
    AND send_after <= now();

  RETURN QUERY
  WITH claimed AS (
    SELECT id
    FROM public.notification_deliveries
    WHERE status = 'pending'
      AND send_after <= now()
      AND error IS NULL
    ORDER BY send_after, created_at
    LIMIT p_limit
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.notification_deliveries d
  SET error = 'leased',
      send_after = now() + interval '5 minutes'
  FROM claimed
  WHERE d.id = claimed.id
  RETURNING d.*;
END;
$$;

REVOKE ALL ON FUNCTION public.member_has_role(uuid, uuid, text[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.queue_notification(uuid, text, uuid, uuid, jsonb, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.queue_comment_notification(uuid, uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_comment(uuid, uuid, text, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_reply(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_comment_status(uuid, uuid, public.comment_status) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.apply_review_decision(uuid, uuid, uuid, public.review_decision, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.send_batch_for_review(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enqueue_transcode_job(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_job(text, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.touch_converter(text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_notification_deliveries(integer) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.member_has_role(uuid, uuid, text[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.queue_notification(uuid, text, uuid, uuid, jsonb, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.queue_comment_notification(uuid, uuid, uuid, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.create_comment(uuid, uuid, text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.create_reply(uuid, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.set_comment_status(uuid, uuid, public.comment_status) TO service_role;
GRANT EXECUTE ON FUNCTION public.apply_review_decision(uuid, uuid, uuid, public.review_decision, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.send_batch_for_review(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.enqueue_transcode_job(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_job(text, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.touch_converter(text, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_notification_deliveries(integer) TO service_role;
