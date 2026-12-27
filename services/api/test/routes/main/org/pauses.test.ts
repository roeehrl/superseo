/** The two pauses of an organization. Chapter 21 section 25.1. */
import { randomUUID } from 'node:crypto';
import { codonic, createTestApp, people, type TestApp } from '@superseo/api/testing';
import { buildApproval } from '@superseo/testing/builders/draft';
import { buildRun } from '@superseo/testing/builders/knowledge_agents';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

const org_id = codonic.id;
const eventsSince = async (count: number) => (await app.events()).slice(count);

describe('all agents', () => {
  let ids: string[];
  let ended: string;
  beforeEach(async () => {
    ids = [];
    for (const state of ['queued', 'running', 'waiting']) {
      ids.push((await buildRun(app.build, { org_id, state })).id);
    }
    ended = (await buildRun(app.build, { org_id, state: 'done' })).id;
  });

  test('pausing says how many runs stop, stops them, and says who did it', async () => {
    const asked = await app.as.admin.call('org.agents_pause', {});
    expect(asked).toMatchObject({
      status: 'needs_confirm',
      would: { what: expect.stringMatching(/^3 runs would stop\./) },
    });
    const before = (await app.events()).length;
    const paused = await app.agent.administer.ok('org.agents_pause', { reason: 'Something is wrong' });
    expect(paused).toEqual({
      runs_stopped: 3,
      agents: {
        is_on: true,
        changed_by: { id: people.dana.membershipId, name: 'Dana Reyes', via: expect.any(String) },
        changed_at: app.clock.now().toISOString(),
      },
    });
    for (const id of ids) {
      expect(await app.find('runs', id)).toMatchObject({
        state: 'stopped',
        stopped_by: people.dana.membershipId,
        state_reason: 'The agents of the organization were paused',
      });
    }
    expect((await app.find('runs', ended))?.state).toBe('done');
    const events = await eventsSince(before);
    expect(events.map(({ name }) => name).sort()).toEqual([
      'pause.started',
      'run.stopped',
      'run.stopped',
      'run.stopped',
    ]);
    expect(events.find(({ name }) => name === 'pause.started')).toMatchObject({
      record_kind: 'org_settings',
      record_id: org_id,
      params: { paused: 'agents' },
    });
    expect((await app.audit('org.agents_pause')).at(-1)).toMatchObject({
      record_kind: 'org_settings',
      reason: 'Something is wrong',
      details: { paused: 'agents', before: false, after: true, runs_stopped: 3 },
    });
    expect((await app.as.viewer.ok('org.get', {})).pauses.agents.is_on).toBe(true);
    expect((await app.other.ok('org.get', {})).pauses.agents.is_on).toBe(false);
  });

  test('pausing again stops what is there and starts no second pause', async () => {
    const before = (await app.events()).length;
    const asked = await app.as.admin.call('org.agents_pause', {});
    expect(asked).toMatchObject({ would: { what: expect.stringContaining('It is so already.') } });
    expect((await app.as.admin.ok('org.agents_pause', {})).agents.changed_by?.name).toBe('Dana Reyes');
    expect((await eventsSince(before)).filter(({ name }) => name === 'pause.started')).toEqual([]);
  });

  test('resuming queues the runs that were held, once', async () => {
    const jobs = app.fakes.jobs.of('run.step').length;
    const before = (await app.events()).length;
    const resumed = await app.as.admin.ok('org.agents_resume', {});
    expect(resumed).toMatchObject({
      runs_resumed: 3,
      agents: { is_on: false, changed_by: { name: 'Omar Haddad', via: null } },
    });
    expect(app.fakes.jobs.of('run.step').length).toBe(jobs + 3);
    expect(await eventsSince(before)).toMatchObject([{ name: 'pause.ended', params: { paused: 'agents' } }]);
    expect(await app.as.admin.ok('org.agents_resume', {})).toMatchObject({ runs_resumed: 0 });
    expect(await eventsSince(before)).toHaveLength(1);
  });
});

describe('all outbound work', () => {
  test('pauses and resumes, and says how much waits', async () => {
    await buildApproval(app.build, {
      org_id,
      state: 'approved',
      decided_at: app.build.at(),
      decided_channel: 'app',
      decided_session_id: randomUUID(),
      use_by: app.build.at(86_400_000),
      decided_by: people.dana.membershipId,
    });
    const asked = await app.as.admin.call('org.outbound_pause', {});
    expect(asked).toMatchObject({
      status: 'needs_confirm',
      would: { what: expect.stringContaining('1 approved item would wait. Nothing is dropped.') },
    });
    const before = (await app.events()).length;
    expect(await app.as.admin.ok('org.outbound_pause', {})).toMatchObject({
      items_waiting: 1,
      outbound: { is_on: true, changed_by: { name: 'Omar Haddad' } },
    });
    await app.as.admin.ok('org.outbound_pause', {});
    expect(await app.as.admin.ok('org.outbound_resume', {})).toMatchObject({
      items_waiting: 1,
      outbound: { is_on: false, changed_by: { name: 'Omar Haddad' } },
    });
    expect((await eventsSince(before)).map(({ name, params }) => [name, params])).toEqual([
      ['pause.started', { paused: 'outbound' }],
      ['pause.ended', { paused: 'outbound' }],
    ]);
  });
});
