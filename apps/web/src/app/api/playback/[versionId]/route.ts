import { uuidSchema } from '@relay/shared';
import { getVersionAccess, getVersionFile, requireMember, requireUser } from '../../../../lib/server/auth';
import { ApiError, json, throwDbError, withApi } from '../../../../lib/server/http';
import { isSafeStorageKey } from '../../../../lib/server/keys';
import { presignGet } from '../../../../lib/server/r2';
import { createAdminClient } from '../../../../lib/server/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = withApi(async (_request, context) => {
  const user = await requireUser();
  const { versionId: rawVersionId } = await context.params;
  const versionId = uuidSchema.parse(rawVersionId);
  const access = await getVersionAccess(versionId);
  if (!access) throw new ApiError(404, 'NOT_FOUND', 'Not found');
  const role = await requireMember(user.id, access.projectId, ['admin', 'editor', 'reviewer']);

  if (role === 'reviewer' && access.upload.state !== 'ready') {
    throw new ApiError(404, 'NOT_FOUND', 'Not found');
  }
  const reviewCopy = await getVersionFile(access.version.id, 'review_copy');
  const thumbnail = await getVersionFile(access.version.id, 'thumbnail');
  if (!reviewCopy || !isSafeStorageKey(reviewCopy.storage_key)) {
    throw new ApiError(409, 'CONFLICT', 'This version is not ready to play');
  }

  const admin = createAdminClient();
  const { data: tracks, error } = await admin
    .from('subtitles')
    .select('lang, storage_key')
    .eq('version_id', access.version.id);
  if (error) throwDbError(error);

  const subtitles = [];
  for (const track of tracks ?? []) {
    if (!isSafeStorageKey(track.storage_key)) continue;
    subtitles.push({ lang: track.lang, url: await presignGet(track.storage_key) });
  }

  return json(
    {
      proxyUrl: await presignGet(reviewCopy.storage_key),
      thumbUrl:
        thumbnail && isSafeStorageKey(thumbnail.storage_key) ? await presignGet(thumbnail.storage_key) : null,
      subtitles,
    },
    200,
    { 'cache-control': 'no-store' },
  );
});
