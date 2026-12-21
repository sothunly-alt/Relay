import { uuidSchema } from '@relay/shared';
import { getBatch, getVideo, requireMember, requireUser } from '../../../../lib/server/auth';
import { ApiError, json, throwDbError, withApi } from '../../../../lib/server/http';
import { createAdminClient } from '../../../../lib/server/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Soft delete: reviewers stop seeing the video; files and history stay.
export const DELETE = withApi(async (_request, context) => {
  const user = await requireUser();
  const videoId = uuidSchema.parse((await context.params).videoId);
  const video = await getVideo(videoId);
  const batch = video && !video.deleted_at ? await getBatch(video.batch_id) : null;
  if (!video || !batch) throw new ApiError(404, 'NOT_FOUND', 'Not found');
  await requireMember(user.id, batch.project_id, ['admin', 'editor']);

  const { error } = await createAdminClient().from('videos').update({ deleted_at: new Date().toISOString() }).eq('id', video.id);
  if (error) throwDbError(error);
  return json({ deleted: true });
});
