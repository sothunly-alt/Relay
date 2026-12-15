-- Sample project for local review. Password for every account: relay-dev-password
-- admin@relay.local    11111111-1111-4111-8111-111111111101
-- editor@relay.local   11111111-1111-4111-8111-111111111102
-- reviewer@relay.local 11111111-1111-4111-8111-111111111103
-- outsider@relay.local 11111111-1111-4111-8111-111111111104
-- 1 project, 1 sent batch, 3 ready videos. The outsider belongs to no project.

BEGIN;

INSERT INTO auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  confirmation_token, recovery_token, email_change_token_new, email_change,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
VALUES
  (
    '00000000-0000-0000-0000-000000000000',
    '11111111-1111-4111-8111-111111111101',
    'authenticated', 'authenticated', 'admin@relay.local',
    extensions.crypt('relay-dev-password', extensions.gen_salt('bf')),
    now(), '', '', '', '',
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"display_name":"Alex Admin","full_name":"Alex Admin"}'::jsonb,
    now(), now()
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    '11111111-1111-4111-8111-111111111102',
    'authenticated', 'authenticated', 'editor@relay.local',
    extensions.crypt('relay-dev-password', extensions.gen_salt('bf')),
    now(), '', '', '', '',
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"display_name":"Evan Editor","full_name":"Evan Editor"}'::jsonb,
    now(), now()
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    '11111111-1111-4111-8111-111111111103',
    'authenticated', 'authenticated', 'reviewer@relay.local',
    extensions.crypt('relay-dev-password', extensions.gen_salt('bf')),
    now(), '', '', '', '',
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"display_name":"Riley Reviewer","full_name":"Riley Reviewer"}'::jsonb,
    now(), now()
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    '11111111-1111-4111-8111-111111111104',
    'authenticated', 'authenticated', 'outsider@relay.local',
    extensions.crypt('relay-dev-password', extensions.gen_salt('bf')),
    now(), '', '', '', '',
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"display_name":"Owen Outsider","full_name":"Owen Outsider"}'::jsonb,
    now(), now()
  )
ON CONFLICT (id) DO NOTHING;

INSERT INTO auth.identities (
  id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at
)
VALUES
  (
    '11111111-1111-4111-9111-111111111101',
    '11111111-1111-4111-8111-111111111101',
    '11111111-1111-4111-8111-111111111101',
    '{"sub":"11111111-1111-4111-8111-111111111101","email":"admin@relay.local","email_verified":true,"phone_verified":false}'::jsonb,
    'email', now(), now(), now()
  ),
  (
    '11111111-1111-4111-9111-111111111102',
    '11111111-1111-4111-8111-111111111102',
    '11111111-1111-4111-8111-111111111102',
    '{"sub":"11111111-1111-4111-8111-111111111102","email":"editor@relay.local","email_verified":true,"phone_verified":false}'::jsonb,
    'email', now(), now(), now()
  ),
  (
    '11111111-1111-4111-9111-111111111103',
    '11111111-1111-4111-8111-111111111103',
    '11111111-1111-4111-8111-111111111103',
    '{"sub":"11111111-1111-4111-8111-111111111103","email":"reviewer@relay.local","email_verified":true,"phone_verified":false}'::jsonb,
    'email', now(), now(), now()
  ),
  (
    '11111111-1111-4111-9111-111111111104',
    '11111111-1111-4111-8111-111111111104',
    '11111111-1111-4111-8111-111111111104',
    '{"sub":"11111111-1111-4111-8111-111111111104","email":"outsider@relay.local","email_verified":true,"phone_verified":false}'::jsonb,
    'email', now(), now(), now()
  )
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.users (id, full_name, email, telegram_username)
VALUES
  ('11111111-1111-4111-8111-111111111101', 'Alex Admin', 'admin@relay.local', 'alex_admin'),
  ('11111111-1111-4111-8111-111111111102', 'Evan Editor', 'editor@relay.local', 'evan_editor'),
  ('11111111-1111-4111-8111-111111111103', 'Riley Reviewer', 'reviewer@relay.local', 'riley_reviewer'),
  ('11111111-1111-4111-8111-111111111104', 'Owen Outsider', 'outsider@relay.local', 'owen_outsider')
ON CONFLICT (id) DO UPDATE
SET full_name = EXCLUDED.full_name,
    email = EXCLUDED.email,
    telegram_username = EXCLUDED.telegram_username;

