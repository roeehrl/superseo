import { readFileSync } from 'node:fs';
import { createTestApp, staff, type TestApp } from '@superseo/api/testing';
import { job, jobs } from '@superseo/api-contract/manifest/jobs';
import { clockSchedules, minuteSchedule } from '@superseo/api-contract/ops/admin/job';
import { buildPlatformSetting } from '@superseo/testing/builders/mcp_events_platform';
import { parseCronItem } from 'graphile-worker';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { nextRun, parseCron } from '../../../../src/domain/fleet/cron.ts';

const minute = 60_000;
let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());
beforeEach(() =>
  app.database
    .pool('superseo_owner')
    .query("delete from platform_settings where key in ('job.schedules', 'worker.schedule')"),
);

const schedules = async () => (await app.staff.support.ok('job.schedule_list', {})).schedules;
const scheduleOf = async (kind: string) => (await schedules()).find((one) => one.kind === kind);
const set = (kind: (typeof clockSchedules)[number]['kind'], cron: string | null) =>
  app.staff.admin.ok('job.schedule_set', { kind, cron });
const ran = (swept_at: string, runs: Record<string, string>) =>
  buildPlatformSetting(app.build, { key: 'worker.schedule', value: JSON.stringify({ swept_at, runs }) });

describe('the times of a schedule', () => {
  const from = new Date('2027-01-12T09:00:30Z');

  test('are those that the queue of the worker reads in the same text', () => {
    const others = ['0 0 13 * 5', '*/7 1-3,9 1,15 */2 *', '30 6 * * 7', '5-9 0 28-31 2 *', '0 12 * * 1-5'];
    for (const cron of [...clockSchedules.map((entry) => entry.cron), minuteSchedule.cron, ...others]) {
      const { match } = parseCronItem({ task: 'any', match: cron });
      let at = Math.floor(from.getTime() / minute) * minute + minute;
      const isDue = (moment: Date) =>
        match({
          min: moment.getUTCMinutes(),
          hour: moment.getUTCHours(),
          date: moment.getUTCDate(),
          month: moment.getUTCMonth() + 1,
          dow: moment.getUTCDay(),
        });
      while (!isDue(new Date(at))) at += minute;
      expect(nextRun(parseCron(cron), from)?.toISOString(), cron).toBe(new Date(at).toISOString());
    }
  });

  test('come back after years, or never', () => {
    expect(nextRun(parseCron('0 0 29 2 *'), from)?.toISOString()).toBe('2028-02-29T00:00:00.000Z');
    expect(nextRun(parseCron('0 0 31 2 *'), from)).toBeNull();
  });

  test('are refused where they cannot be read, as the queue refuses them', () => {
    const wrong = ['60 * * * *', '* 24 * * *', '0 0 0 * *', '* * * 13 *', '* * * * 8', '5-2 * * * *'];
    for (const cron of [...wrong, '*/0 * * * *', '1/5 * * * *', '* * * *', '* * * JAN *', ', * * * *']) {
      expect(() => parseCron(cron), cron).toThrow();
      expect(() => parseCronItem({ task: 'any', match: cron }), cron).toThrow();
    }
  });
});

