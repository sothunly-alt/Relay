import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isSafeStorageKey, proxyStorageKey, thumbStorageKey, type ProcessingJobRow } from '@relay/shared';
import { createProviders } from './providers/external-fallback.js';
import type { TranscodeResult } from './providers/interface.js';
import { downloadObject, uploadFile } from './r2.js';
import { createAdmin } from './supabase.js';

export async function processJob(job: ProcessingJobRow): Promise<void> {
  const admin = createAdmin();
  const { error: heartbeatError } = await admin.rpc('touch_converter', {
    p_converter_id: job.locked_by ?? 'ffmpeg',
    p_current_job_id: job.id,
  });
  if (heartbeatError) console.error('converter heartbeat failed', heartbeatError.message);

  const source = await loadSource(job.version_id);
  if (!source) {
    await failJob(job, 'Version or storage key is missing');
    return;
  }

  let directory: string | undefined;
  try {
    const workRoot = process.env.TRANSCODE_TMP_DIR || tmpdir();
    await mkdir(workRoot, { recursive: true });
    directory = await mkdtemp(join(workRoot, 'relay-'));
    const sourcePath = join(directory, 'source');
    const proxyPath = join(directory, 'proxy.mp4');
    const thumbPath = join(directory, 'thumb.jpg');

    await admin.from('video_uploads').update({ progress_pct: 10, state: 'processing' }).eq('version_id', source.versionId);
    await downloadObject(source.storageKey, sourcePath);
    const outcome = await transcodeWithFallback({ sourcePath, proxyPath, thumbPath });
    const proxyKey = proxyStorageKey(source.projectId, source.versionId);
    const thumbKey = outcome.result.hasThumb ? thumbStorageKey(source.projectId, source.versionId) : null;
    await uploadFile(proxyKey, proxyPath, 'video/mp4');
    if (thumbKey) await uploadFile(thumbKey, thumbPath, 'image/jpeg');

    const { error: originalError } = await admin
      .from('video_files')
      .update({
        duration_ms: outcome.result.durationMs,
        width: outcome.result.width,
        height: outcome.result.height,
        fps: outcome.result.fps,
      })
      .eq('version_id', source.versionId)
      .eq('kind', 'original');
    if (originalError) throw new Error(originalError.message);

    const { error: copyError } = await admin.from('video_files').upsert(
      {
        version_id: source.versionId,
        kind: 'review_copy',
        storage_key: proxyKey,
        size_bytes: outcome.result.proxySizeBytes,
        mime_type: 'video/mp4',
        duration_ms: outcome.result.durationMs,
      },
      { onConflict: 'version_id,kind' },
    );
    if (copyError) throw new Error(copyError.message);

    if (thumbKey) {
      const { error: thumbError } = await admin.from('video_files').upsert(
        {
          version_id: source.versionId,
          kind: 'thumbnail',
          storage_key: thumbKey,
          mime_type: 'image/jpeg',
        },
        { onConflict: 'version_id,kind' },
      );
      if (thumbError) throw new Error(thumbError.message);
    }

    const { error: uploadError } = await admin
      .from('video_uploads')
      .update({ state: 'ready', progress_pct: 100, error: null })
      .eq('version_id', source.versionId);
    if (uploadError) throw new Error(uploadError.message);

    const { error: jobError } = await admin
      .from('processing_jobs')
      .update({
        state: 'done',
        finished_at: new Date().toISOString(),
        locked_at: null,
        locked_by: null,
        last_error: null,
      })
      .eq('id', job.id);
    if (jobError) throw new Error(jobError.message);
  } catch (caught) {
    await failJob(job, caught instanceof Error ? caught.message : 'Transcode failed');
  } finally {
    if (directory) await rm(directory, { recursive: true, force: true });
    await admin.rpc('touch_converter', { p_converter_id: job.locked_by ?? 'ffmpeg', p_current_job_id: null });
  }
}

async function loadSource(versionId: string): Promise<{ versionId: string; projectId: string; storageKey: string } | null> {
  const admin = createAdmin();
  const { data: version, error } = await admin
    .from('video_versions')
    .select('id, video_id')
    .eq('id', versionId)
    .maybeSingle();
  if (error || !version) return null;

  const { data: video } = await admin.from('videos').select('batch_id').eq('id', version.video_id).maybeSingle();
  if (!video) return null;
  const { data: batch } = await admin.from('review_batches').select('project_id').eq('id', video.batch_id).maybeSingle();
  if (!batch) return null;
  const { data: original } = await admin
    .from('video_files')
    .select('storage_key')
    .eq('version_id', version.id)
    .eq('kind', 'original')
    .maybeSingle();
  if (!original || !isSafeStorageKey(original.storage_key)) return null;
  return { versionId: version.id, projectId: batch.project_id, storageKey: original.storage_key };
}

async function transcodeWithFallback(input: {
  sourcePath: string;
  proxyPath: string;
  thumbPath: string;
}): Promise<{ provider: string; result: TranscodeResult }> {
  let lastError: unknown;
  for (const provider of createProviders()) {
    try {
      const result = await provider.transcode(input);
      return { provider: provider.name, result };
    } catch (error) {
      lastError = error;
      console.error(`provider ${provider.name} failed:`, error instanceof Error ? error.message : error);
    }
  }
  throw lastError instanceof Error ? lastError : new Error('No transcode provider succeeded');
}

function maxAttempts(): number {
  const value = Number(process.env.TRANSCODE_MAX_ATTEMPTS || 3);
  return Number.isInteger(value) && value > 0 ? value : 3;
}

async function failJob(job: ProcessingJobRow, message: string): Promise<void> {
  const admin = createAdmin();
  const reason = message.slice(0, 1000);
  const giveUp = job.attempts >= maxAttempts();
  const delayMs = Math.min(300, 2 ** job.attempts) * 1000;
  await admin
    .from('processing_jobs')
    .update({
      state: giveUp ? 'failed' : 'queued',
      run_after: new Date(Date.now() + delayMs).toISOString(),
      locked_at: null,
      locked_by: null,
      last_error: reason,
      finished_at: giveUp ? new Date().toISOString() : null,
    })
    .eq('id', job.id);
  await admin
    .from('video_uploads')
    .update(giveUp ? { state: 'failed', error: reason } : { state: 'processing', error: null })
    .eq('version_id', job.version_id);
}
