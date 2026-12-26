import { randomBytes } from 'node:crypto';
import { LINK_ROLES, createInviteSchema, resetInviteLinkSchema, uuidSchema } from '@relay/shared';
import { requireMember, requireUser } from '../../../../../lib/server/auth';
import { ApiError, json, throwDbError, withApi } from '../../../../../lib/server/http';
import { createAdminClient } from '../../../../../lib/server/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type InviteRow = { id: string; token: string | null; email: string | null; created_at: string; roles: { name: string } | null };

// The project's link per shareable role (one is made when none is live) and its pending email invites.
export const GET = withApi(async (_request, context) => {
  const user = await requireUser();
  const projectId = uuidSchema.parse((await context.params).projectId);
  await requireMember(user.id, projectId, ['admin']);

  const admin = createAdminClient();
  const load = async () => {
    const { data, error } = await admin
      .from('project_invites')
      .select('id, token, email, created_at, roles(name)')
      .eq('project_id', projectId)
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false });
    if (error) throwDbError(error);
    return data as unknown as InviteRow[];
  };

  let invites = await load();
  const missing = LINK_ROLES.filter((r) => !invites.some((i) => i.token && i.roles?.name === r));
  if (missing.length) {
    const { data: roles, error } = await admin.from('roles').select('id, name').in('name', missing);
    if (error) throwDbError(error);
    const { error: insertError } = await admin.from('project_invites').insert(
      roles.map((r) => ({ project_id: projectId, role_id: r.id, token: randomBytes(12).toString('hex'), created_by: user.id })),
    );
    if (insertError) throwDbError(insertError);
    invites = await load();
  }

  const link = (role: string) => invites.find((i) => i.token && i.roles?.name === role)?.token ?? null;
  return json({
    links: { reviewer: link('reviewer'), editor: link('editor') },
    pending: invites
      .filter((i) => i.email)
      .map((i) => ({ id: i.id, email: i.email, role: i.roles?.name, createdAt: i.created_at })),
  });
});

// A confirmed account joins now; anyone else joins when they confirm their email (handle_email_confirmed).
export const POST = withApi(async (request, context) => {
  const user = await requireUser();
  const projectId = uuidSchema.parse((await context.params).projectId);
  await requireMember(user.id, projectId, ['admin']);
  const body = createInviteSchema.parse(await request.json());

  const admin = createAdminClient();
  const { data: role, error: roleError } = await admin.from('roles').select('id').eq('name', body.role).single();
  if (roleError) throwDbError(roleError);

  const { data: existing, error: userError } = await admin.from('users').select('id').eq('email', body.email).maybeSingle();
  if (userError) throwDbError(userError);
  if (existing) {
    const { data: authUser } = await admin.auth.admin.getUserById(existing.id);
    if (authUser.user?.email_confirmed_at) {
      const { error } = await admin
        .from('user_roles')
        .upsert({ user_id: existing.id, project_id: projectId, role_id: role.id }, { onConflict: 'user_id,project_id', ignoreDuplicates: true });
      if (error) throwDbError(error);
      return json({ joined: true }, 201);
    }
  }

  const { error } = await admin
    .from('project_invites')
    .upsert(
      { project_id: projectId, role_id: role.id, email: body.email, created_by: user.id },
      { onConflict: 'project_id,email', ignoreDuplicates: true },
    );
  if (error) throwDbError(error);

  // The invite row is already saved. A mail failure must not be reported as a database error.
  // An unconfirmed account joins through handle_email_confirmed when the address is confirmed.
  if (!existing) {
    const { error: mailError } = await admin.auth.admin.inviteUserByEmail(body.email);
    if (mailError) throw new ApiError(502, 'INTERNAL_ERROR', inviteMailMessage(mailError.code));
  }
  return json({ joined: false }, 201);
});

// "Reset link": the old link stops working. The next GET makes a new one.
export const DELETE = withApi(async (request, context) => {
  const user = await requireUser();
  const projectId = uuidSchema.parse((await context.params).projectId);
  await requireMember(user.id, projectId, ['admin']);
  const { role: name } = resetInviteLinkSchema.parse(await request.json());

  const admin = createAdminClient();
  const { data: role, error: roleError } = await admin.from('roles').select('id').eq('name', name).single();
  if (roleError) throwDbError(roleError);
  const { error } = await admin.from('project_invites').delete().eq('project_id', projectId).eq('role_id', role.id).not('token', 'is', null);
  if (error) throwDbError(error);
  return json({ reset: true });
});

function inviteMailMessage(code: string | undefined): string {
  if (code === 'email_address_not_authorized') {
    return 'The invite is saved, but Supabase did not send the email. The built-in sender only mails addresses on the Supabase team.';
  }
  if (code === 'over_email_send_rate_limit') {
    return 'The invite is saved, but Supabase blocked the email. The built-in sender allows 2 emails per hour.';
  }
  return 'The invite is saved, but the email was not sent.';
}
