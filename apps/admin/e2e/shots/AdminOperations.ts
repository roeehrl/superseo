/** The sample, with a worker that runs, a day of its counts, and two jobs that are tried again. */
import { type WorkerRecord, workerRecordSchema } from '@superseo/api-contract/ops/admin/worker';
import {
  sampleFiles,
  seedSample,
  seedSampleJobs,
} from '../../../../packages/testing/src/world/sample/index.ts';
import type { Fill } from '../support/index.ts';

const minute = 60_000;
/** Waiting jobs at each 5 minutes: a few all day, the round of samples at 14:00 and the collectors at night. */
function waitingAt(at: Date): Record<string, [number, number, number, number]> {
  const hour = at.getUTCHours() + at.getUTCMinutes() / 60;
  const round = hour >= 14 && hour < 17 ? Math.round(448 * (1 - (hour - 14) / 3)) : 0;
  const night = hour >= 2 && hour < 2.3 ? 96 : 0;
  return {
    'run.step': [Math.round(3 + 2 * Math.sin(hour)), 2, 0, 12],
    'sample.answer': [round, round === 0 ? 0 : 2, 0, round === 0 ? 0 : 40],
    'collect.github_traffic': [night + 1, 1, 1, 38],
    'mail.sync': [3, 1, 2, 9],
    'notify.send': [1, 0, 0, 2],
  };
}

const fill: Fill = async ({ app, worker }) => {
  for (const file of sampleFiles) await app.fakes.files.files.put(file);
  await seedSample(app.owner, app.clock);
  await seedSampleJobs(worker.pool, app.clock);

  const pool = app.database.pool('superseo_owner');
  const now = app.clock.now();
  const put = (key: string, value: unknown) =>
    pool.query(
      `insert into platform_settings (key, value, changed_at) values ($1, $2::jsonb, $3)
       on conflict (key) do update set value = excluded.value, changed_at = excluded.changed_at`,
      [key, JSON.stringify(value), now],
    );
  const depths: Record<string, Record<string, unknown>> = {};
  const ended: Record<string, Record<string, unknown>> = {};
  for (let ago = 25 * 60; ago > 0; ago -= 5) {
    const at = new Date(now.getTime() - ago * minute);
    const [day = '', slot = ''] = at.toISOString().slice(0, 16).split('T');
    const kinds = waitingAt(at);
    const n = Object.values(kinds).reduce((sum, [waiting]) => sum + waiting, 0);
    depths[day] = { ...depths[day], [slot]: { n, kinds } };
    const hour = at.toISOString().slice(0, 13);
    ended[hour] = {
      ...ended[hour],
      [slot.slice(3)]: { 'mail.sync': [2, 0], 'run.step': [1, 0], 'collect.github_traffic': [1, 0] },
    };
  }
  for (const [day, value] of Object.entries(depths)) await put(`job.depths.${day}`, value);
  for (const [hour, value] of Object.entries(ended)) await put(`job.ended.${hour}`, value);

  const ago = (minutes: number) => new Date(now.getTime() - minutes * minute).toISOString();
  const record: WorkerRecord = workerRecordSchema.parse({
    id: 'worker-1',
    release: '0.21.0',
    started_at: ago(15 * 60 + 38),
    heartbeat_at: ago(0),
    concurrency: 8,
    kinds: ['run.step', 'mail.sync', 'sample.answer', 'collect.github_traffic', 'notify.send'],
    running: [{ job_id: '901', kind: 'run.step', org_id: null, since: ago(1) }],
    jobs_done: 1446,
    tries_failed: 5,
    jobs_failed: 3,
    ended: {},
  });
  await put('worker.records', { [record.id]: record });
  await put('worker.schedule', { swept_at: ago(1) });
};
export default fill;