INSERT INTO public.projects (id, name, created_by)
VALUES (
  '22222222-2222-4222-8222-222222222201',
  'Relay Launch Campaign',
  '11111111-1111-4111-8111-111111111101'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.project_telegram_settings (id, project_id, chat_id)
VALUES (
  '23232323-2323-4232-8232-232323232301',
  '22222222-2222-4222-8222-222222222201',
  '-1005984106438'
)
ON CONFLICT (project_id) DO UPDATE
SET chat_id = EXCLUDED.chat_id;

INSERT INTO public.user_roles (id, user_id, project_id, role_id)
VALUES
  (
    '14141414-1414-4141-8141-141414141401',
    '11111111-1111-4111-8111-111111111101',
    '22222222-2222-4222-8222-222222222201',
    '12121212-1212-4121-8121-121212121203'
  ),
  (
    '14141414-1414-4141-8141-141414141402',
    '11111111-1111-4111-8111-111111111102',
    '22222222-2222-4222-8222-222222222201',
    '12121212-1212-4121-8121-121212121201'
  ),
  (
    '14141414-1414-4141-8141-141414141403',
    '11111111-1111-4111-8111-111111111103',
    '22222222-2222-4222-8222-222222222201',
    '12121212-1212-4121-8121-121212121202'
  )
ON CONFLICT (user_id, project_id) DO NOTHING;

INSERT INTO public.notification_preferences (project_id, type_id, enabled)
SELECT '22222222-2222-4222-8222-222222222201', id, true
FROM public.notification_types
ON CONFLICT (project_id, type_id) DO NOTHING;

INSERT INTO public.review_batches (id, project_id, title, created_by, sent_for_review_at)
VALUES (
  '33333333-3333-4333-8333-333333333301',
  '22222222-2222-4222-8222-222222222201',
  'Launch cut',
  '11111111-1111-4111-8111-111111111102',
  now()
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.videos (id, batch_id, title, position, status, created_by)
VALUES
  (
    '44444444-4444-4444-8444-444444444401',
    '33333333-3333-4333-8333-333333333301',
    'Teaser', 1, 'pending',
    '11111111-1111-4111-8111-111111111102'
  ),
  (
    '44444444-4444-4444-8444-444444444402',
    '33333333-3333-4333-8333-333333333301',
    'Walkthrough', 2, 'revisions',
    '11111111-1111-4111-8111-111111111102'
  ),
  (
    '44444444-4444-4444-8444-444444444403',
    '33333333-3333-4333-8333-333333333301',
    'End card', 3, 'approved',
    '11111111-1111-4111-8111-111111111102'
  )
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.video_versions (id, video_id, version_num, uploaded_by, note_to_reviewer)
VALUES
  (
    '55555555-5555-4555-8555-555555555501',
    '44444444-4444-4444-8444-444444444401',
    1, '11111111-1111-4111-8111-111111111102', 'First cut'
  ),
  (
    '55555555-5555-4555-8555-555555555502',
    '44444444-4444-4444-8444-444444444402',
    1, '11111111-1111-4111-8111-111111111102', NULL
  ),
  (
    '55555555-5555-4555-8555-555555555503',
    '44444444-4444-4444-8444-444444444403',
    1, '11111111-1111-4111-8111-111111111102', NULL
  )
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.video_uploads (version_id, state, progress_pct)
VALUES
  ('55555555-5555-4555-8555-555555555501', 'uploading', 0),
  ('55555555-5555-4555-8555-555555555502', 'uploading', 0),
  ('55555555-5555-4555-8555-555555555503', 'uploading', 0)
ON CONFLICT (version_id) DO NOTHING;

INSERT INTO public.video_files (
  version_id, kind, storage_key, size_bytes, mime_type, duration_ms, width, height, fps
)
SELECT
  version_id::uuid,
  kind::public.file_kind,
  'projects/22222222-2222-4222-8222-222222222201/versions/' || version_id || '/' || file_name,
  size_bytes::bigint,
  mime_type,
  duration_ms::integer,
  width::integer,
  height::integer,
  fps::numeric
FROM (
  VALUES
    ('55555555-5555-4555-8555-555555555501', 'original', 'source', '1000000', 'video/mp4', '3000', '1920', '1080', '30'),
    ('55555555-5555-4555-8555-555555555501', 'review_copy', 'proxy.mp4', '800000', 'video/mp4', '3000', '1280', '720', '30'),
    ('55555555-5555-4555-8555-555555555501', 'thumbnail', 'thumb.jpg', '15000', 'image/jpeg', NULL, '640', '360', NULL),
    ('55555555-5555-4555-8555-555555555502', 'original', 'source', '1000000', 'video/mp4', '3000', '1920', '1080', '30'),
    ('55555555-5555-4555-8555-555555555502', 'review_copy', 'proxy.mp4', '800000', 'video/mp4', '3000', '1280', '720', '30'),
    ('55555555-5555-4555-8555-555555555502', 'thumbnail', 'thumb.jpg', '15000', 'image/jpeg', NULL, '640', '360', NULL),
    ('55555555-5555-4555-8555-555555555503', 'original', 'source', '1000000', 'video/mp4', '3000', '1920', '1080', '30'),
    ('55555555-5555-4555-8555-555555555503', 'review_copy', 'proxy.mp4', '800000', 'video/mp4', '3000', '1280', '720', '30'),
    ('55555555-5555-4555-8555-555555555503', 'thumbnail', 'thumb.jpg', '15000', 'image/jpeg', NULL, '640', '360', NULL)
) AS files(version_id, kind, file_name, size_bytes, mime_type, duration_ms, width, height, fps)
ON CONFLICT (version_id, kind) DO NOTHING;

UPDATE public.video_uploads
SET state = 'ready', progress_pct = 100, error = NULL
WHERE version_id IN (
  '55555555-5555-4555-8555-555555555501',
  '55555555-5555-4555-8555-555555555502',
  '55555555-5555-4555-8555-555555555503'
);

INSERT INTO public.subtitles (id, version_id, lang, storage_key, original_format, uploaded_by)
VALUES
  (
    '66666666-6666-4666-8666-666666666601',
    '55555555-5555-4555-8555-555555555501',
    'en',
    'projects/22222222-2222-4222-8222-222222222201/versions/55555555-5555-4555-8555-555555555501/subtitles/en.vtt',
    'vtt',
    '11111111-1111-4111-8111-111111111102'
  ),
  (
    '66666666-6666-4666-8666-666666666602',
    '55555555-5555-4555-8555-555555555502',
    'en',
    'projects/22222222-2222-4222-8222-222222222201/versions/55555555-5555-4555-8555-555555555502/subtitles/en.vtt',
    'srt',
    '11111111-1111-4111-8111-111111111102'
  ),
  (
    '66666666-6666-4666-8666-666666666603',
    '55555555-5555-4555-8555-555555555503',
    'en',
    'projects/22222222-2222-4222-8222-222222222201/versions/55555555-5555-4555-8555-555555555503/subtitles/en.vtt',
    'vtt',
    '11111111-1111-4111-8111-111111111102'
  )
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.comments (id, version_id, author_id, body, timestamp_ms)
VALUES
  (
    '77777777-7777-4777-8777-777777777701',
    '55555555-5555-4555-8555-555555555501',
    '11111111-1111-4111-8111-111111111103',
    'Tighten the open',
    1200
  ),
  (
    '77777777-7777-4777-8777-777777777702',
    '55555555-5555-4555-8555-555555555501',
    '11111111-1111-4111-8111-111111111103',
    'Good pace overall',
    NULL
  )
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.comment_replies (id, comment_id, author_id, body)
VALUES (
  '77777777-7777-4777-8777-777777777801',
  '77777777-7777-4777-8777-777777777701',
  '11111111-1111-4111-8111-111111111102',
  'I will trim two seconds'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.comment_status_changes (comment_id, status, changed_by)
SELECT id, 'open', author_id
FROM public.comments
WHERE id IN (
  '77777777-7777-4777-8777-777777777701',
  '77777777-7777-4777-8777-777777777702'
)
AND NOT EXISTS (
  SELECT 1 FROM public.comment_status_changes existing
  WHERE existing.comment_id = comments.id
);

INSERT INTO public.review_decisions (id, version_id, reviewer_id, decision, message)
VALUES
  (
    '88888888-8888-4888-8888-888888888802',
    '55555555-5555-4555-8555-555555555502',
    '11111111-1111-4111-8111-111111111103',
    'revisions',
    'The middle section drags'
  ),
  (
    '88888888-8888-4888-8888-888888888803',
    '55555555-5555-4555-8555-555555555503',
    '11111111-1111-4111-8111-111111111103',
    'approved',
    NULL
  )
ON CONFLICT (id) DO NOTHING;

COMMIT;
