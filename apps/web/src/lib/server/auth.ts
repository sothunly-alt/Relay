import 'server-only';
import { createClient, type User } from '@supabase/supabase-js';
import { headers } from 'next/headers';
import { MEMBER_ROLES, type Database, type FileKind, type MemberRole } from '@relay/shared';
import { ApiError, throwDbError } from './http';
import { getServerEnv } from './env';
import { createAdminClient, createUserClient } from './supabase';

export async function requireUser(): Promise<User> {
  const headerStore = await headers();
  const authorization = headerStore.get('authorization');
  if (authorization?.toLowerCase().startsWith('bearer ')) {
    const token = authorization.slice(7).trim();
    const env = getServerEnv();
    const client = createClient<Database>(env.supabaseUrl, env.supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await client.auth.getUser(token);
    if (error || !data.user) throw new ApiError(401, 'UNAUTHORIZED', 'Sign in required');
    return data.user;
  }

  const supabase = await createUserClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new ApiError(401, 'UNAUTHORIZED', 'Sign in required');
  return data.user;
}

export async function requireMember(
  userId: string,
  projectId: string,
  roles: readonly MemberRole[],
): Promise<MemberRole> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from('user_roles')
    .select('role_id')
    .eq('project_id', projectId)
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throwDbError(error);
  if (!data) throw new ApiError(404, 'NOT_FOUND', 'Not found');

  const { data: role, error: roleError } = await admin
    .from('roles')
    .select('name')
    .eq('id', data.role_id)
    .maybeSingle();
  if (roleError) throwDbError(roleError);
  if (!role || !(MEMBER_ROLES as readonly string[]).includes(role.name)) {
    throw new ApiError(403, 'FORBIDDEN', 'Your role cannot do that');
  }
  const name = role.name as MemberRole;
  if (!roles.includes(name)) throw new ApiError(403, 'FORBIDDEN', 'Your role cannot do that');
  return name;
}

export async function getBatch(batchId: string) {
  const admin = createAdminClient();
  const { data, error } = await admin.from('review_batches').select('*').eq('id', batchId).maybeSingle();
  if (error) throwDbError(error);
  if (!data || data.deleted_at) return null;
  return data;
}

export async function getVersionAccess(versionId: string) {
  const admin = createAdminClient();
  const { data: version, error } = await admin.from('video_versions').select('*').eq('id', versionId).maybeSingle();
  if (error) throwDbError(error);
  if (!version) return null;

  const { data: video, error: videoError } = await admin.from('videos').select('*').eq('id', version.video_id).maybeSingle();
  if (videoError) throwDbError(videoError);
  if (!video || video.deleted_at) return null;

  const { data: batch, error: batchError } = await admin
    .from('review_batches')
    .select('*')
    .eq('id', video.batch_id)
    .maybeSingle();
  if (batchError) throwDbError(batchError);
  if (!batch || batch.deleted_at) return null;

  const { data: upload, error: uploadError } = await admin
    .from('video_uploads')
    .select('*')
    .eq('version_id', version.id)
    .maybeSingle();
  if (uploadError) throwDbError(uploadError);
  if (!upload) return null;

  return { version, video, batch, upload, projectId: batch.project_id };
}

export async function getVersionFile(versionId: string, kind: FileKind) {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from('video_files')
    .select('*')
    .eq('version_id', versionId)
    .eq('kind', kind)
    .maybeSingle();
  if (error) throwDbError(error);
  return data;
}

export async function getVideo(videoId: string) {
  const admin = createAdminClient();
  const { data, error } = await admin.from('videos').select('*').eq('id', videoId).maybeSingle();
  if (error) throwDbError(error);
  return data;
}

export async function getComment(commentId: string) {
  const admin = createAdminClient();
  const { data, error } = await admin.from('comments').select('*').eq('id', commentId).maybeSingle();
  if (error) throwDbError(error);
  return data;
}
