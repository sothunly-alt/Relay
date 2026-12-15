import { initUploadsSchema } from '@relay/shared';
import { getBatch, requireMember, requireUser } from '../../../../lib/server/auth';
import { json, throwDbError, withApi, ApiError } from '../../../../lib/server/http';
import { isVideoMimeType, masterStorageKey, uploadPartCount } from '../../../../lib/server/keys';
import { abortMultipartUpload, createMultipartUpload, presignUploadParts } from '../../../../lib/server/r2';
import { createAdminClient } from '../../../../lib/server/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = withApi(async (request) => {
  const user = await requireUser();
  const body = initUploadsSchema.parse(await request.json());
  const batch = await getBatch(body.batchId);
  if (!batch) throw new ApiError(404, 'NOT_FOUND', 'Not found');
  await requireMember(user.id, batch.project_id, ['admin', 'editor']);

  for (const file of body.files) {
    if (!isVideoMimeType(file.type)) {
      throw new ApiError(400, 'BAD_REQUEST', `Unsupported video type: ${file.type}`);
    }
  }

  const admin = createAdminClient();
  const { data: last, error: positionError } = await admin
    .from('videos')
    .select('position')
    .eq('batch_id', batch.id)
    .order('position', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (positionError) throwDbError(positionError);

  let position = (last?.position ?? 0) + 1;
  const created: { videoId: string; key: string; uploadId?: string }[] = [];

  try {
    const videos = [];
    for (const file of body.files) {
      const videoId = crypto.randomUUID();
      const versionId = crypto.randomUUID();
      const key = masterStorageKey(batch.project_id, versionId);
      created.push({ videoId, key });

      const { error: videoError } = await admin.from('videos').insert({
        id: videoId,
        batch_id: batch.id,
        title: file.name,
        position,
        created_by: user.id,
      });
      position += 1;
      if (videoError) throwDbError(videoError);

      const { error: versionError } = await admin.from('video_versions').insert({
        id: versionId,
        video_id: videoId,
        version_num: 1,
        uploaded_by: user.id,
      });
      if (versionError) throwDbError(versionError);

      const { error: uploadRowError } = await admin.from('video_uploads').insert({
        version_id: versionId,
        state: 'uploading',
        progress_pct: 0,
      });
      if (uploadRowError) throwDbError(uploadRowError);

      const { error: fileError } = await admin.from('video_files').insert({
        version_id: versionId,
        kind: 'original',
        storage_key: key,
        size_bytes: file.size,
        mime_type: file.type,
      });
      if (fileError) throwDbError(fileError);

      const uploadId = await createMultipartUpload(key, file.type);
      created[created.length - 1] = { videoId, key, uploadId };
      const { error: uploadError } = await admin
        .from('video_uploads')
        .update({ upload_id: uploadId })
        .eq('version_id', versionId);
      if (uploadError) throwDbError(uploadError);

      const partUrls = await presignUploadParts(key, uploadId, uploadPartCount(file.size));
      videos.push({ videoId, versionId, uploadId, partUrls });
    }
    return json({ videos });
  } catch (error) {
    await Promise.all(
      created.map(async (item) => {
        if (item.uploadId) {
          await abortMultipartUpload(item.key, item.uploadId).catch(() => undefined);
        }
        await admin.from('videos').delete().eq('id', item.videoId);
      }),
    );
    throw error;
  }
});
