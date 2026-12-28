/** Giving, declining, tightening, pausing, resuming, renewing and ending a standing approval. Chapter 21 section 8.1. */
import { people } from '@superseo/testing/world';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { finishReading, setExamples, spend, tripStanding } from '../index.ts';
import { createReleaseWorld, type ReleaseWorld } from './world.ts';

const day = 86_400_000;
let world: ReleaseWorld;
beforeEach(async () => {
  world = await createReleaseWorld();
});
afterEach(() => world.app.close());

const iso = (days: number) => new Date(world.clock.now().getTime() + days * day).toISOString();
const terms = (more: object) => ({ ...world.proposal, examples: [], ...more });
/** One item, released under it, that has not left. */
async function released(id: string) {
  const version = await world.draft();
  await world.supervisor.call('approval.request', world.post(version), { confirm: true });
  const [rowId = ''] = (
    await world.asWorker((desk) =>
      finishReading(desk, { draft_version_id: version.id, standing_approval_id: id }, { said: 'agreed' }),
    )
  ).released;
  return world.row(rowId);
}

describe('proposing', () => {
  it('is for a member, an agent and the supervisor, ends in 28 days, and lets nothing out', async () => {
    const row = await world.propose();
    expect(row).toMatchObject({ state: 'proposed', hold_minutes: 0, spent_cents: 0, route: 'api' });
    expect(row.ends_at).toBe(iso(28));
    expect(row.examples).toHaveLength(3);
    const again = await world.agent.ok('standing.propose', terms({}));
    expect(again.id).toBe(row.id);
    const version = await world.draft();
    const answer = await world.supervisor.call('approval.request', world.post(version), { confirm: true });
    expect(answer.status).toBe('pending_approval');
    expect(await world.events('standing.proposed')).toHaveLength(1);
  });

  it('refuses each term that is not allowed, and names its field', async () => {
    const strict = await world.placeWith({ text_tier: 'assisted_draft' });
    const cases: [object, string, string | undefined][] = [
      [{ kind: 'pull_request' }, 'invalid', 'kind'],
      [{ scope: { text_kinds: ['weekly_note'] } }, 'invalid', 'scope.campaign'],
      [{ caps: {} }, 'invalid', 'caps'],
      [{ caps: { per_day: 0 } }, 'invalid', 'caps.per_day'],
      [{ caps: { per_day: 1.5 } }, 'invalid', 'caps.per_day'],
      [{ caps: { per_day: 2 } }, 'guardrail', 'pacing'],
      [{ caps: { per_week: 4 } }, 'guardrail', 'pacing'],
      [{ budget_cents: -1 }, 'invalid', 'budget_cents'],
      [{ hold_minutes: -1 }, 'invalid', 'hold_minutes'],
      [{ ends_at: iso(91) }, 'invalid', 'ends_at'],
      [{ ends_at: iso(-1) }, 'invalid', 'ends_at'],
      [{ venue_id: null }, 'invalid', 'venue_id'],
      [{ account_id: null }, 'invalid', 'account_id'],
      [{ mailbox_id: world.account.id }, 'invalid', 'mailbox_id'],
      [{ route: 'browser' }, 'invalid', 'route'],
      [{ venue_id: strict.id }, 'guardrail', 'text_tier'],
      [{ product_id: world.account.id }, 'not_found', undefined],
      [{ kind: 'browser_post' }, 'state', undefined],
      [{ scope: { text_kinds: ['weekly_note'], campaign: world.account.id } }, 'not_found', undefined],
    ];
    for (const [more, reason, field] of cases) {
      const refusal = await world.member.refused('standing.propose', terms(more));
      expect(refusal.reason, JSON.stringify(more)).toBe(reason);
      if (field !== undefined) expect(refusal.field, JSON.stringify(more)).toBe(field);
    }
    expect((await world.viewer.refused('standing.propose', terms({}))).reason).toBe('role');
  });

  it('takes only drafts of its own scope as examples, and at most three', async () => {
    const other = await world.draft({ text_kind: 'launch' });
    const refusal = await world.member.refused('standing.propose', terms({ examples: [other.id] }));
    expect(refusal).toMatchObject({ reason: 'invalid', field: 'examples' });
    const four = await Promise.all([1, 2, 3, 4].map(async () => (await world.draft()).id));
    expect((await world.member.refused('standing.propose', terms({ examples: four }))).field).toBe(
      'examples',
    );
  });
});

