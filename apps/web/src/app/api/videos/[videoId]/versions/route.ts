import { newVersionSchema, uuidSchema, type CommentStatus } from '@relay/shared';
import { getBatch, getVideo, requireMember, requireUser } from '../../../../../lib/server/auth';
import { ApiError, json, throwDbError, withApi } from '../../../../../lib/server/http';
import { isVideoMimeType, masterStorageKey, uploadPartCount } from '../../../../../lib/server/keys';
import { abortMultipartUpload, createMultipartUpload, presignUploadParts } from '../../../../../lib/server/r2';
import { createAdminClient } from '../../../../../lib/server/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Starts the upload of the next version of a video. Notes that aren't resolved yet
// (open or fixed) are carried over with their status, so reviewers can check them.
export const POST = withApi(async (request, context) => {
  const user = await requireUser();
  const videoId = uuidSchema.parse((await context.params).videoId);
  const body = newVersionSchema.parse(await request.json());
  if (!isVideoMimeType(body.file.type)) throw new ApiError(400, 'BAD_REQUEST', `Unsupported video type: ${body.file.type}`);

  const video = await getVideo(videoId);
  const batch = video && !video.deleted_at ? await getBatch(video.batch_id) : null;
  if (!video || !batch) throw new ApiError(404, 'NOT_FOUND', 'Not found');
  await requireMember(user.id, batch.project_id, ['admin', 'editor']);

  const admin = createAdminClient();
  const { data: current, error: currentError } = await admin
    .from('video_versions')
    .select('id, version_num')
    .eq('video_id', video.id)
    .order('version_num', { ascending: false })
    .limit(1)
    .single();
  if (currentError) throwDbError(currentError);

  const versionId = crypto.randomUUID();
  const key = masterStorageKey(batch.project_id, versionId);
  let uploadId: string | undefined;
  let created = false;

  try {
    // The unique (video_id, version_num) constraint stops two uploads racing to the same number.
    const { error: versionError } = await admin.from('video_versions').insert({
      id: versionId,
      video_id: video.id,
      version_num: current.version_num + 1,
      uploaded_by: user.id,
      note_to_reviewer: body.note ?? null,
    });
    if (versionError) throwDbError(versionError);
    created = true;

    const { error: uploadRowError } = await admin.from('video_uploads').insert({ version_id: versionId, state: 'uploading', progress_pct: 0 });
    if (uploadRowError) throwDbError(uploadRowError);

    const { error: fileError } = await admin.from('video_files').insert({
      version_id: versionId,
      kind: 'original',
      storage_key: key,
      size_bytes: body.file.size,
      mime_type: body.file.type,
    });
    if (fileError) throwDbError(fileError);

    await carryUnresolvedNotes(current.id, versionId, user.id);

    uploadId = await createMultipartUpload(key, body.file.type);
    const { error: uploadError } = await admin.from('video_uploads').update({ upload_id: uploadId }).eq('version_id', versionId);
    if (uploadError) throwDbError(uploadError);

    // Back in the reviewers' queue; they can watch it once the review copy is ready.
    const { error: statusError } = await admin.from('videos').update({ status: 'pending' }).eq('id', video.id);
    if (statusError) throwDbError(statusError);

    const partUrls = await presignUploadParts(key, uploadId, uploadPartCount(body.file.size));
    return json({ videoId: video.id, versionId, uploadId, partUrls });
  } catch (error) {
    if (uploadId) await abortMultipartUpload(key, uploadId).catch(() => undefined);
    // Deleting the version cascades to its upload, file and carried notes.
    if (created) await admin.from('video_versions').delete().eq('id', versionId);
    throw error;
  }
});

async function carryUnresolvedNotes(fromVersionId: string, toVersionId: string, userId: string) {
  const admin = createAdminClient();
  const { data, error } = await admin.from('comments').select('id, author_id, body, timestamp_ms').eq('version_id', fromVersionId);
  if (error) throwDbError(error);
  if (!data?.length) return;

  const { data: changes, error: changesError } = await admin
    .from('comment_status_changes')
    .select('comment_id, status')
    .in('comment_id', data.map((c) => c.id))
    .order('changed_at', { ascending: false });
  if (changesError) throwDbError(changesError);
  const latest = new Map<string, CommentStatus>();
  for (const s of changes ?? []) if (!latest.has(s.comment_id)) latest.set(s.comment_id, s.status);

  const unresolved = data.filter((c) => latest.get(c.id) !== 'resolved');
  if (unresolved.length === 0) return;

  const { data: carried, error: insertError } = await admin
    .from('comments')
    .insert(unresolved.map((c) => ({ version_id: toVersionId, author_id: c.author_id, body: c.body, timestamp_ms: c.timestamp_ms, carried_from_id: c.id })))
    .select('id, carried_from_id');
  if (insertError) throwDbError(insertError);

  const { error: statusError } = await admin
    .from('comment_status_changes')
    .insert((carried ?? []).map((c) => ({ comment_id: c.id, status: latest.get(c.carried_from_id ?? '') ?? ('open' as const), changed_by: userId })));
  if (statusError) throwDbError(statusError);
}
