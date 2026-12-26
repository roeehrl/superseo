/** The sender's one rule, from the sender's side, and the eight trips. Chapter 26 section 8, chapter 28 section 2.4. */
import type { ReleaseItem, ReleasePayload, StandingTripKey } from '@superseo/api-contract/ports';
import { json } from '@superseo/db';
import { people } from '@superseo/testing/world';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  beginSending,
  countMiss,
  finishReading,
  markRefused,
  markSent,
  mayLeave,
  pauseWhereGiverGone,
  sweepReleases,
  tripStanding,
} from '../index.ts';
import { createReleaseWorld, type DraftOptions, type ReleaseWorld } from './world.ts';

const hour = 3_600_000;
const day = 24 * hour;
let world: ReleaseWorld;
beforeEach(async () => {
  world = await createReleaseWorld();
});
afterEach(() => world.app.close());

type Asked = { approval: { id: string; fingerprint: string } };
/** An item that a person approved. */
async function approved() {
  const version = await world.draft();
  const item = world.post(version);
  const { approval } = (await world.agent.call('approval.request', item, {
    confirm: true,
  })) as unknown as Asked;
  await world.member.ok('approval.give', { approval_id: approval.id, fingerprint: approval.fingerprint });
  return { id: approval.id, version, payload: item.payload };
}
/** An item that left the release step under a standing approval. */
async function released(standingId: string, options: DraftOptions = {}, more: Partial<ReleaseItem> = {}) {
  const version = await world.draft(options);
  const item = world.post(version, more);
  await world.supervisor.call('approval.request', item, { confirm: true });
  const [id = ''] = (
    await world.asWorker((desk) =>
      finishReading(
        desk,
        { draft_version_id: version.id, standing_approval_id: standingId },
        { said: 'agreed' },
      ),
    )
  ).released;
  return { id, version, payload: item.payload };
}
const leave = (item: { id: string; payload: ReleasePayload }) =>
  world.asWorker((desk) => mayLeave(desk, { approval_id: item.id, payload: item.payload }));
const alarms = () =>
  world.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.selectFrom('security_events').select(['kind', 'record_id']).execute(),
  );
const placed = (approvalId: string, versionId: string) =>
  world.build.row('placements', {
    org_id: world.org_id,
    product_id: world.product.id,
    venue_id: world.place.id,
    account_id: world.account.id,
    approval_id: approvalId,
    draft_version_id: versionId,
    route: 'api',
    url: `https://place.example/${world.build.next()}`,
    posted_at: world.build.at(),
    posted_by_kind: 'platform',
  });

