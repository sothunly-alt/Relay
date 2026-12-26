import { createAdmin } from './supabase.js';
import { processJob } from './complete.js';

const workerId = process.env.TRANSCODE_WORKER_ID || `ffmpeg-${process.pid}`;
let stopping = false;
let currentJob: string | null = null;

// tick() reports between jobs. A long conversion would look offline without this.
setInterval(() => {
  if (!currentJob) return;
  void createAdmin()
    .rpc('touch_converter', { p_converter_id: workerId, p_current_job_id: currentJob })
    .then(({ error }) => error && console.error('converter heartbeat failed', error.message));
}, 30_000).unref();

process.on('SIGINT', () => {
  stopping = true;
});
process.on('SIGTERM', () => {
  stopping = true;
});

function maxAttempts(): number {
  const value = Number(process.env.TRANSCODE_MAX_ATTEMPTS || 3);
  return Number.isInteger(value) && value > 0 ? value : 3;
}

async function tick(): Promise<void> {
  const admin = createAdmin();
  const { error: heartbeatError } = await admin.rpc('touch_converter', {
    p_converter_id: workerId,
    p_current_job_id: null,
  });
  if (heartbeatError) throw new Error(heartbeatError.message);
  const { data, error } = await admin.rpc('claim_job', {
    p_worker: workerId,
    p_limit: 1,
    p_max_attempts: maxAttempts(),
  });
  if (error) throw new Error(error.message);
  for (const job of data ?? []) {
    currentJob = job.id;
    try {
      await processJob(job);
    } finally {
      currentJob = null;
    }
  }
}

async function main(): Promise<void> {
  console.log(`transcode worker ${workerId} started`);
  while (!stopping) {
    try {
      await tick();
    } catch (error) {
      console.error(error instanceof Error ? error.message : error);
    }
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
  console.log('transcode worker stopped');
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
