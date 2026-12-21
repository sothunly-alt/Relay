-- Project creation and invites. Runs last so its project does not change other tests' counts.
-- `npm run db:test` runs this and rolls back.

DO $$
DECLARE
  v_result jsonb;
  v_project_id uuid;
  v_token text;
  v_count integer;
  v_denied boolean;
  v_message text;
BEGIN
  v_result := public.create_project(
    '11111111-1111-4111-8111-111111111101',
    '  Invite Project  ',
    '#7C5CE0',
    'reviewer',
    ARRAY[' Reviewer@Relay.local ', 'new-person@relay.local', 'new-person@relay.local']
  );
  v_project_id := (v_result ->> 'projectId')::uuid;
  v_token := v_result ->> 'inviteToken';

  SELECT count(*) INTO v_count FROM public.projects
  WHERE id = v_project_id AND name = 'Invite Project' AND color = '#7C5CE0';
  IF v_count <> 1 THEN RAISE EXCEPTION '[projects] name or colour was not saved'; END IF;
  IF v_token !~ '^[0-9a-f]{24}$' THEN RAISE EXCEPTION '[invites] bad token %', v_token; END IF;

  IF NOT public.member_has_role('11111111-1111-4111-8111-111111111101', v_project_id, ARRAY['admin']) THEN
    RAISE EXCEPTION '[projects] creator is not admin';
  END IF;
  IF NOT public.member_has_role('11111111-1111-4111-8111-111111111103', v_project_id, ARRAY['reviewer']) THEN
    RAISE EXCEPTION '[invites] existing user was not added right away';
  END IF;

  SELECT count(*) INTO v_count FROM public.project_invites
  WHERE project_id = v_project_id AND email = 'new-person@relay.local' AND token IS NULL;
  IF v_count <> 1 THEN RAISE EXCEPTION '[invites] expected 1 pending email invite, got %', v_count; END IF;
  SELECT count(*) INTO v_count FROM public.project_invites
  WHERE project_id = v_project_id AND email = 'reviewer@relay.local';
  IF v_count <> 0 THEN RAISE EXCEPTION '[invites] existing user also got a pending invite'; END IF;

  IF public.accept_invite(v_token, '11111111-1111-4111-8111-111111111104') <> v_project_id THEN
    RAISE EXCEPTION '[invites] accept_invite returned the wrong project';
  END IF;
  PERFORM public.accept_invite(v_token, '11111111-1111-4111-8111-111111111104');
  SELECT count(*) INTO v_count FROM public.user_roles ur
  JOIN public.roles r ON r.id = ur.role_id
  WHERE ur.project_id = v_project_id
    AND ur.user_id = '11111111-1111-4111-8111-111111111104'
    AND r.name = 'reviewer';
  IF v_count <> 1 THEN RAISE EXCEPTION '[invites] expected 104 once as reviewer, got %', v_count; END IF;

  v_denied := false;
  BEGIN
    PERFORM public.accept_invite('000000000000000000000000', '11111111-1111-4111-8111-111111111104');
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    v_denied := v_message = 'This invite link expired or does not exist';
  END;
  IF NOT v_denied THEN RAISE EXCEPTION '[invites] unknown token was accepted'; END IF;

  v_denied := false;
  BEGIN
    PERFORM public.create_project('11111111-1111-4111-8111-111111111101', 'Bad', '#2F6FEB', 'admin', ARRAY[]::text[]);
  EXCEPTION WHEN raise_exception THEN
    v_denied := true;
  END;
  IF NOT v_denied THEN RAISE EXCEPTION '[invites] admin invite role was accepted'; END IF;

  INSERT INTO auth.users (
    instance_id, id, aud, role, email, email_confirmed_at,
    confirmation_token, recovery_token, email_change_token_new, email_change,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  )
  VALUES (
    '00000000-0000-0000-0000-000000000000',
    '11111111-1111-4111-8111-111111111198',
    'authenticated', 'authenticated', 'new-person@relay.local', now(),
    '', '', '', '',
    '{}'::jsonb, '{"full_name":"New Person","telegram_username":"@new_person"}'::jsonb, now(), now()
  );

  IF NOT public.member_has_role('11111111-1111-4111-8111-111111111198', v_project_id, ARRAY['reviewer']) THEN
    RAISE EXCEPTION '[invites] confirmed sign-up did not join the project';
  END IF;
  SELECT count(*) INTO v_count FROM public.project_invites
  WHERE project_id = v_project_id AND email = 'new-person@relay.local';
  IF v_count <> 0 THEN RAISE EXCEPTION '[invites] used email invite was not deleted'; END IF;
  SELECT count(*) INTO v_count FROM public.users
  WHERE id = '11111111-1111-4111-8111-111111111198' AND telegram_username = 'new_person';
  IF v_count <> 1 THEN RAISE EXCEPTION '[users] telegram_username was not saved without @'; END IF;

  RAISE NOTICE 'PASS: project invites';
END $$;