describe.each(['a person', 'a standing approval'])('an item let out by %s', (by) => {
  const make = async () => (by === 'a person' ? approved() : released((await world.standing()).id));

  it('leaves once, and is used up (cases 1 and 22)', async () => {
    const item = await make();
    expect((await leave(item)).outcome).toBe('go');
    expect(await world.asWorker((desk) => beginSending(desk, item.id))).toBe(true);
    expect(await world.asWorker((desk) => beginSending(desk, item.id))).toBe(false);
    expect((await leave(item)).outcome).toBe('held');
    expect(await world.asWorker((desk) => markSent(desk, item.id))).toEqual({ used: true });
    expect(await world.asWorker((desk) => markSent(desk, item.id))).toEqual({ used: true });
    expect(await world.row(item.id)).toMatchObject({ state: 'used', sends_done: 1, sending_since: null });
    expect((await world.app.find('drafts', item.version.draft_id))?.state).toBe('sent');
    expect(await leave(item)).toMatchObject({ outcome: 'never' });
    expect(await world.events('approval.used')).toHaveLength(1);
  });

  it('does not leave when one character was changed, and somebody is told (cases 4 and 23)', async () => {
    const item = await make();
    const payload = { ...item.payload, final_text: `${String(item.payload.final_text)}.` };
    expect(await leave({ id: item.id, payload })).toMatchObject({ outcome: 'never' });
    expect((await world.row(item.id)).state).toBe('void');
    expect(await alarms()).toEqual([{ kind: 'approval_hash_mismatch', record_id: item.id }]);
    expect(await world.events('approval.void')).toHaveLength(1);
  });

  it('does not leave when the stored payload was changed behind the pipeline', async () => {
    const item = await make();
    const payload = { ...item.payload, final_text: 'Another text' };
    await world.change('approvals', { payload: json(payload as never) }, item.id);
    expect((await leave(item)).outcome).toBe('never');
    expect((await world.row(item.id)).state).toBe('void');
  });

  it('waits while it is stopped, and leaves when the switch is off again (cases 10 and 29)', async () => {
    const item = await make();
    const kill = await world.build.row('feature_switches', {
      key: 'kill.outbound',
      is_on: true,
      reason: 'A test',
    });
    expect((await leave(item)).outcome).toBe('held');
    await world.change('feature_switches', { is_on: false }, kill.id);
    await world.change('org_settings', { outbound_paused: true, outbound_paused_at: world.clock.now() });
    expect((await leave(item)).outcome).toBe('held');
    await world.change('org_settings', { outbound_paused: false });
    await world.change('accounts', { paused_at: world.clock.now() }, world.account.id);
    expect((await leave(item)).outcome).toBe('held');
    await world.change('accounts', { paused_at: null }, world.account.id);
    expect((await leave(item)).outcome).toBe('go');
  });

  it('does not leave after its time', async () => {
    const item = await make();
    world.clock.advance(3 * day);
    expect((await leave(item)).outcome).toBe('never');
    const swept = await world.asWorker((desk) => sweepReleases(desk), 'sweep.timers');
    expect(swept.approvals_expired).toEqual([item.id]);
    expect((await world.row(item.id)).state).toBe('expired');
  });

  it('is held against the pace again', async () => {
    const item = await make();
    await world.change('products', { name: 'A note' }, world.product.id);
    await placed(item.id, item.version.id);
    const answer = await leave(item);
    expect(answer).toMatchObject({ outcome: 'later', at: new Date(world.clock.now().getTime() + 14 * day) });
    // A text that does not name the product waits only for the half hour between two posts.
    await world.change('products', { name: 'Another name' }, world.product.id);
    expect(await leave(item)).toMatchObject({ at: new Date(world.clock.now().getTime() + hour / 2) });
  });

  it('may be tried again after the provider refused it', async () => {
    const item = await make();
    await world.asWorker((desk) => beginSending(desk, item.id));
    await world.asWorker((desk) => markRefused(desk, item.id, 'The place was down'));
    expect(await world.row(item.id)).toMatchObject({
      refused_reason: 'The place was down',
      sending_since: null,
    });
    expect((await leave(item)).outcome).toBe('go');
  });
});

