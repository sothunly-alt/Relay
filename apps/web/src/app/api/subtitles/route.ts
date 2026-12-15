import { subtitleFieldsSchema, subtitleFormatFromName, subtitleStorageKey, toWebVtt } from '@relay/shared';
import { getVersionAccess, requireMember, requireUser } from '../../../lib/server/auth';
import { ApiError, json, throwDbError, withApi } from '../../../lib/server/http';
import { putObject } from '../../../lib/server/r2';
import { createAdminClient } from '../../../lib/server/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_SUBTITLE_BYTES = 1_000_000;
const MAX_FORM_BYTES = MAX_SUBTITLE_BYTES + 64_000;

export const POST = withApi(async (request) => {
  const user = await requireUser();
  if (Number(request.headers.get('content-length')) > MAX_FORM_BYTES) {
    throw new ApiError(413, 'BAD_REQUEST', 'Subtitle file must be under 1 MB');
  }
  const form = await request.formData();
  const parsed = subtitleFieldsSchema.parse({
    versionId: form.get('versionId'),
    lang: form.get('lang'),
  });
  const file = form.get('file');
  if (!(file instanceof File)) throw new ApiError(400, 'BAD_REQUEST', 'Subtitle file is required');
  if (file.size <= 0 || file.size > MAX_SUBTITLE_BYTES) {
    throw new ApiError(400, 'BAD_REQUEST', 'Subtitle file must be under 1 MB');
  }
  const format = subtitleFormatFromName(file.name);
  if (!format) throw new ApiError(400, 'BAD_REQUEST', 'Subtitle file must be .vtt or .srt');

  const access = await getVersionAccess(parsed.versionId);
  if (!access) throw new ApiError(404, 'NOT_FOUND', 'Not found');
  await requireMember(user.id, access.projectId, ['admin', 'editor']);

  let vtt: string;
  try {
    vtt = toWebVtt(await file.text(), format);
  } catch {
    throw new ApiError(400, 'BAD_REQUEST', 'Subtitle file could not be read');
  }

  const storageKey = subtitleStorageKey(access.projectId, access.version.id, parsed.lang);
  await putObject(storageKey, new TextEncoder().encode(vtt), 'text/vtt; charset=utf-8');

  const admin = createAdminClient();
  const { data, error } = await admin
    .from('subtitles')
    .upsert(
      {
        version_id: access.version.id,
        lang: parsed.lang,
        storage_key: storageKey,
        original_format: format,
        uploaded_by: user.id,
      },
      { onConflict: 'version_id,lang' },
    )
    .select('*')
    .single();
  if (error) throwDbError(error);
  return json(data);
});
