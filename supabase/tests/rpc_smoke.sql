-- Service-role behavior for the 21-table schema. Needs migrations + seed.
-- `npm run db:test` runs this and rolls back.

INSERT INTO auth.users (
  instance_id, id, aud, role, email,
  confirmation_token, recovery_token, email_change_token_new, email_change,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
VALUES (
  '00000000-0000-0000-0000-000000000000',
  '11111111-1111-4111-8111-111111111199',
  'authenticated', 'authenticated', 'trigger-check@relay.local',
  '', '', '', '',
  '{}'::jsonb, '{"full_name":"Trigger Check"}'::jsonb, now(), now()
);

DO $$
DECLARE
  v_comment public.comments;
  v_video public.videos;
  v_count integer;
  v_status public.delivery_status;
  v_payload jsonb;
  v_comment_status public.comment_status;
  v_denied boolean;
  v_delivery_error text;
BEGIN
  SELECT count(*) INTO v_count FROM public.users
  WHERE id = '11111111-1111-4111-8111-111111111199'
    AND full_name = 'Trigger Check'
    AND email = 'trigger-check@relay.local';
  IF v_count <> 1 THEN RAISE EXCEPTION '[users] signup trigger did not create the user'; END IF;

  v_comment := public.create_comment(
    '55555555-5555-4555-8555-555555555501',
    '11111111-1111-4111-8111-111111111103',
    'Smoke comment', 1000
  );
  PERFORM public.create_comment(
    '55555555-5555-4555-8555-555555555501',
    '11111111-1111-4111-8111-111111111102',
    'Second smoke comment', NULL
  );
  PERFORM public.create_reply(v_comment.id, '11111111-1111-4111-8111-111111111102', 'Smoke reply');

  SELECT count(*) INTO v_count
  FROM public.comment_status_changes
  WHERE comment_id = v_comment.id AND status = 'open';
  IF v_count <> 1 THEN RAISE EXCEPTION '[comments] missing the opening status'; END IF;

  SELECT count(*) INTO v_count
  FROM public.notifications n
  JOIN public.notification_types t ON t.id = n.type_id
  WHERE t.name = 'new_comment'
    AND n.video_id = '44444444-4444-4444-8444-444444444401';
  IF v_count <> 1 THEN RAISE EXCEPTION '[digest] expected 1 open digest, got %', v_count; END IF;
  SELECT n.payload INTO v_payload
  FROM public.notifications n
  JOIN public.notification_types t ON t.id = n.type_id
  WHERE t.name = 'new_comment'
    AND n.video_id = '44444444-4444-4444-8444-444444444401';
  IF (v_payload ->> 'count')::integer <> 3 THEN
    RAISE EXCEPTION '[digest] expected count 3, got %', v_payload ->> 'count';
  END IF;
  SELECT count(*) INTO v_count
  FROM public.notification_deliveries d
  JOIN public.notifications n ON n.id = d.notification_id
  WHERE n.video_id = '44444444-4444-4444-8444-444444444401'
    AND d.status = 'pending'
    AND d.error IS NULL
    AND d.send_after > now();
  IF v_count <> 1 THEN RAISE EXCEPTION '[digest] expected 1 waiting delivery, got %', v_count; END IF;

  v_denied := false;
  BEGIN
    PERFORM public.create_reply(
      '00000000-0000-4000-8000-000000000000',
      '11111111-1111-4111-8111-111111111103',
      'Missing parent'
    );
  EXCEPTION WHEN raise_exception THEN v_denied := true;
  END;
  IF NOT v_denied THEN RAISE EXCEPTION '[replies] accepted a missing comment'; END IF;

  v_denied := false;
  BEGIN
    PERFORM public.create_comment(
      '55555555-5555-4555-8555-555555555501',
      '11111111-1111-4111-8111-111111111104',
      'Outsider', NULL
    );
  EXCEPTION WHEN raise_exception THEN v_denied := true;
  END;
  IF NOT v_denied THEN RAISE EXCEPTION '[comments] accepted an outsider'; END IF;

  v_video := public.apply_review_decision(
    '44444444-4444-4444-8444-444444444401',
    '55555555-5555-4555-8555-555555555501',
    '11111111-1111-4111-8111-111111111103',
    'approved', 'Looks good'
  );
  IF v_video.status <> 'approved' THEN RAISE EXCEPTION '[review] video status is %', v_video.status; END IF;
  SELECT count(*) INTO v_count FROM public.review_decisions
  WHERE version_id = '55555555-5555-4555-8555-555555555501' AND decision = 'approved';
  IF v_count <> 1 THEN RAISE EXCEPTION '[review] decision row was not written'; END IF;
  SELECT count(*) INTO v_count
  FROM public.notifications n
  JOIN public.notification_types t ON t.id = n.type_id
  WHERE t.name = 'approved' AND n.video_id = '44444444-4444-4444-8444-444444444401';
  IF v_count <> 1 THEN RAISE EXCEPTION '[review] expected 1 approved notification, got %', v_count; END IF;

  v_denied := false;
  BEGIN
    PERFORM public.apply_review_decision(
      '44444444-4444-4444-8444-444444444402',
      '55555555-5555-4555-8555-555555555501',
      '11111111-1111-4111-8111-111111111103',
      'revisions', NULL
    );
  EXCEPTION WHEN raise_exception THEN v_denied := true;
  END;
  IF NOT v_denied THEN RAISE EXCEPTION '[review] accepted a version from another video'; END IF;

  v_denied := false;
  BEGIN
    PERFORM public.apply_review_decision(
      '44444444-4444-4444-8444-444444444401',
      '55555555-5555-4555-8555-555555555501',
      '11111111-1111-4111-8111-111111111102',
      'approved', NULL
    );
  EXCEPTION WHEN raise_exception THEN v_denied := true;
  END;
  IF NOT v_denied THEN RAISE EXCEPTION '[review] an editor was allowed to decide'; END IF;

  PERFORM public.enqueue_transcode_job('55555555-5555-4555-8555-555555555503');
  PERFORM public.enqueue_transcode_job('55555555-5555-4555-8555-555555555503');
  SELECT count(*) INTO v_count FROM public.processing_jobs
  WHERE version_id = '55555555-5555-4555-8555-555555555503' AND state IN ('queued', 'running');
  IF v_count <> 1 THEN RAISE EXCEPTION '[jobs] expected 1 active job, got %', v_count; END IF;

  SELECT count(*) INTO v_count FROM public.claim_job('smoke-worker', 5, 3);
  IF v_count <> 1 THEN RAISE EXCEPTION '[jobs] expected to claim 1 job, got %', v_count; END IF;
  SELECT count(*) INTO v_count FROM public.processing_jobs
  WHERE version_id = '55555555-5555-4555-8555-555555555503'
    AND state = 'running' AND locked_by = 'smoke-worker' AND attempts = 1;
  IF v_count <> 1 THEN RAISE EXCEPTION '[jobs] claimed job was not marked running'; END IF;
  PERFORM public.enqueue_transcode_job('55555555-5555-4555-8555-555555555503');
  SELECT count(*) INTO v_count FROM public.processing_jobs
  WHERE version_id = '55555555-5555-4555-8555-555555555503';
  IF v_count <> 1 THEN RAISE EXCEPTION '[jobs] a second job was queued while one was running'; END IF;
  PERFORM public.touch_converter('smoke-worker', (
    SELECT id FROM public.processing_jobs
    WHERE version_id = '55555555-5555-4555-8555-555555555503'
  ));
  SELECT count(*) INTO v_count FROM public.converter_status
  WHERE converter_id = 'smoke-worker' AND current_job_id IS NOT NULL;
  IF v_count <> 1 THEN RAISE EXCEPTION '[converter] heartbeat was not recorded'; END IF;

  PERFORM public.claim_notification_deliveries(50);
  SELECT d.error INTO v_delivery_error
  FROM public.notification_deliveries d
  JOIN public.notifications n ON n.id = d.notification_id
  JOIN public.notification_types t ON t.id = n.type_id
  WHERE t.name = 'approved';
  IF v_delivery_error IS DISTINCT FROM 'leased' THEN
    RAISE EXCEPTION '[deliveries] approved delivery was not claimed (%)', v_delivery_error;
  END IF;
  SELECT d.status, d.error INTO v_status, v_delivery_error
  FROM public.notification_deliveries d
  JOIN public.notifications n ON n.id = d.notification_id
  JOIN public.notification_types t ON t.id = n.type_id
  WHERE t.name = 'new_comment';
  IF v_status <> 'pending' OR v_delivery_error IS NOT NULL THEN
    RAISE EXCEPTION '[deliveries] comment digest was claimed before its 5-minute window';
  END IF;

  PERFORM public.send_batch_for_review('33333333-3333-4333-8333-333333333301');
  PERFORM public.send_batch_for_review('33333333-3333-4333-8333-333333333301');
  SELECT count(*) INTO v_count
  FROM public.notifications n
  JOIN public.notification_types t ON t.id = n.type_id
  WHERE t.name = 'batch_ready'
    AND n.batch_id = '33333333-3333-4333-8333-333333333301';
  IF v_count <> 1 THEN RAISE EXCEPTION '[batch_ready] expected 1 row, got %', v_count; END IF;
  SELECT count(*) INTO v_count FROM public.claim_notification_deliveries(50);
  IF v_count <> 1 THEN RAISE EXCEPTION '[deliveries] expected to claim the batch announcement, got %', v_count; END IF;

  UPDATE public.notification_deliveries d
  SET status = 'sent', sent_at = now(), error = NULL
  FROM public.notifications n
  JOIN public.notification_types t ON t.id = n.type_id
  WHERE d.notification_id = n.id
    AND t.name = 'new_comment'
    AND n.video_id = '44444444-4444-4444-8444-444444444401';
  PERFORM public.create_comment(
    '55555555-5555-4555-8555-555555555501',
    '11111111-1111-4111-8111-111111111103',
    'After the digest went out', NULL
  );
  SELECT count(*) INTO v_count
  FROM public.notifications n
  JOIN public.notification_types t ON t.id = n.type_id
  WHERE t.name = 'new_comment'
    AND n.video_id = '44444444-4444-4444-8444-444444444401';
  IF v_count <> 2 THEN RAISE EXCEPTION '[digest] no new digest opened after the first was sent (rows %)', v_count; END IF;

  PERFORM public.set_comment_status(v_comment.id, '11111111-1111-4111-8111-111111111102', 'fixed');
  SELECT status INTO v_comment_status
  FROM public.comment_status_changes
  WHERE comment_id = v_comment.id
  ORDER BY changed_at DESC, id DESC
  LIMIT 1;
  IF v_comment_status <> 'fixed' THEN RAISE EXCEPTION '[comments] latest status is %', v_comment_status; END IF;

  UPDATE public.notification_preferences
  SET enabled = false
  WHERE project_id = '22222222-2222-4222-8222-222222222201'
    AND type_id = '13131313-1313-4131-8131-131313131304';
  PERFORM public.create_comment(
    '55555555-5555-4555-8555-555555555501',
    '11111111-1111-4111-8111-111111111103',
    'Muted', NULL
  );
  SELECT count(*) INTO v_count
  FROM public.notifications n
  JOIN public.notification_types t ON t.id = n.type_id
  WHERE t.name = 'new_comment'
    AND n.video_id = '44444444-4444-4444-8444-444444444401';
  IF v_count <> 2 THEN RAISE EXCEPTION '[preferences] a muted type still created a notification'; END IF;

  v_denied := false;
  BEGIN
    INSERT INTO public.video_versions (video_id, version_num, uploaded_by)
    VALUES (
      '44444444-4444-4444-8444-444444444401', 9,
      '11111111-1111-4111-8111-111111111102'
    );
    INSERT INTO public.video_uploads (version_id, state)
    SELECT id, 'ready' FROM public.video_versions
    WHERE video_id = '44444444-4444-4444-8444-444444444401' AND version_num = 9;
  EXCEPTION WHEN raise_exception THEN v_denied := true;
  END;
  IF NOT v_denied THEN RAISE EXCEPTION '[uploads] ready was allowed without a review copy'; END IF;

  PERFORM set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111103', true);
  PERFORM set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111103","role":"authenticated"}', true);
  SET LOCAL ROLE authenticated;
  v_denied := false;
  BEGIN
    PERFORM public.create_comment(
      '55555555-5555-4555-8555-555555555501',
      '11111111-1111-4111-8111-111111111103',
      'Bypassing the API', NULL
    );
  EXCEPTION WHEN insufficient_privilege THEN v_denied := true;
  END;
  IF NOT v_denied THEN RAISE EXCEPTION '[grants] a signed-in user can call create_comment directly'; END IF;
  v_denied := false;
  BEGIN
    PERFORM public.claim_notification_deliveries(1);
  EXCEPTION WHEN insufficient_privilege THEN v_denied := true;
  END;
  IF NOT v_denied THEN RAISE EXCEPTION '[grants] a signed-in user can claim deliveries'; END IF;
  RESET ROLE;

  DELETE FROM public.videos WHERE id = '44444444-4444-4444-8444-444444444403';
  SELECT count(*) INTO v_count FROM public.video_versions
  WHERE video_id = '44444444-4444-4444-8444-444444444403';
  IF v_count <> 0 THEN RAISE EXCEPTION '[videos] versions survived deleting their video'; END IF;

  RAISE NOTICE 'PASS: rpc smoke';
END;
$$;