describe.each(['a person', 'a standing approval'])('the draft of an item let out by %s', (by) => {
  const make = async () => (by === 'a person' ? approved() : released((await world.standing()).id));
  const draftOf = (item: { version: { draft_id: string } }) =>
    world.app.find('drafts', item.version.draft_id);

  it('takes the item with it when it becomes stale', async () => {
    const item = await make();
    await world.asWorker((desk) =>
      desk.transition({
        table: 'drafts',
        id: item.version.draft_id,
        to: 'stale',
        set: { stale_reason: 'A fact was withdrawn' },
      }),
    );
    expect(await world.row(item.id)).toMatchObject({
      state: 'cancelled',
      cancel_reason: 'Its draft is stale: A fact was withdrawn',
    });
    expect((await draftOf(item))?.state).toBe('stale');
    expect((await leave(item)).outcome).toBe('never');
  });

  it('is looked at again as the item leaves: its state and its checks', async () => {
    const stale = await make();
    await world.change(
      'drafts',
      { state: 'stale', stale_at: world.clock.now(), stale_reason: 'A fact was withdrawn' },
      stale.version.draft_id,
    );
    expect((await leave(stale)).outcome).toBe('never');
    expect((await world.row(stale.id)).state).toBe('cancelled');

    const failed = await make();
    await world.recheck(failed.version.id, 'pacing', 'fail');
    expect((await leave(failed)).outcome).toBe('go');
    // While a check is run again the item waits. When it has failed, the item does not leave at all.
    await world.recheck(failed.version.id, 'fact_sheet', 'stale');
    expect((await leave(failed)).outcome).toBe('held');
    expect((await world.row(failed.id)).state).toBe('approved');
    await world.recheck(failed.version.id, 'fact_sheet', 'fail');
    expect((await leave(failed)).outcome).toBe('never');
    expect((await world.row(failed.id)).state).toBe('cancelled');
  });

  it('leaves in one version only', async () => {
    const first = await make();
    const second = await world.draft({ draft_id: first.version.draft_id });
    await world.supervisor.call('approval.request', world.post(second), { confirm: true });
    expect(await world.row(first.id)).toMatchObject({
      state: 'cancelled',
      cancel_reason: 'Approval was asked for a newer version',
      replaced_by_id: expect.any(String),
    });
    expect((await draftOf(first))?.state).toBe('waiting_approval');
    expect((await leave(first)).outcome).toBe('never');
  });

  it('is not asked for in a newer version while an older one is leaving', async () => {
    const first = await make();
    await world.asWorker((desk) => beginSending(desk, first.id));
    const second = world.post(await world.draft({ draft_id: first.version.draft_id }));
    expect((await world.member.refused('approval.request', second)).reason).toBe('state');
    expect((await world.row(first.id)).state).toBe('approved');
  });

  it('does not leave when it was already sent', async () => {
    const item = await make();
    await world.change('drafts', { state: 'sent', sent_at: world.clock.now() }, item.version.draft_id);
    expect(await leave(item)).toEqual({ outcome: 'never', reason: 'Its draft was already sent' });
    expect((await world.row(item.id)).state).toBe('cancelled');
  });
});

describe('the terms of a standing approval at the moment of leaving', () => {
  const tomorrow = (days: number) => new Date(world.clock.now().getTime() + days * day);
  const terms = {
    kind: 'reply_api',
    caps: { per_day: 1 },
    scope: { text_kinds: ['weekly_note'], campaign: null },
  };
  /** Three replies released for three days in a row. */
  async function three(more: object = {}) {
    const { id } = await world.standing({ ...terms, ...more });
    const items = [];
    for (let n = 0; n < 3; n += 1) items.push(await released(id, {}, { standing_kind: 'reply_api' }));
    return { id, items };
  }
  async function send(item: { id: string }) {
    await world.asWorker((desk) => beginSending(desk, item.id));
    await world.asWorker((desk) => markSent(desk, item.id));
  }

  it('lets out no more on a day than its cap after a pause of some days', async () => {
    const { items } = await three();
    const [first, second, third] = items;
    if (!first || !second || !third) throw new Error('Three were released');
    await world.change('org_settings', { outbound_paused: true, outbound_paused_at: world.clock.now() });
    world.clock.advance(2 * day + hour);
    for (const item of items) expect((await leave(item)).outcome).toBe('held');
    await world.change('org_settings', { outbound_paused: false, outbound_paused_at: null });
    expect((await leave(first)).outcome).toBe('go');
    await send(first);
    world.clock.advance(hour);
    expect(await leave(second)).toMatchObject({ outcome: 'later', at: tomorrow(1) });
    expect(await leave(third)).toMatchObject({ outcome: 'later', at: tomorrow(2) });
    expect(await world.row(third.id)).toMatchObject({ leaves_at: tomorrow(2), use_by: tomorrow(5) });
    world.clock.advance(day);
    expect((await leave(second)).outcome).toBe('go');
    await send(second);
    world.clock.advance(day);
    expect((await leave(third)).outcome).toBe('go');
  });

  it('holds the caps as they are now, and not as they were at the release', async () => {
    const { id, items } = await three();
    const [first, second] = items;
    if (!first || !second) throw new Error('Three were released');
    await send(first);
    await world.agent.ok('standing.tighten', { id, caps: { per_week: 1 } });
    world.clock.advance(day);
    // The next week begins on Monday the 18th.
    const answer = await leave(second);
    expect(answer).toMatchObject({ outcome: 'later' });
    expect((await world.row(second.id)).leaves_at?.toISOString().slice(0, 10)).toBe('2027-01-18');
  });

  it('lets nothing out for which its caps have no room before its end', async () => {
    const { id, items } = await three({
      ends_at: new Date(world.clock.now().getTime() + 4 * day).toISOString(),
    });
    const [first, second] = items;
    if (!first || !second) throw new Error('Three were released');
    await send(first);
    await world.agent.ok('standing.tighten', { id, caps: { per_week: 1 } });
    world.clock.advance(day);
    expect((await leave(second)).outcome).toBe('never');
    expect((await world.row(second.id)).state).toBe('cancelled');
  });

  it('ends on its date, also before the sweep has seen it', async () => {
    const { id } = await world.standing();
    const item = await released(id);
    // A row whose time came just before the end, with the end moved by hand to where the sweep has not been.
    await world.change('standing_approvals', { ends_at: new Date(world.clock.now().getTime() + hour) }, id);
    world.clock.advance(hour);
    expect((await leave(item)).outcome).toBe('never');
    expect(await world.standingRow(id)).toMatchObject({ state: 'ended', end_reason: 'Its date passed' });
    expect((await world.row(item.id)).state).toBe('cancelled');
  });
});