describe('giving', () => {
  const yes = (row: { id: string; fingerprint: string }) => ({ id: row.id, fingerprint: row.fingerprint });

  it('is a person of the approver rule, under their own session, with the fingerprint they saw', async () => {
    const row = await world.propose();
    for (const by of [world.agent, world.supervisor]) {
      expect(['never', 'level']).toContain((await by.refused('standing.give', yes(row))).reason);
    }
    const wrong = await world.owner.refused('standing.give', { id: row.id, fingerprint: '0'.repeat(64) });
    expect(wrong.reason).toBe('state');
    await world.change('org_settings', { approver_rule: 'admins' });
    expect((await world.member.refused('standing.give', yes(row))).reason).toBe('role');
    await world.admin.ok('standing.give', { ...yes(row), ends_at: iso(90) });
    const given = await world.standingRow(row.id);
    expect(given).toMatchObject({ state: 'active', given_by: people.omar.membershipId });
    expect(given.given_session_id).not.toBeNull();
    expect(given.starts_at).toEqual(world.clock.now());
    expect(given.ends_at.toISOString()).toBe(iso(90));
    expect((await world.owner.refused('standing.give', yes(row))).reason).toBe('state');
    expect(await world.events('standing.given')).toHaveLength(1);
  });

  it('waits for the third example, and refuses while one of them no longer passes', async () => {
    const [first, second, third] = [await world.draft(), await world.draft(), await world.draft()];
    const row = await world.propose({}, [first.id, second.id]);
    expect((await world.owner.refused('standing.give', yes(row))).reason).toBe('state');
    const flagged = await world.draft({ checks: { rulebook: 'fail' } });
    await world.asWorker((desk) => setExamples(desk, row.id, [first.id, second.id, flagged.id]));
    expect(await world.owner.refused('standing.give', yes(row))).toMatchObject({
      reason: 'guardrail',
      field: 'rulebook',
    });
    await world.asWorker((desk) => setExamples(desk, row.id, [first.id, second.id, third.id]));
    await world.owner.ok('standing.give', yes(row));
    await expect(world.asWorker((desk) => setExamples(desk, row.id, []))).rejects.toMatchObject({
      refusal: { reason: 'state' },
    });
  });

  it('refuses an end beyond 90 days, a paused account, and an account with a warning', async () => {
    const row = await world.propose();
    expect((await world.owner.refused('standing.give', { ...yes(row), ends_at: iso(91) })).field).toBe(
      'ends_at',
    );
    await world.change('accounts', { paused_at: world.clock.now() }, world.account.id);
    expect((await world.owner.refused('standing.give', yes(row))).reason).toBe('state');
    await world.change('accounts', { paused_at: null, standing: 'limited' }, world.account.id);
    expect((await world.owner.refused('standing.give', yes(row))).reason).toBe('state');
  });

  it('takes the place of an earlier one of the same scope', async () => {
    const earlier = await world.standing();
    const newer = await world.standing({ hold_minutes: 5 });
    expect(await world.standingRow(earlier.id)).toMatchObject({ state: 'ended', replaced_by_id: newer.id });
  });
});

describe('declining', () => {
  it('needs a reason, and keeps the platform from asking again for 28 days', async () => {
    const row = await world.propose();
    expect((await world.owner.refused('standing.decline', { id: row.id, reason: ' ' })).reason).toBe(
      'invalid',
    );
    await world.owner.ok('standing.decline', { id: row.id, reason: 'Not here' });
    expect(await world.standingRow(row.id)).toMatchObject({ state: 'declined', decline_reason: 'Not here' });
    expect((await world.supervisor.refused('standing.propose', terms({}))).reason).toBe('limit');
    world.clock.advance(29 * day);
    await world.supervisor.ok('standing.propose', terms({}));
  });

  it('does not keep a person from asking again', async () => {
    const row = await world.propose();
    await world.owner.ok('standing.decline', { id: row.id, reason: 'Not here' });
    await world.member.ok('standing.propose', terms({}));
  });
});

