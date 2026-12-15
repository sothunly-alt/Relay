-- RLS for the 15 Dec 2026 schema.
-- Editors and admins see every non-deleted row in their projects.
-- Reviewers see a batch only after it is sent for review.
-- Signed-in users can read, never write. Jobs, deliveries, and converter status
-- are visible to project admins. Everyone else's writes go through the API.

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC;
GRANT USAGE ON SCHEMA private TO authenticated, service_role;

CREATE OR REPLACE FUNCTION private.is_project_member(p_project_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    WHERE ur.project_id = p_project_id
      AND ur.user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION private.has_project_role(p_project_id uuid, p_roles text[])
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
    WHERE ur.project_id = p_project_id
      AND ur.user_id = auth.uid()
      AND r.name = ANY (p_roles)
  );
$$;

CREATE OR REPLACE FUNCTION private.is_admin()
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
    WHERE ur.user_id = auth.uid()
      AND r.name = 'admin'
  );
$$;

CREATE OR REPLACE FUNCTION private.shares_project_with(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles mine
    JOIN public.user_roles theirs ON theirs.project_id = mine.project_id
    WHERE mine.user_id = auth.uid()
      AND theirs.user_id = p_user_id
  );
$$;

CREATE OR REPLACE FUNCTION private.can_see_batch(p_batch_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.review_batches b
    WHERE b.id = p_batch_id
      AND b.deleted_at IS NULL
      AND private.is_project_member(b.project_id)
      AND (
        private.has_project_role(b.project_id, ARRAY['admin', 'editor'])
        OR b.sent_for_review_at IS NOT NULL
      )
  );
$$;

CREATE OR REPLACE FUNCTION private.can_see_video(p_video_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.videos v
    WHERE v.id = p_video_id
      AND v.deleted_at IS NULL
      AND private.can_see_batch(v.batch_id)
  );
$$;

CREATE OR REPLACE FUNCTION private.can_see_version(p_version_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.video_versions vv
    WHERE vv.id = p_version_id
      AND private.can_see_video(vv.video_id)
  );
$$;

CREATE OR REPLACE FUNCTION private.can_see_comment(p_comment_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.comments c
    WHERE c.id = p_comment_id
      AND private.can_see_version(c.version_id)
  );
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA private FROM PUBLIC;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA private TO authenticated, service_role;

-- ============================================================================
-- Privileges: authenticated can select. Policies decide which rows.
-- ============================================================================

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;

GRANT SELECT ON
  public.users,
  public.roles,
  public.user_roles,
  public.projects,
  public.project_telegram_settings,
  public.review_batches,
  public.videos,
  public.video_versions,
  public.video_uploads,
  public.video_files,
  public.subtitles,
  public.comments,
  public.comment_replies,
  public.comment_status_changes,
  public.review_decisions,
  public.notification_types,
  public.notification_preferences,
  public.notifications,
  public.notification_deliveries,
  public.processing_jobs,
  public.converter_status
TO authenticated;

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_telegram_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.review_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.videos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.video_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.video_uploads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.video_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subtitles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.comment_replies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.comment_status_changes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.review_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.processing_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.converter_status ENABLE ROW LEVEL SECURITY;

CREATE POLICY users_select_same_project ON public.users
  FOR SELECT TO authenticated
  USING (id = auth.uid() OR private.shares_project_with(id));

CREATE POLICY roles_select ON public.roles
  FOR SELECT TO authenticated
  USING (true);

CREATE POLICY user_roles_select_project ON public.user_roles
  FOR SELECT TO authenticated
  USING (private.is_project_member(project_id));

CREATE POLICY projects_select_member ON public.projects
  FOR SELECT TO authenticated
  USING (private.is_project_member(id));

CREATE POLICY project_telegram_settings_select_admin ON public.project_telegram_settings
  FOR SELECT TO authenticated
  USING (private.has_project_role(project_id, ARRAY['admin']));

CREATE POLICY review_batches_select_visible ON public.review_batches
  FOR SELECT TO authenticated
  USING (private.can_see_batch(id));

CREATE POLICY videos_select_visible ON public.videos
  FOR SELECT TO authenticated
  USING (private.can_see_video(id));

CREATE POLICY video_versions_select_visible ON public.video_versions
  FOR SELECT TO authenticated
  USING (private.can_see_version(id));

CREATE POLICY video_uploads_select_visible ON public.video_uploads
  FOR SELECT TO authenticated
  USING (private.can_see_version(version_id));

CREATE POLICY video_files_select_visible ON public.video_files
  FOR SELECT TO authenticated
  USING (private.can_see_version(version_id));

CREATE POLICY subtitles_select_visible ON public.subtitles
  FOR SELECT TO authenticated
  USING (private.can_see_version(version_id));

CREATE POLICY comments_select_visible ON public.comments
  FOR SELECT TO authenticated
  USING (private.can_see_version(version_id));

CREATE POLICY comment_replies_select_visible ON public.comment_replies
  FOR SELECT TO authenticated
  USING (private.can_see_comment(comment_id));

CREATE POLICY comment_status_changes_select_visible ON public.comment_status_changes
  FOR SELECT TO authenticated
  USING (private.can_see_comment(comment_id));

CREATE POLICY review_decisions_select_visible ON public.review_decisions
  FOR SELECT TO authenticated
  USING (private.can_see_version(version_id));

CREATE POLICY notification_types_select ON public.notification_types
  FOR SELECT TO authenticated
  USING (true);

CREATE POLICY notification_preferences_select_admin ON public.notification_preferences
  FOR SELECT TO authenticated
  USING (private.has_project_role(project_id, ARRAY['admin']));

CREATE POLICY notifications_select_admin ON public.notifications
  FOR SELECT TO authenticated
  USING (private.has_project_role(project_id, ARRAY['admin']));

CREATE POLICY notification_deliveries_select_admin ON public.notification_deliveries
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.notifications n
      WHERE n.id = notification_id
        AND private.has_project_role(n.project_id, ARRAY['admin'])
    )
  );

CREATE POLICY processing_jobs_select_admin ON public.processing_jobs
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.video_versions vv
      JOIN public.videos v ON v.id = vv.video_id
      JOIN public.review_batches b ON b.id = v.batch_id
      WHERE vv.id = version_id
        AND private.has_project_role(b.project_id, ARRAY['admin'])
    )
  );

CREATE POLICY converter_status_select_admin ON public.converter_status
  FOR SELECT TO authenticated
  USING (private.is_admin());