describe('a payload that is part of no approved row (case 24)', () => {
  it('does not leave', async () => {
    const { id: standingId } = await world.standing({ hold_minutes: 0 });
    const item = await released(standingId);
    const nobody = { id: world.account.id, payload: item.payload };
    expect(await leave(nobody)).toMatchObject({ outcome: 'never' });
    const clear = { cancelled_at: null, voided_at: null, expired_at: null, used_at: null };
    const at = world.clock.now();
    for (const [state, set] of [
      ['cancelled', { cancelled_at: at, cancel_reason: 'A test' }],
      ['void', { voided_at: at }],
      ['expired', { expired_at: at }],
      ['used', { used_at: at }],
    ] as const) {
      await world.change('approvals', { state, ...clear, ...set }, item.id);
      expect((await leave(item)).outcome, state).toBe('never');
    }
  });

  it('does not leave with the row of another item, and voids that row', async () => {
    const { id: standingId } = await world.standing();
    const first = await released(standingId);
    const second = await released(standingId);
    expect((await leave({ id: first.id, payload: second.payload })).outcome).toBe('never');
    expect((await world.row(first.id)).state).toBe('void');
    expect((await world.row(second.id)).state).toBe('approved');
  });

  it('does not leave when its standing approval is not active, whatever its row says', async () => {
    const { id: standingId } = await world.standing();
    const item = await released(standingId);
    await world.change('standing_approvals', { state: 'paused', paused_at: world.clock.now() }, standingId);
    expect((await leave(item)).outcome).toBe('never');
    expect((await alarms()).map(({ kind }) => kind)).toEqual(['standing_release_invalid']);
    expect((await world.row(item.id)).state).toBe('cancelled');
  });

  it('does not leave before its time', async () => {
    const { id: standingId } = await world.standing({ hold_minutes: 30 });
    const item = await released(standingId);
    expect(await leave(item)).toMatchObject({ outcome: 'later' });
    world.clock.advance(30 * 60_000);
    expect((await leave(item)).outcome).toBe('go');
  });
});

