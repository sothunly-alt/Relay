import { MEMBER_ROLES, updateMemberSchema, uuidSchema, type MemberRole } from '@relay/shared';
import { requireMember, requireUser } from '../../../../../../lib/server/auth';
import { ApiError, json, throwDbError, withApi } from '../../../../../../lib/server/http';
import { createAdminClient } from '../../../../../../lib/server/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Context = { params: Promise<Record<string, string | string[] | undefined>> };

// The caller must be an admin; the target must be in this project (404 otherwise).
async function load(context: Context) {
  const user = await requireUser();
  const params = await context.params;
  const projectId = uuidSchema.parse(params.projectId);
  const userId = uuidSchema.parse(params.userId);
  await requireMember(user.id, projectId, ['admin']);
  const role = await requireMember(userId, projectId, MEMBER_ROLES);
  return { projectId, userId, role };
}

async function roleId(name: MemberRole): Promise<string> {
  const { data, error } = await createAdminClient().from('roles').select('id').eq('name', name).single();
  if (error) throwDbError(error);
  return data.id;
}

async function admins(projectId: string, adminRole: string): Promise<number> {
  const { data, error } = await createAdminClient().from('user_roles').select('user_id').eq('project_id', projectId).eq('role_id', adminRole);
  if (error) throwDbError(error);
  return data.length;
}

// Takes admin rights away, unless that would leave the project without an admin.
// Checked again afterwards and put back, in case two admins remove each other at the same moment.
async function dropAdmin(projectId: string, change: () => Promise<void>, undo: () => Promise<void>): Promise<void> {
  const adminRole = await roleId('admin');
  const refuse = () => new ApiError(409, 'CONFLICT', 'This is the only admin. Make someone else an admin first.');
  if ((await admins(projectId, adminRole)) <= 1) throw refuse();
  await change();
  if ((await admins(projectId, adminRole)) === 0) {
    await undo();
    throw refuse();
  }
}

// An admin changes a member's role, or their Telegram username for @mentions in the project's group.
export const PATCH = withApi(async (request, context) => {
  const { projectId, userId, role } = await load(context);
  const body = updateMemberSchema.parse(await request.json());
  const admin = createAdminClient();

  if (body.role && body.role !== role) {
    const setRole = async (name: MemberRole) => {
      const { error } = await admin
        .from('user_roles')
        .update({ role_id: await roleId(name) })
        .eq('project_id', projectId)
        .eq('user_id', userId);
      if (error) throwDbError(error);
    };
    const next = body.role;
    if (role === 'admin') await dropAdmin(projectId, () => setRole(next), () => setRole('admin'));
    else await setRole(next);
  }

  if (body.telegramUsername !== undefined) {
    const { error } = await admin.from('users').update({ telegram_username: body.telegramUsername || null }).eq('id', userId);
    if (error) throwDbError(error);
  }
  return json({ role: body.role ?? role, ...(body.telegramUsername === undefined ? {} : { telegramUsername: body.telegramUsername || null }) });
});

// Removes a member from the project. Their account, notes, replies and uploads stay.
export const DELETE = withApi(async (_request, context) => {
  const { projectId, userId, role } = await load(context);
  const admin = createAdminClient();
  const remove = async () => {
    const { error } = await admin.from('user_roles').delete().eq('project_id', projectId).eq('user_id', userId);
    if (error) throwDbError(error);
  };
  const putBack = async () => {
    const { error } = await admin.from('user_roles').insert({ project_id: projectId, user_id: userId, role_id: await roleId(role) });
    if (error) throwDbError(error);
  };
  if (role === 'admin') await dropAdmin(projectId, remove, putBack);
  else await remove();
  return json({ removed: true });
});
