import 'server-only';
import { throwDbError } from './http';
import { createAdminClient } from './supabase';

export async function enqueueTranscode(versionId: string): Promise<void> {
  const admin = createAdminClient();
  const { error } = await admin.rpc('enqueue_transcode_job', { p_version_id: versionId });
  if (error) throwDbError(error);
}