describe('tightening', () => {
  it('is allowed to an agent when every value is stricter, and refused when one is wider', async () => {
    const { id } = await world.standing({ caps: { per_day: 1, per_week: 3 }, hold_minutes: 10 });
    const before = await world.standingRow(id);
    for (const [change, field] of [
      [{ caps: { per_week: 4 } }, 'caps.per_week'],
      [{ caps: { per_week: 2 }, budget_cents: 600 }, 'budget_cents'],
      [{ ends_at: iso(40) }, 'ends_at'],
      [{ hold_minutes: 5 }, 'hold_minutes'],
      [{ caps: { per_day: 0 } }, 'caps.per_day'],
      [{ ends_at: iso(-1) }, 'ends_at'],
    ] as const) {
      const refusal = await world.owner.refused('standing.tighten', { id, ...change });
      expect(refusal, field).toMatchObject({ reason: 'invalid', field });
    }
    expect(await world.standingRow(id)).toEqual(before);
    await world.agent.ok('standing.tighten', {
      id,
      caps: { per_week: 2 },
      hold_minutes: 30,
      ends_at: iso(5),
    });
    const strict = await world.standingRow(id);
    expect(strict).toMatchObject({ caps: { per_day: 1, per_week: 2 }, hold_minutes: 30, state: 'active' });
    expect(strict.fingerprint).toBe(before.fingerprint);
  });
});

describe('an earlier end', () => {
  it('stops what would leave after it, and nothing else', async () => {
    const { id } = await world.standing({ caps: { per_day: 1 } });
    const today = await released(id);
    const tomorrow = await released(id);
    await world.agent.ok('standing.tighten', { id, ends_at: iso(1) });
    expect((await world.row(today.id)).state).toBe('approved');
    expect(await world.row(tomorrow.id)).toMatchObject({
      state: 'cancelled',
      cancel_reason: 'Its standing approval now ends before it',
    });
  });

  it('stops the same when a person renews it to a day before the old one', async () => {
    const { id } = await world.standing({ caps: { per_day: 1 } });
    const today = await released(id);
    const tomorrow = await released(id);
    await world.owner.ok('standing.renew', { id, ends_at: iso(1) });
    expect((await world.row(today.id)).state).toBe('approved');
    expect(await world.row(tomorrow.id)).toMatchObject({
      state: 'cancelled',
      cancel_reason: 'Its standing approval now ends before it',
    });
  });
});

