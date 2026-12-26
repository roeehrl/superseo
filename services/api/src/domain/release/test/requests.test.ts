/** A yes for one item, from the caller's side. Chapter 26 section 8. */
import { canBeReleased, mainOperations } from '@superseo/api-contract/registry';
import { fixedId } from '@superseo/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { approvedAsWritten, cancelAbout, finishReading, newerVersion, sweepReleases } from '../index.ts';
import { createReleaseWorld, type ReleaseWorld } from './world.ts';

const day = 86_400_000;
let world: ReleaseWorld;
beforeEach(async () => {
  world = await createReleaseWorld();
});
afterEach(() => world.app.close());

type Asked = { status: string; approval: { id: string; state: string; fingerprint: string; link: string } };
const request = async (item: unknown, by = world.agent, options = {}) =>
  (await by.call('approval.request', item, { confirm: true, ...options })) as unknown as Asked;
async function waiting(by = world.agent) {
  const version = await world.draft();
  const { approval } = await request(world.post(version), by);
  return { version, approval, yes: { approval_id: approval.id, fingerprint: approval.fingerprint } };
}

const personLines = mainOperations.filter(({ release }) => release === 'person');

describe('every line that a person releases', () => {
  it('stores a request and does nothing, for every caller that may ask', async () => {
    for (const { name, role } of personLines) {
      const by = role === 'owner' ? { owner: world.owner } : { owner: world.owner, member: world.member };
      for (const [who, calls] of Object.entries(by)) {
        const answer = await calls.call(
          name,
          { payload: { name, who }, product_id: null, standing_kind: null },
          { confirm: true },
        );
        expect(answer.status, `${name} by ${who}`).toBe('pending_approval');
        const { approval } = answer as unknown as Asked;
        expect(approval).toMatchObject({ state: 'pending', link: expect.stringContaining(approval.id) });
        expect(await world.row(approval.id)).toMatchObject({ kind: 'item', operation: name });
      }
      expect((await world.viewer.refused(name, { payload: { name }, product_id: null })).reason).toBe('role');
    }
    expect(world.did).toEqual([]);
  });

  it('never leaves under a standing approval when it is one of those that always wait', async () => {
    await world.standing();
    const always = personLines.filter((entry) => !canBeReleased(entry));
    expect(always).toHaveLength(7);
    for (const { name } of always) {
      const item = { payload: { name }, product_id: world.product.id, standing_kind: null };
      const answer = (await world.owner.call(name, item, { confirm: true })) as unknown as Asked;
      expect((await world.row(answer.approval.id)).waits_because, name).toBe('never_standing');
    }
    expect(world.did).toEqual([]);
  });

  it('waits also when its item says that it is of a kind that an active standing approval covers', async () => {
    await world.standing();
    for (const { name } of personLines.filter((entry) => !canBeReleased(entry))) {
      const item = world.post(await world.draft());
      const answer = (await world.owner.call(name, item, { confirm: true })) as unknown as Asked;
      expect((await world.row(answer.approval.id)).waits_because, name).toBe('never_standing');
    }
    expect(world.app.fakes.jobs.of('release.second_reader')).toEqual([]);
  });
});

