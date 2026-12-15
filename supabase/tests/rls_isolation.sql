-- Rolled-back RLS check for the 21-table schema. Needs migrations + seed.
-- Run with `npm run db:test`.

INSERT INTO public.review_batches (id, project_id, title, created_by)
VALUES (
  '33333333-3333-4333-8333-333333333399',
  '22222222-2222-4222-8222-222222222201',
  'Still editing',
  '11111111-1111-4111-8111-111111111102'
);

INSERT INTO public.videos (id, batch_id, title, position, created_by)
VALUES (
  '44444444-4444-4444-8444-444444444498',
  '33333333-3333-4333-8333-333333333399',
  'Draft only', 1,
  '11111111-1111-4111-8111-111111111102'
);

INSERT INTO public.videos (id, batch_id, title, position, created_by, deleted_at)
VALUES (
  '44444444-4444-4444-8444-444444444497',
  '33333333-3333-4333-8333-333333333301',
  'Removed', 99,
  '11111111-1111-4111-8111-111111111102',
  now()
);

INSERT INTO public.video_versions (id, video_id, version_num, uploaded_by)
VALUES
  (
    '55555555-5555-4555-8555-555555555598',
    '44444444-4444-4444-8444-444444444498',
    1, '11111111-1111-4111-8111-111111111102'
  ),
  (
    '55555555-5555-4555-8555-555555555504',
    '44444444-4444-4444-8444-444444444401',
    2, '11111111-1111-4111-8111-111111111102'
  );

INSERT INTO public.video_uploads (version_id, state, progress_pct)
VALUES
  ('55555555-5555-4555-8555-555555555598', 'uploading', 0),
  ('55555555-5555-4555-8555-555555555504', 'processing', 40);

INSERT INTO public.processing_jobs (version_id, state, locked_at, locked_by)
VALUES ('55555555-5555-4555-8555-555555555504', 'running', now(), 'rls-test');

INSERT INTO public.projects (id, name, created_by)
VALUES (
  '22222222-2222-4222-8222-222222222299',
  'Outside project',
  '11111111-1111-4111-8111-111111111104'
);

INSERT INTO public.user_roles (user_id, project_id, role_id)
VALUES (
  '11111111-1111-4111-8111-111111111104',
  '22222222-2222-4222-8222-222222222299',
  '12121212-1212-4121-8121-121212121203'
);

INSERT INTO public.review_batches (id, project_id, title, created_by, sent_for_review_at)
VALUES (
  '33333333-3333-4333-8333-333333333388',
  '22222222-2222-4222-8222-222222222299',
  'Outside batch',
  '11111111-1111-4111-8111-111111111104',
  now()
);

INSERT INTO public.videos (id, batch_id, title, position, created_by)
VALUES (
  '44444444-4444-4444-8444-444444444488',
  '33333333-3333-4333-8333-333333333388',
  'Outside video', 1,
  '11111111-1111-4111-8111-111111111104'
);

INSERT INTO public.video_versions (id, video_id, version_num, uploaded_by)
VALUES (
  '55555555-5555-4555-8555-555555555588',
  '44444444-4444-4444-8444-444444444488',
  1, '11111111-1111-4111-8111-111111111104'
);

INSERT INTO public.video_uploads (version_id, state)
VALUES ('55555555-5555-4555-8555-555555555588', 'uploading');

INSERT INTO public.notifications (project_id, type_id, batch_id, payload)
VALUES (
  '22222222-2222-4222-8222-222222222201',
  '13131313-1313-4131-8131-131313131301',
  '33333333-3333-4333-8333-333333333301',
  '{"batchTitle":"Launch cut"}'::jsonb
);

