-- The API upserts with onConflict 'project_id,email', which cannot target a partial index (42P10).
-- NULL emails (link invites) stay distinct in a plain unique index, so the rule is unchanged.
-- Skip when the constraint is already present, including when it was created outside this migration.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'project_invites_project_email_unique'
      AND conrelid = 'public.project_invites'::regclass
  ) THEN
    DROP INDEX IF EXISTS public.project_invites_project_email_unique;
    ALTER TABLE public.project_invites
      ADD CONSTRAINT project_invites_project_email_unique UNIQUE (project_id, email);
  END IF;
END $$;