describe('pausing, resuming and ending', () => {
  it('cancels what has not left, and only a person starts it again', async () => {
    const { id } = await world.standing({ hold_minutes: 60 });
    const row = await released(id);
    await world.agent.ok('standing.pause', { id, reason: 'Wrong week' });
    expect(await world.row(row.id)).toMatchObject({ state: 'cancelled' });
    expect((await world.member.refused('standing.pause', { id })).reason).toBe('state');
    for (const by of [world.agent, world.supervisor]) {
      expect(['never', 'level']).toContain((await by.refused('standing.resume', { id })).reason);
    }
    await world.member.ok('standing.resume', { id });
    expect(await world.standingRow(id)).toMatchObject({ state: 'active', trip: null, paused_at: null });
    // A resumed one does not bring back what was cancelled.
    expect((await world.row(row.id)).state).toBe('cancelled');
  });

  it('is not resumed before the cause is gone', async () => {
    const { id } = await world.standing({ budget_cents: 1 });
    await world.asWorker((desk) => spend(desk, id, 10_000));
    expect((await world.owner.refused('standing.resume', { id })).reason).toBe('budget');
    const other = await world.standing({ hold_minutes: 1 });
    await world.asWorker((desk) => tripStanding(desk, 'rule_changed', { kind: 'venue', id: world.place.id }));
    expect((await world.owner.refused('standing.resume', { id: other.id })).reason).toBe('state');
    expect(['never', 'level']).toContain(
      (await world.agent.refused('venue.report', { id: world.place.id })).reason,
    );
    await world.owner.ok('venue.report', { id: other.id });
    await world.owner.ok('standing.resume', { id: other.id });
  });

  it('is not resumed before a change of the rule was read that came while it was paused', async () => {
    const { id } = await world.standing();
    const about = { kind: 'venue', id: world.place.id };
    const change = () => world.asWorker((desk) => tripStanding(desk, 'rule_changed', about));
    await world.member.ok('standing.pause', { id, reason: 'Wrong week' });
    expect(await change()).toEqual({ paused: [] });
    expect(await world.standingRow(id)).toMatchObject({
      state: 'paused',
      trip: 'rule_changed',
      trip_record_id: world.place.id,
      pause_reason: expect.stringContaining('Wrong week'),
    });
    expect((await world.owner.refused('standing.resume', { id })).reason).toBe('state');
    await world.owner.ok('venue.report', { id });
    // A second change after the first was read.
    await change();
    expect(await world.standingRow(id)).toMatchObject({ rule_read_at: null, rule_read_by: null });
    expect((await world.owner.refused('standing.resume', { id })).reason).toBe('state');
    await world.owner.ok('venue.report', { id });
    await world.owner.ok('standing.resume', { id });
    expect(await world.events('standing.paused')).toHaveLength(1);
  });

  it('keeps the change of a rule beside another trip', async () => {
    const { id } = await world.standing();
    const item = await released(id);
    const placement = await world.build.row('placements', {
      org_id: world.org_id,
      product_id: world.product.id,
      venue_id: world.place.id,
      approval_id: item.id,
      route: 'api',
      url: 'https://place.example/removed',
      posted_at: world.build.at(),
      posted_by_kind: 'platform',
    });
    await world.asWorker((desk) => tripStanding(desk, 'removed', { kind: 'placement', id: placement.id }));
    await world.asWorker((desk) => tripStanding(desk, 'rule_changed', { kind: 'venue', id: world.place.id }));
    expect(await world.standingRow(id)).toMatchObject({
      state: 'paused',
      trip: 'removed',
      trip_record_kind: 'placement',
      trip_record_id: placement.id,
      rule_read_at: null,
    });
    expect((await world.owner.refused('standing.resume', { id })).reason).toBe('state');
    await world.owner.ok('venue.report', { id });
    await world.owner.ok('standing.resume', { id });
  });

  it('allows review_reply standing approvals with per_day: 5 on google_play', async () => {
    const play = await world.build.row('venues', {
      network: 'google_play',
      name: 'Google Play',
      text_tier: 'draft_ok',
      post_route: 'api',
      reply_route: 'api',
      verify_state: 'verified',
      last_verified_at: world.build.at(),
    });
    const playAccount = await world.build.row('accounts', {
      org_id: world.org_id,
      venue_id: play.id,
      handle: 'play-dev',
      first_used_at: world.build.at(-86_400_000),
    });
    const proposed = await world.owner.ok('standing.propose', {
      product_id: world.product.id,
      kind: 'review_reply',
      venue_id: play.id,
      account_id: playAccount.id,
      scope: {
        listing: { store: 'google_play', product_source_id: null },
        star_range: { from: 4, to: 5 },
        review_kinds: ['praise'],
      },
      caps: { per_day: 5 },
      budget_cents: 1000,
      reason: 'Reply quickly to positive Play reviews',
    });
    expect(proposed.caps).toMatchObject({ per_day: 5 });
  });

  it('ends for good', async () => {
    const { id } = await world.standing({ hold_minutes: 60 });
    const row = await released(id);
    await world.agent.ok('standing.end', { id });
    expect((await world.standingRow(id)).state).toBe('ended');
    expect((await world.row(row.id)).state).toBe('cancelled');
    for (const name of ['standing.resume', 'standing.renew', 'standing.end', 'standing.tighten']) {
      expect((await world.owner.refused(name, { id })).reason, name).toBe('state');
    }
  });
});

describe('its end', () => {
  it('is told 3 days ahead, once, and comes by itself', async () => {
    const { id } = await world.standing();
    const soon = 'standing_approval_ending_soon';
    world.clock.advance(24 * day);
    expect((await world.sweep())(soon)).toEqual([]);
    world.clock.advance(day);
    expect((await world.sweep())(soon)).toEqual([id]);
    expect((await world.sweep())(soon)).toEqual([]);
    world.clock.advance(3 * day);
    expect((await world.sweep())('standing_approval_end')).toEqual([id]);
    expect((await world.standingRow(id)).state).toBe('ended');
    expect(await world.events('standing.ending_soon')).toHaveLength(1);
  });

  it('is moved by a person alone, at most 90 days ahead', async () => {
    const { id } = await world.standing();
    expect(['never', 'level']).toContain((await world.agent.refused('standing.renew', { id })).reason);
    expect((await world.owner.refused('standing.renew', { id, ends_at: iso(91) })).field).toBe('ends_at');
    const soon = { ends_at: new Date(iso(2)), ending_soon_at: world.clock.now() };
    await world.change('standing_approvals', soon, id);
    await world.owner.ok('standing.renew', { id });
    const renewed = await world.standingRow(id);
    expect(renewed.ends_at.toISOString()).toBe(iso(28));
    expect(renewed.ending_soon_at).toBeNull();
  });

  it('comes for a proposal that nobody answered in 28 days', async () => {
    const { id } = await world.propose();
    world.clock.advance(28 * day);
    expect((await world.sweep())('standing_approval_proposal')).toEqual([id]);
    expect((await world.standingRow(id)).state).toBe('ended');
  });
});