describe('the eight trips', () => {
  const trip = (key: StandingTripKey, kind: string, id: string) =>
    world.asWorker((desk) => tripStanding(desk, key, { kind, id }));

  it('pauses the one that released a removed or a complained about placement, and no other', async () => {
    for (const key of ['removed', 'complaint'] as const) {
      const { id } = await world.standing();
      const other = await world.standing({
        kind: 'reply_api',
        scope: { text_kinds: ['weekly_note'], campaign: null },
      });
      const item = await released(id);
      const placement = await placed(item.id, item.version.id);
      expect(await trip(key, 'placement', placement.id)).toEqual({ paused: [id] });
      expect(await world.standingRow(id)).toMatchObject({
        state: 'paused',
        trip: key,
        trip_record_kind: 'placement',
        trip_record_id: placement.id,
      });
      expect((await world.standingRow(other.id)).state).toBe('active');
      expect((await world.row(item.id)).state).toBe('cancelled');
      expect(await trip(key, 'placement', placement.id)).toEqual({ paused: [] });
    }
  });

  it('pauses the one under whose placement a hostile reply came, given as the reply itself', async () => {
    const { id } = await world.standing();
    const item = await released(id);
    const placement = await placed(item.id, item.version.id);
    const reply = await world.build.row('opportunities', {
      org_id: world.org_id,
      product_id: world.product.id,
      venue_id: world.place.id,
      placement_id: placement.id,
      url: 'https://place.example/reply',
      conversation_key: 'reply',
      origin: 'reply',
      reply_kind: 'hostile',
    });
    expect(await trip('complaint', 'opportunity', reply.id)).toEqual({ paused: [id] });
    expect((await world.standingRow(id)).trip).toBe('complaint');
    await expect(trip('complaint', 'account', world.account.id)).rejects.toThrow('knows no record');
  });

  it('pauses those of an account, of a place and of a network', async () => {
    const { id } = await world.standing();
    const elsewhere = await world.standing({ venue_id: (await world.placeWith()).id });
    expect((await trip('rule_changed', 'venue', world.place.id)).paused).toEqual([id]);
    expect((await trip('rule_changed', 'venue', world.whole.id)).paused).toEqual([elsewhere.id]);
    const account = await world.accountWith();
    const third = await world.standing({ account_id: account.id });
    expect((await trip('account_warning', 'account', world.account.id)).paused).toEqual([]);
    expect((await trip('account_warning', 'account', account.id)).paused).toEqual([third.id]);
  });

  it('pauses those whose drafts or examples rest on a fact', async () => {
    const fact = await world.build.row('facts', {
      org_id: world.org_id,
      statement: 'It is free',
      source_place: 'The page',
    });
    const facts_used = [{ fact_id: fact.id }];
    const examples = [
      (await world.draft({ facts_used })).id,
      (await world.draft()).id,
      (await world.draft()).id,
    ];
    const { id } = await world.standing({}, examples);
    expect((await trip('fact_changed', 'fact', world.account.id)).paused).toEqual([]);
    expect((await trip('fact_changed', 'fact', fact.id)).paused).toEqual([id]);
    const other = await world.standing({ venue_id: (await world.placeWith()).id });
    expect((await trip('fact_changed', 'fact', fact.id)).paused).toEqual([]);
    expect((await world.standingRow(other.id)).state).toBe('active');
  });

  it('counts a draft that was flagged before the step, and pauses at the third in a row', async () => {
    const { id } = await world.standing();
    const flagged = async () => {
      const item = world.post(await world.draft({ checks: { rulebook: 'fail' } }));
      return world.asWorker((desk) => countMiss(desk, item));
    };
    expect(await flagged()).toEqual([id]);
    await flagged();
    // One that goes out in between starts the count again.
    await released(id);
    expect((await world.standingRow(id)).miss_streak).toBe(0);
    await flagged();
    await flagged();
    expect((await world.standingRow(id)).state).toBe('active');
    await flagged();
    expect(await world.standingRow(id)).toMatchObject({ state: 'paused', trip: 'sent_back' });
    expect(await flagged()).toEqual([]);
  });

  it('refuses a record of another kind', async () => {
    await expect(trip('removed', 'account', world.account.id)).rejects.toThrow('is about a placement');
  });
});

describe('when the person who gave it may no longer approve', () => {
  it('is paused, and it is no trip', async () => {
    const { id } = await world.standing();
    expect(await world.asWorker((desk) => pauseWhereGiverGone(desk))).toEqual([]);
    const item = await released(id);
    await world.change('org_settings', { approver_rule: 'account_owner' });
    await world.change('accounts', { owner_id: people.lin.membershipId }, world.account.id);
    // The sender sees it too, before anybody told the standing approval.
    expect((await leave(item)).outcome).toBe('never');
    expect(await world.standingRow(id)).toMatchObject({ state: 'paused', trip: null });
    expect((await world.row(item.id)).state).toBe('cancelled');
  });
});
