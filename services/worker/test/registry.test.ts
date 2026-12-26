/** Every kind of the manifest has a file or stands on the list, and every schedule has something that queues it. */
import { readFileSync } from 'node:fs';
import { type JobKind, jobs } from '@superseo/api-contract/manifest/jobs';
import { describe, expect, it } from 'vitest';
import { findUnbuilt, renderUnbuilt, unbuiltFile } from '../scripts/unbuilt.ts';
import { builtKinds, loadConsumers, loadJobs } from '../src/registry.ts';
import { parseCron } from '../src/schedule/cron.ts';
import { minuteJob, queuedBySweep, schedules } from '../src/schedule/table.ts';

describe('the registry', () => {
  it('has every kind of the manifest once: built, or on the list of what is not', async () => {
    const built = [...(await loadJobs()).keys()];
    expect(built).toEqual(builtKinds());
    const listed = JSON.parse(readFileSync(unbuiltFile, 'utf8')) as JobKind[];
    expect([...built, ...listed].sort()).toEqual(jobs.map(({ key }) => key).sort());
  });

  it('keeps the list as the generator writes it', () => {
    expect(readFileSync(unbuiltFile, 'utf8')).toBe(renderUnbuilt(findUnbuilt()));
  });

  it('finds the consumers of events by their files', async () => {
    for (const create of await loadConsumers()) expect(create).toBeTypeOf('function');
  });
});

describe('the schedule', () => {
  const scheduled = jobs
    .filter(({ on, key }) => (on as readonly string[]).includes('schedule') && key !== minuteJob)
    .map(({ key }) => key);

  it('queues every kind that the manifest gives a schedule, from the table or from a stored time', () => {
    const covered = new Set<JobKind>([...queuedBySweep, ...schedules.map(({ kind }) => kind)]);
    expect(scheduled.filter((kind) => !covered.has(kind))).toEqual([]);
  });

  it('has each kind once, and only kinds with a schedule', () => {
    const kinds = schedules.map(({ kind }) => kind);
    expect(kinds.filter((kind) => queuedBySweep.includes(kind))).toEqual([]);
    expect(new Set(kinds).size).toBe(kinds.length);
    expect(kinds.filter((kind) => !(scheduled as JobKind[]).includes(kind))).toEqual([]);
    for (const { cron } of schedules) expect(() => parseCron(cron)).not.toThrow();
  });
});
