import { createBatchSchema } from '@relay/shared';
import { requireMember, requireUser } from '../../../lib/server/auth';
import { json, throwDbError, withApi } from '../../../lib/server/http';
import { createAdminClient } from '../../../lib/server/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = withApi(async (request) => {
  const user = await requireUser();
  const body = createBatchSchema.parse(await request.json());
  await requireMember(user.id, body.projectId, ['admin', 'editor']);

  const admin = createAdminClient();
  const { data, error } = await admin
    .from('review_batches')
    .insert({ project_id: body.projectId, title: body.title, created_by: user.id })
    .select('id')
    .single();
  if (error) throwDbError(error);
  return json({ batchId: data.id });
});
