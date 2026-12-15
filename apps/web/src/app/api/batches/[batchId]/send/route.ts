import { uuidSchema } from '@relay/shared';
import { getBatch, requireMember, requireUser } from '../../../../../lib/server/auth';
import { ApiError, json, throwDbError, withApi } from '../../../../../lib/server/http';
import { createAdminClient } from '../../../../../lib/server/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = withApi(async (_request, context) => {
  const user = await requireUser();
  const { batchId: rawBatchId } = await context.params;
  const batchId = uuidSchema.parse(rawBatchId);
  const batch = await getBatch(batchId);
  if (!batch) throw new ApiError(404, 'NOT_FOUND', 'Not found');
  await requireMember(user.id, batch.project_id, ['admin', 'editor']);

  const admin = createAdminClient();
  const { data, error } = await admin.rpc('send_batch_for_review', { p_batch_id: batch.id });
  if (error || !data) throwDbError(error ?? { message: 'Batch was not sent' });
  return json({ batchId: data.id, sentForReviewAt: data.sent_for_review_at });
});