describe('a person says yes', () => {
  it('runs exactly what was asked for, once (case 1)', async () => {
    const { approval, yes, version } = await waiting();
    await world.member.ok('approval.give', yes);
    expect(world.did).toEqual([`approval.request ${approval.id}`]);
    const row = await world.row(approval.id);
    expect(row).toMatchObject({ state: 'approved', decided_channel: 'app', leaves_at: world.clock.now() });
    expect(row.use_by?.getTime()).toBe(world.clock.now().getTime() + 3 * day);
    expect(row.decided_session_id).not.toBeNull();
    expect((await world.app.find('drafts', version.draft_id))?.state).toBe('approved');
    expect((await world.member.refused('approval.give', yes)).reason).toBe('state');
    expect(world.did).toHaveLength(1);
  });

  it('refuses the fingerprint of another version (case 2)', async () => {
    const { approval } = await waiting();
    const other = await waiting();
    const refusal = await world.member.refused('approval.give', {
      approval_id: approval.id,
      fingerprint: other.approval.fingerprint,
    });
    expect(refusal.reason).toBe('state');
    expect(world.did).toEqual([]);
  });

  it('stays bound to its version, and is withdrawn by a request for a newer one (case 3)', async () => {
    const { approval, version } = await waiting();
    const newer = await world.draft({ draft_id: version.draft_id });
    const row = await world.row(approval.id);
    expect(row.state).toBe('pending');
    expect(await world.asWorker((desk) => newerVersion(desk, row))).toMatchObject({
      id: newer.id,
      author_kind: 'platform_agent',
      check_state: 'passed',
    });
    const next = await request(world.post(newer));
    expect(await world.row(approval.id)).toMatchObject({
      state: 'cancelled',
      replaced_by_id: next.approval.id,
      cancel_reason: 'Approval was asked for a newer version',
    });
    expect((await world.app.find('drafts', version.draft_id))?.state).toBe('waiting_approval');
  });

  it('expires after 7 days, and is never approved by default (case 5)', async () => {
    const { approval, yes, version } = await waiting();
    world.clock.advance(7 * day);
    expect((await world.member.refused('approval.give', yes)).reason).toBe('expired');
    const swept = await world.asWorker((desk) => sweepReleases(desk), 'sweep.timers');
    expect(swept.requests_expired).toEqual([approval.id]);
    expect((await world.row(approval.id)).state).toBe('expired');
    expect((await world.app.find('drafts', version.draft_id))?.state).toBe('ready');
    expect(await world.events('approval.expired')).toHaveLength(1);
    expect(world.did).toEqual([]);
  });

  it('cannot be given after the agent that asked withdrew it (case 6)', async () => {
    const { approval, yes } = await waiting();
    await world.agent.ok('approval.cancel', { approval_id: approval.id });
    expect((await world.row(approval.id)).state).toBe('cancelled');
    expect((await world.member.refused('approval.give', yes)).reason).toBe('state');
  });

  it('is refused for every agent and every job (case 7)', async () => {
    const { yes } = await waiting();
    const callers = [
      world.agent,
      world.supervisor,
      ...Object.values(world.app.agent),
    ] as (typeof world.agent)[];
    for (const by of callers) {
      expect(['never', 'level']).toContain((await by.refused('approval.give', yes)).reason);
      const back = await by.refused('approval.send_back', { approval_id: yes.approval_id, note: 'No' });
      expect(['never', 'level']).toContain(back.reason);
    }
    await expect(
      world.asWorker(async (desk) => {
        const { giveApproval } = await import('../index.ts');
        return giveApproval(desk, yes);
      }),
    ).rejects.toMatchObject({ refusal: { reason: 'never' } });
    expect(world.did).toEqual([]);
  });

  it('follows the approver rule that is in force at the yes (case 8)', async () => {
    const first = await waiting();
    await world.change('org_settings', { approver_rule: 'admins' });
    expect((await world.member.refused('approval.give', first.yes)).reason).toBe('role');
    await world.admin.ok('approval.give', first.yes);
    // Dana owns the account.
    const second = await waiting();
    await world.change('org_settings', { approver_rule: 'account_owner' });
    expect((await world.admin.refused('approval.give', second.yes)).reason).toBe('role');
    await world.owner.ok('approval.give', second.yes);
  });

  it('has one effect when two arrive at the same moment (case 9)', async () => {
    const { yes } = await waiting();
    const answers = await Promise.allSettled([
      world.member.ok('approval.give', yes),
      world.admin.ok('approval.give', yes),
    ]);
    expect(answers.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    expect(world.did).toHaveLength(1);
  });

  it('goes back with a note (case 15), and not without one', async () => {
    const { approval, version, yes } = await waiting();
    expect(
      (await world.member.refused('approval.send_back', { approval_id: approval.id, note: ' ' })).reason,
    ).toBe('invalid');
    await world.member.ok('approval.send_back', { approval_id: approval.id, note: 'Shorter' });
    expect(await world.row(approval.id)).toMatchObject({ state: 'sent_back', decision_note: 'Shorter' });
    expect((await world.app.find('drafts', version.draft_id))?.state).toBe('sent_back');
    expect((await world.member.refused('approval.give', yes)).reason).toBe('state');
  });

  it('answers the same request to the same payload, with the same key and with a new one (cases 16 and 17)', async () => {
    const item = world.post(await world.draft());
    const first = await request(item, world.agent, { key: 'the-same-key-of-a-call' });
    const again = await request(item, world.agent, { key: 'the-same-key-of-a-call' });
    const anew = await request(item, world.supervisor);
    expect(again.approval.id).toBe(first.approval.id);
    expect(anew.approval.id).toBe(first.approval.id);
    expect(await world.events('approval.requested')).toHaveLength(1);
  });

  it('refuses a post for which the pace has no slot in time', async () => {
    await world.change('products', { name: 'A note' }, world.product.id);
    const { yes } = await waiting();
    await world.build.row('placements', {
      org_id: world.org_id,
      product_id: world.product.id,
      venue_id: world.place.id,
      account_id: world.account.id,
      route: 'api',
      url: 'https://place.example/1',
      posted_at: world.build.at(-day),
      posted_by_kind: 'platform',
    });
    // One in the community in 14 days: the next is 13 days ahead, and a yes lasts 3.
    expect(await world.member.refused('approval.give', yes)).toMatchObject({
      reason: 'guardrail',
      field: 'pacing',
    });
  });
});

describe('an item that was released under a standing approval', () => {
  async function released(more = {}) {
    const { id } = await world.standing(more);
    const version = await world.draft();
    const item = world.post(version);
    await request(item, world.supervisor);
    const [rowId = ''] = (
      await world.asWorker((desk) =>
        finishReading(desk, { draft_version_id: version.id, standing_approval_id: id }, { said: 'agreed' }),
      )
    ).released;
    return { standingId: id, version, item, row: await world.row(rowId) };
  }

  it('cannot be approved or sent back, and can be stopped (cases 26 and 27)', async () => {
    const { row, version } = await released({ hold_minutes: 60 });
    const yes = { approval_id: row.id, fingerprint: row.payload_hash };
    expect((await world.owner.refused('approval.give', yes)).reason).toBe('state');
    expect(
      (await world.owner.refused('approval.send_back', { approval_id: row.id, note: 'No' })).reason,
    ).toBe('state');
    await world.agent.ok('approval.cancel', { approval_id: row.id });
    expect((await world.row(row.id)).state).toBe('cancelled');
    expect((await world.app.find('drafts', version.draft_id))?.state).toBe('ready');
  });

  it('is stopped with its standing approval, by a person or by an agent (case 28)', async () => {
    const paused = await released({ hold_minutes: 60 });
    await world.agent.ok('standing.pause', { id: paused.standingId });
    expect((await world.row(paused.row.id)).state).toBe('cancelled');
  });

  it('is answered again to the same payload, in one row (case 31)', async () => {
    const { item, row } = await released();
    const answers = [];
    for (const key of ['the-same-key-of-a-call', 'the-same-key-of-a-call', 'another-key-of-a-call']) {
      answers.push(await world.agent.call('approval.request', item, { confirm: true, key }));
    }
    for (const answer of answers) {
      expect(answer).toMatchObject({
        status: 'released',
        released_under: {
          approval_id: row.id,
          standing_approval_id: row.standing_approval_id,
          leaves_at: row.leaves_at?.toISOString(),
        },
      });
    }
    const jobs = world.app.fakes.jobs.added.filter(({ kind }) => kind === 'send.approved');
    expect(new Set(jobs.map(({ key }) => key))).toEqual(new Set([`send:${row.id}`]));
  });

  it('is written by the release step alone (case 25)', async () => {
    const { readdir, readFile } = await import('node:fs/promises');
    const folder = new URL('..', import.meta.url);
    const users: string[] = [];
    const writers: string[] = [];
    for (const name of await readdir(folder)) {
      if (!name.endsWith('.ts')) continue;
      const text = await readFile(new URL(name, folder), 'utf8');
      if (text.includes("from './standing-row.ts'")) users.push(name);
      if (text.includes("insertInto('approvals')")) writers.push(name);
    }
    expect(users).toEqual(['step.ts']);
    expect(writers.sort()).toEqual(['rows.ts', 'standing-row.ts']);
  });
});

describe('what a request is about ends', () => {
  it('cancels what waits and what has not left', async () => {
    const { approval, version } = await waiting();
    const other = await waiting();
    const cancelled = await world.asWorker((desk) =>
      cancelAbout(desk, { draft_id: version.draft_id }, { reason: 'The draft was discarded' }),
    );
    expect(cancelled).toEqual([approval.id]);
    expect((await world.row(other.approval.id)).state).toBe('pending');
    const none = { record: { kind: 'sequence', id: fixedId('sequence', 'none') } };
    expect(await world.asWorker((desk) => cancelAbout(desk, none, { reason: 'x' }))).toEqual([]);
  });
});

describe('what the organization set', () => {
  it('is how many days a request waits', async () => {
    await world.change('org_settings', { approval_expiry_days: 2 });
    const { approval } = await waiting();
    const { expires_at } = await world.row(approval.id);
    expect(expires_at).toEqual(new Date(world.clock.now().getTime() + 2 * day));
  });
});

describe('five items of one scope, approved as written', () => {
  it('are found with their three newest drafts, for the supervisor to propose', async () => {
    const versions: string[] = [];
    for (let item = 0; item < 5; item += 1) {
      expect(await world.asWorker((desk) => approvedAsWritten(desk))).toEqual([]);
      const { version, yes } = await waiting(world.supervisor);
      await world.member.ok('approval.give', yes);
      versions.unshift(version.id);
      world.clock.advance(3_600_000);
    }
    const [found, ...others] = await world.asWorker((desk) => approvedAsWritten(desk));
    expect(others).toEqual([]);
    expect(found).toMatchObject({
      kind: 'post_api',
      product_id: world.product.id,
      venue_id: world.place.id,
      account_id: world.account.id,
      text_kind: 'weekly_note',
      approved: 5,
      examples: versions.slice(0, 3),
    });
  });
});

describe('an item inside an active standing approval, for each caller', () => {
  it('leaves once for a person, their agent and a platform agent; a viewer is refused', async () => {
    const { id } = await world.standing();
    for (const by of [world.owner, world.admin, world.member, world.agent, world.supervisor]) {
      const version = await world.draft();
      const item = world.post(version);
      await request(item, by);
      await world.asWorker((desk) =>
        finishReading(desk, { draft_version_id: version.id, standing_approval_id: id }, { said: 'agreed' }),
      );
      const answer = await by.call('approval.request', item, { confirm: true });
      expect(answer).toMatchObject({ status: 'released', released_under: { standing_approval_id: id } });
    }
    const refusal = await world.viewer.refused('approval.request', world.post(await world.draft()));
    expect(refusal.reason).toBe('role');
    expect((await world.events('standing.released')).length).toBe(5);
  });

  it('never leaves twice when two readings end at the same moment', async () => {
    const { id } = await world.standing();
    const version = await world.draft();
    await request(world.post(version));
    const finish = () =>
      world.asWorker((desk) =>
        finishReading(desk, { draft_version_id: version.id, standing_approval_id: id }, { said: 'agreed' }),
      );
    const ends = await Promise.allSettled([finish(), finish()]);
    const released = ends.flatMap((end) => (end.status === 'fulfilled' ? end.value.released : []));
    expect(new Set(released).size).toBe(1);
    expect(await world.events('standing.released')).toHaveLength(1);
  });
});