DO $$
DECLARE
  v_count integer;
  v_denied boolean;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111101', true);
  PERFORM set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111101","role":"authenticated"}', true);
  SET LOCAL ROLE authenticated;

  SELECT count(*) INTO v_count FROM public.projects;
  IF v_count <> 1 THEN RAISE EXCEPTION '[admin] projects %', v_count; END IF;
  SELECT count(*) INTO v_count FROM public.users;
  IF v_count <> 3 THEN RAISE EXCEPTION '[admin] users %', v_count; END IF;
  SELECT count(*) INTO v_count FROM public.user_roles;
  IF v_count <> 3 THEN RAISE EXCEPTION '[admin] user_roles %', v_count; END IF;
  SELECT count(*) INTO v_count FROM public.review_batches;
  IF v_count <> 2 THEN RAISE EXCEPTION '[admin] batches %', v_count; END IF;
  SELECT count(*) INTO v_count FROM public.videos;
  IF v_count <> 4 THEN RAISE EXCEPTION '[admin] videos %', v_count; END IF;
  SELECT count(*) INTO v_count FROM public.videos WHERE id = '44444444-4444-4444-8444-444444444497';
  IF v_count <> 0 THEN RAISE EXCEPTION '[admin] saw a deleted video'; END IF;
  SELECT count(*) INTO v_count FROM public.video_versions;
  IF v_count <> 5 THEN RAISE EXCEPTION '[admin] versions %', v_count; END IF;
  SELECT count(*) INTO v_count FROM public.comments;
  IF v_count <> 2 THEN RAISE EXCEPTION '[admin] comments %', v_count; END IF;
  SELECT count(*) INTO v_count FROM public.comment_replies;
  IF v_count <> 1 THEN RAISE EXCEPTION '[admin] replies %', v_count; END IF;
  SELECT count(*) INTO v_count FROM public.review_decisions;
  IF v_count <> 2 THEN RAISE EXCEPTION '[admin] decisions %', v_count; END IF;
  SELECT count(*) INTO v_count FROM public.project_telegram_settings;
  IF v_count <> 1 THEN RAISE EXCEPTION '[admin] telegram settings %', v_count; END IF;
  SELECT count(*) INTO v_count FROM public.notifications;
  IF v_count <> 1 THEN RAISE EXCEPTION '[admin] notifications %', v_count; END IF;
  SELECT count(*) INTO v_count FROM public.processing_jobs;
  IF v_count <> 1 THEN RAISE EXCEPTION '[admin] jobs %', v_count; END IF;

  v_denied := false;
  BEGIN
    INSERT INTO public.review_batches (project_id, title, created_by)
    VALUES (
      '22222222-2222-4222-8222-222222222201',
      'nope',
      '11111111-1111-4111-8111-111111111101'
    );
  EXCEPTION WHEN insufficient_privilege THEN v_denied := true;
  END;
  IF NOT v_denied THEN RAISE EXCEPTION '[admin] direct insert allowed'; END IF;
  RAISE NOTICE 'PASS: admin';

  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111102', true);
  PERFORM set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111102","role":"authenticated"}', true);
  SET LOCAL ROLE authenticated;

  SELECT count(*) INTO v_count FROM public.review_batches;
  IF v_count <> 2 THEN RAISE EXCEPTION '[editor] batches %', v_count; END IF;
  SELECT count(*) INTO v_count FROM public.videos;
  IF v_count <> 4 THEN RAISE EXCEPTION '[editor] videos %', v_count; END IF;
  SELECT count(*) INTO v_count FROM public.users;
  IF v_count <> 3 THEN RAISE EXCEPTION '[editor] users %', v_count; END IF;
  SELECT count(*) INTO v_count FROM public.notifications;
  IF v_count <> 0 THEN RAISE EXCEPTION '[editor] notifications %', v_count; END IF;
  SELECT count(*) INTO v_count FROM public.project_telegram_settings;
  IF v_count <> 0 THEN RAISE EXCEPTION '[editor] telegram settings %', v_count; END IF;
  v_denied := false;
  BEGIN
    UPDATE public.videos SET status = 'approved' WHERE id = '44444444-4444-4444-8444-444444444401';
  EXCEPTION WHEN insufficient_privilege THEN v_denied := true;
  END;
  IF NOT v_denied THEN RAISE EXCEPTION '[editor] direct update allowed'; END IF;
  RAISE NOTICE 'PASS: editor';

  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111103', true);
  PERFORM set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111103","role":"authenticated"}', true);
  SET LOCAL ROLE authenticated;

  SELECT count(*) INTO v_count FROM public.review_batches;
  IF v_count <> 1 THEN RAISE EXCEPTION '[reviewer] batches %', v_count; END IF;
  SELECT count(*) INTO v_count FROM public.review_batches WHERE id = '33333333-3333-4333-8333-333333333399';
  IF v_count <> 0 THEN RAISE EXCEPTION '[reviewer] saw a draft batch'; END IF;
  SELECT count(*) INTO v_count FROM public.videos;
  IF v_count <> 3 THEN RAISE EXCEPTION '[reviewer] videos %', v_count; END IF;
  SELECT count(*) INTO v_count FROM public.video_versions WHERE id = '55555555-5555-4555-8555-555555555504';
  IF v_count <> 1 THEN RAISE EXCEPTION '[reviewer] could not see processing progress on a sent batch'; END IF;
  SELECT count(*) INTO v_count FROM public.video_uploads WHERE state = 'processing';
  IF v_count <> 1 THEN RAISE EXCEPTION '[reviewer] processing uploads %', v_count; END IF;
  SELECT count(*) INTO v_count FROM public.comments;
  IF v_count <> 2 THEN RAISE EXCEPTION '[reviewer] comments %', v_count; END IF;
  SELECT count(*) INTO v_count FROM public.processing_jobs;
  IF v_count <> 0 THEN RAISE EXCEPTION '[reviewer] jobs %', v_count; END IF;
  RAISE NOTICE 'PASS: reviewer';

  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111104', true);
  PERFORM set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111104","role":"authenticated"}', true);
  SET LOCAL ROLE authenticated;

  SELECT count(*) INTO v_count FROM public.projects WHERE id = '22222222-2222-4222-8222-222222222201';
  IF v_count <> 0 THEN RAISE EXCEPTION '[outsider] leaked the main project'; END IF;
  SELECT count(*) INTO v_count FROM public.videos;
  IF v_count <> 1 THEN RAISE EXCEPTION '[outsider] videos %', v_count; END IF;
  SELECT count(*) INTO v_count FROM public.users;
  IF v_count <> 1 THEN RAISE EXCEPTION '[outsider] users %', v_count; END IF;
  SELECT count(*) INTO v_count FROM public.roles;
  IF v_count <> 3 THEN RAISE EXCEPTION '[outsider] roles %', v_count; END IF;
  IF private.can_see_batch('33333333-3333-4333-8333-333333333301') THEN
    RAISE EXCEPTION '[outsider] batch visibility helper leaked';
  END IF;
  RAISE NOTICE 'PASS: outsider';

  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', '{}', true);
  SET LOCAL ROLE anon;
  v_denied := false;
  BEGIN
    PERFORM count(*) FROM public.projects;
  EXCEPTION WHEN insufficient_privilege THEN v_denied := true;
  END;
  IF NOT v_denied THEN RAISE EXCEPTION '[anon] projects readable'; END IF;
  RESET ROLE;
  RAISE NOTICE 'ALL RLS ISOLATION CHECKS PASSED';
END;
$$;
