import { acceptInviteSchema } from '@relay/shared';
import { ApiError, json, throwDbError, withApi } from '../../../../lib/server/http';
import { createAdminClient } from '../../../../lib/server/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const initials = (name: string | null) =>
  (name ?? '')
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');

// Public on purpose: the link token is the secret. Shows only what the invite card needs, so
// someone opening the link (signed in or not) can see what they're joining before they do.
export const GET = withApi(async (request) => {
  const { token } = acceptInviteSchema.parse({ token: new URL(request.url).searchParams.get('token') });

  const admin = createAdminClient();
  const { data: invite, error } = await admin
    .from('project_invites')
    .select('project_id, role_id, created_by, expires_at')
    .eq('token', token)
    .gt('expires_at', new Date().toISOString())
    .maybeSingle();
  if (error) throwDbError(error);
  if (!invite) throw new ApiError(404, 'NOT_FOUND', 'This invite link expired or does not exist');

  const [project, role, inviter, members] = await Promise.all([
    admin.from('projects').select('name, color').eq('id', invite.project_id).single(),
    admin.from('roles').select('name').eq('id', invite.role_id).single(),
    invite.created_by ? admin.from('users').select('full_name').eq('id', invite.created_by).maybeSingle() : null,
    admin.from('user_roles').select('users(full_name)', { count: 'exact' }).eq('project_id', invite.project_id).limit(4),
  ]);
  if (project.error) throwDbError(project.error);
  if (role.error) throwDbError(role.error);
  if (role.data.name === 'admin') throw new ApiError(404, 'NOT_FOUND', 'This invite link expired or does not exist');

  const names = (members.data ?? []) as unknown as { users: { full_name: string | null } | null }[];
  return json({
    project: project.data.name,
    color: project.data.color,
    role: role.data.name,
    inviter: inviter?.data?.full_name?.split(/\s+/)[0] ?? null,
    members: members.count ?? names.length,
    initials: names.map((m) => initials(m.users?.full_name ?? null)).filter(Boolean),
    expiresAt: invite.expires_at,
  });
});