test('the times that the platform begins with are those of the worker', () => {
  const file = new URL('../../../../../worker/src/schedule/table.ts', import.meta.url);
  const text = readFileSync(file, 'utf8');
  const held = [...text.matchAll(/\{ kind: '([^']+)', cron: '([^']+)'(?:, (each|platform):)?/g)];
  // Once the worker takes the list from the contract, its own file names no time.
  if (held.length === 0) {
    expect(text).toContain('clockSchedules');
    return;
  }
  expect(held.map(([, kind, cron, per]) => ({ kind, cron, isForEach: per !== undefined }))).toEqual(
    clockSchedules.map(({ kind, cron, for_each }) => ({ kind, cron, isForEach: for_each !== null })),
  );
});

describe('job.schedule_list', () => {
  test('has every job on the clock, with when it runs next', async () => {
    const all = await schedules();
    expect(all.map(({ kind }) => kind).sort()).toEqual(
      [...clockSchedules.map(({ kind }) => kind), 'sweep.timers'].sort(),
    );
    expect(all[0]).toMatchObject({ kind: 'sweep.timers', can_change: false, last_run_at: null });
    const times = all.map(({ next_run_at }) => Date.parse(next_run_at ?? ''));
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(all.find(({ kind }) => kind === 'retention.purge')).toEqual({
      kind: 'retention.purge',
      does: job('retention.purge').does,
      runs: jobs.find(({ key }) => key === 'retention.purge')?.schedule,
      for_each: null,
      cron: '10 2 * * *',
      first_cron: '10 2 * * *',
      is_changed: false,
      can_change: true,
      last_run_at: null,
      next_run_at: '2027-01-13T02:10:00.000Z',
    });
  });

  test('says when each last ran, and that a time which passed since is made up for', async () => {
    await ran('2027-01-12T08:59:00.000Z', {
      'retention.purge': '2027-01-12T02:10:00.000Z',
      'run.audit': '2027-01-10T03:00:00.000Z',
    });
    expect(await scheduleOf('sweep.timers')).toMatchObject({
      last_run_at: '2027-01-12T08:59:00.000Z',
      next_run_at: '2027-01-12T09:01:00.000Z',
    });
    expect(await scheduleOf('retention.purge')).toMatchObject({
      last_run_at: '2027-01-12T02:10:00.000Z',
      next_run_at: '2027-01-13T02:10:00.000Z',
    });
    expect(await scheduleOf('run.audit')).toMatchObject({ next_run_at: '2027-01-12T09:01:00.000Z' });
  });
});

describe('job.schedule_set', () => {
  test('changes one time where the worker reads it, and puts the first one back', async () => {
    const changed = await set('run.audit', ' 30  5 * * 1 ');
    expect(changed).toMatchObject({
      kind: 'run.audit',
      cron: '30 5 * * 1',
      first_cron: '0 3 * * *',
      is_changed: true,
      next_run_at: '2027-01-18T05:30:00.000Z',
    });
    await set('retention.purge', '0 1 * * *');
    const stored = async () =>
      (
        await app.database
          .pool('superseo_owner')
          .query("select id, value, changed_by from platform_settings where key = 'job.schedules'")
      ).rows[0];
    const row = await stored();
    expect(row).toMatchObject({
      value: { 'run.audit': '30 5 * * 1', 'retention.purge': '0 1 * * *' },
      changed_by: staff.admin.identityId,
    });
    const [, audited] = (await app.audit('job.schedule_set')).slice(-2);
    expect(audited).toMatchObject({
      record_id: row.id,
      record_name: 'retention.purge',
      details: { cron_before: '10 2 * * *', cron: '0 1 * * *' },
    });
    expect(await set('run.audit', null)).toMatchObject({ cron: '0 3 * * *', is_changed: false });
    // The first time written out is no change either.
    await set('retention.purge', '10 2 * * *');
    expect(await stored()).toMatchObject({ value: {} });
  });

  test('does nothing when it is the time already', async () => {
    const events = (await app.events(null)).length;
    expect(await set('run.audit', '0 3 * * *')).toMatchObject({ is_changed: false });
    expect((await app.events(null)).length).toBe(events);
  });

  test('refuses what is no time, and a job that no clock starts', async () => {
    const refused = (kind: string, cron: string) =>
      app.staff.admin.refused('job.schedule_set', { kind, cron } as never);
    expect(await refused('run.audit', '61 3 * * *')).toMatchObject({
      field: 'cron',
      next: { text: expect.stringContaining('The minute `61`') },
    });
    expect(await refused('run.audit', 'every day at 3')).toMatchObject({ field: 'cron' });
    expect(await refused('run.audit', '0 0 31 2 *')).toMatchObject({
      field: 'cron',
      next: { text: '`0 0 31 2 *` names a day that no year has.' },
    });
    for (const kind of ['sweep.timers', 'mail.sync', 'no.such_job']) {
      expect(await refused(kind, '0 3 * * *')).toMatchObject({ field: 'kind' });
    }
  });
});
