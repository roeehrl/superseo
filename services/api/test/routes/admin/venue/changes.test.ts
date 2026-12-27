import { codonic, createTestApp, people, staff, type TestApp, tidewater } from '@superseo/api/testing';
import { type JsonValue, json } from '@superseo/db';
import { buildStandingApproval } from '@superseo/testing/builders/draft';
import { buildProduct } from '@superseo/testing/builders/product';
import {
  buildOrgVenueOverride,
  buildProductVenue,
  buildVenue,
  buildVenueRequest,
  buildVenueVerification,
} from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { asJob } from '../../../../src/domain/machines/call.ts';
import { deskFor } from '../../../../src/domain/release/index.ts';
import { carryChange, comparedWith } from '../../../../src/domain/venues/index.ts';

let app: TestApp;
const stored = (value: JsonValue) => json(value) as never;
const missing = '00000000-0000-4000-8000-000000000001';
const day = 86_400_000;

beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

const ago = (days: number) => new Date(app.clock.now().getTime() - days * day);
const place = (values: Parameters<typeof buildVenue>[1] = {}) =>
  buildVenue(app.build, { verify_state: 'verified', last_verified_at: ago(10), links_max: 2, ...values });
/** An edit from the given number of links to another, that a check found. */
const change = (venue_id: string | null, after: JsonValue, values: object = {}) =>
  buildVenueVerification(app.build, {
    venue_id,
    trigger: 'schedule',
    result: 'tightened',
    diff: stored({ before: { links_max: 2 }, after }),
    pages_read: stored([{ url: 'https://a.example/rules' }]),
    ...values,
  });
const tied = async (venue_id: string, org_id: string) => {
  const { id: product_id } = await buildProduct(app.build, { org_id });
  await buildProductVenue(app.build, { org_id, product_id, venue_id });
  return product_id;
};
const eventsOf = async (id: string) => {
  const owners = { platform: null, codonic: codonic.id, tidewater: tidewater.id };
  const found: string[] = [];
  for (const [owner, orgId] of Object.entries(owners))
    for (const event of await app.events(orgId))
      if (event.record_id === id) found.push(`${event.name} ${owner}`);
  return found.sort();
};
const carried = (id: string) =>
  app.fakes.jobs
    .of('venue.apply_change')
    .filter(({ payload }) => (payload as { venue_verification_id: string }).venue_verification_id === id);

describe('whether a change is stricter', () => {
  test('by every rule that a check tests', async () => {
    const entry = await place({
      post_route: 'api',
      reply_route: 'by_hand',
      text_tier: 'assisted_draft',
      self_promotion: 'limited',
      pacing: stored({ account_per_day: 2, community: { posts: 2, days: 30 } }),
      account_gates: stored({ age_days: 30 }),
    });
    const is = (after: Record<string, unknown>) => comparedWith(entry, after);
    expect(is({ post_route: 'by_hand' })).toBe('tightened');
    expect(is({ reply_route: 'api' })).toBe('loosened');
    expect(is({ text_tier: 'brief_only' })).toBe('tightened');
    expect(is({ text_tier: 'draft_ok' })).toBe('loosened');
    expect(is({ self_promotion: 'banned' })).toBe('tightened');
    expect(is({ self_promotion: 'welcome' })).toBe('loosened');
    expect(is({ links_max: 1 })).toBe('tightened');
    expect(is({ links_max: null })).toBe('loosened');
    expect(is({ pacing: { account_per_day: 1, community: { posts: 2, days: 30 } } })).toBe('tightened');
    expect(is({ pacing: { account_per_day: 2, community: { posts: 1, days: 7 } } })).toBe('loosened');
    expect(is({ account_gates: { age_days: 60 } })).toBe('tightened');
    expect(is({ account_gates: {} })).toBe('loosened');
    expect(is({ disclosure_ai: { required: true } })).toBe('tightened');
    expect(is({ title_form: 'Show: ' })).toBe('tightened');
    expect(is({ name: 'Another name' })).toBe('pending');
    // What was allowed may not be any more.
    expect(is({ links_max: 1, text_tier: 'draft_ok' })).toBe('tightened');
  });
});

describe('venue.propose', () => {
  test('keeps what the edit changes, and nothing of it holds yet', async () => {
    const venue = await place({ name: 'A forum' });
    const asked = { venue_id: venue.id, entry: { links_max: 0, name: 'A forum' } };
    const proposed = await app.staff.admin.ok('venue.propose', asked);
    expect(await app.find('venue_verifications', proposed.id)).toMatchObject({
      venue_id: venue.id,
      trigger: 'admin',
      result: 'tightened',
      diff: { before: { links_max: 2 }, after: { links_max: 0 } },
      proposed_by: staff.admin.identityId,
      decision: null,
      applied_at: null,
    });
    expect(await app.find('venues', venue.id)).toMatchObject({ links_max: 2, version: venue.version });
    // The same edit waits once.
    expect((await app.staff.admin.ok('venue.propose', asked)).id).toBe(proposed.id);
    expect((await app.staff.admin.ok('venue.propose', { ...asked, entry: { links_max: 1 } })).id).not.toBe(
      proposed.id,
    );
  });

  test('takes the word of the person that it is stricter', async () => {
    const venue = await place();
    const { id } = await app.staff.admin.ok('venue.propose', {
      venue_id: venue.id,
      entry: { works_there: 'Only on Saturdays' },
      is_stricter: true,
    });
    expect(await app.find('venue_verifications', id)).toMatchObject({ result: 'tightened' });
  });

  test('makes a change that waits stricter when a person says so of the same edit', async () => {
    const venue = await place();
    const asked = { venue_id: venue.id, entry: { works_there: 'Only on Mondays' } };
    const { id } = await app.staff.admin.ok('venue.propose', asked);
    expect(await app.find('venue_verifications', id)).not.toMatchObject({ result: 'tightened' });
    const again = await app.staff.admin.ok('venue.propose', { ...asked, is_stricter: true });
    expect(again.id).toBe(id);
    expect(await app.find('venue_verifications', id)).toMatchObject({ result: 'tightened' });
    // Without the word a third time it stays so.
    await app.staff.admin.ok('venue.propose', asked);
    expect(await app.find('venue_verifications', id)).toMatchObject({ result: 'tightened' });
  });

  test('proposes a new place, and a community only where its network is', async () => {
    const network = `net_${app.build.next()}`;
    const { id } = await app.staff.admin.ok('venue.propose', { network, entry: { name: 'New' } });
    expect(await app.find('venue_verifications', id)).toMatchObject({
      venue_id: null,
      result: 'new_entry',
      diff: { before: {}, after: { network, community: null, name: 'New' } },
    });
    expect(
      await app.staff.admin.refused('venue.propose', { network, community: 'one', entry: { name: 'One' } }),
    ).toMatchObject({ reason: 'invalid', field: 'network' });
    const known = await place({ network: `net_${app.build.next()}` });
    expect(
      await app.staff.admin.refused('venue.propose', { network: known.network, entry: { name: 'Again' } }),
    ).toMatchObject({ reason: 'state', next: { text: expect.stringContaining(known.id) } });
  });

  test('refuses an edit that changes nothing, and an entry that is not there', async () => {
    const venue = await place();
    expect(
      await app.staff.admin.refused('venue.propose', { venue_id: venue.id, entry: { links_max: 2 } }),
    ).toMatchObject({ reason: 'invalid', field: 'entry' });
    expect(
      await app.staff.admin.refused('venue.propose', { venue_id: missing, entry: { links_max: 1 } }),
    ).toMatchObject({ reason: 'not_found' });
  });
});

describe('venue.verify', () => {
  test('has the entry read, and says what that costs at most', async () => {
    const venue = await place({ verify_state: 'due', due_at: ago(1) });
    const answer = await app.staff.admin.ok('venue.verify', { venue_id: venue.id });
    expect(answer).toMatchObject({
      venue: { id: venue.id },
      verification: { state: 'due' },
      queued_at: app.clock.now().toISOString(),
    });
    expect(answer.cost_most_micros).toBeGreaterThan(0);
    expect(app.fakes.jobs.of('research.verify')).toContainEqual(
      expect.objectContaining({
        payload: { venue_id: venue.id, trigger: 'admin' },
        key: `research.verify:${venue.id}`,
      }),
    );
    expect(await app.staff.admin.refused('venue.verify', { venue_id: missing })).toMatchObject({
      reason: 'not_found',
    });
  });
});

describe('venue.change_approve', () => {
  test('says what changes, and then changes it for everybody', async () => {
    const venue = await place({ name: 'A forum', verify_state: 'due', due_at: ago(1) });
    await tied(venue.id, codonic.id);
    await tied(venue.id, tidewater.id);
    const report = await buildVenueRequest(app.build, {
      org_id: tidewater.id,
      kind: 'report',
      venue_id: venue.id,
      created_at: ago(3),
    });
    const later = await buildVenueRequest(app.build, {
      org_id: codonic.id,
      kind: 'report',
      venue_id: venue.id,
      created_at: ago(-1),
    });
    const { id } = await change(venue.id, { links_max: 0 }, { created_at: ago(1) });
    const question = await app.staff.admin.call(
      'venue.change_approve',
      { change_id: id },
      { confirm: false },
    );
    expect(question.status).toBe('needs_confirm');
    expect(JSON.stringify(question)).toContain('links max from 2 to 0');
    expect(JSON.stringify(question)).toContain('each standing approval');
    expect(await app.find('venues', venue.id)).toMatchObject({ links_max: 2 });

    const answer = await app.staff.admin.ok('venue.change_approve', {
      change_id: id,
      note: 'Read it myself',
    });
    expect(answer).toMatchObject({
      change: { id, decision: 'approved' },
      venue: { id: venue.id },
      requests_answered: 1,
    });
    expect(await app.find('venues', venue.id)).toMatchObject({
      links_max: 0,
      version: venue.version + 1,
      verify_state: 'verified',
      due_at: null,
    });
    expect(await app.find('venue_verifications', id)).toMatchObject({
      decision: 'approved',
      decided_by: staff.admin.identityId,
      decision_note: 'Read it myself',
      applied_at: app.clock.now(),
    });
    expect(await eventsOf(venue.id)).toEqual([
      'venue.changed codonic',
      'venue.changed platform',
      'venue.changed tidewater',
      'venue.verified codonic',
      'venue.verified platform',
      'venue.verified tidewater',
    ]);
    expect(await app.find('venue_requests', report.id)).toMatchObject({
      state: 'answered',
      answer: expect.stringContaining('A forum'),
    });
    expect(await app.find('venue_requests', later.id)).toMatchObject({ state: 'asked' });
    expect(carried(id)).toMatchObject([{ payload: { venue_verification_id: id, stage: 'decided' } }]);
    expect(await app.staff.admin.refused('venue.change_approve', { change_id: id })).toMatchObject({
      reason: 'state',
    });
  });

  test('keeps a provisional one that holds already, without a second version', async () => {
    const venue = await place({ links_max: 0, provisional_since: ago(2) });
    const { id } = await change(
      venue.id,
      { links_max: 0 },
      { applied_provisionally: true, applied_at: ago(2), finished_at: ago(2) },
    );
    const question = await app.staff.admin.call(
      'venue.change_approve',
      { change_id: id },
      { confirm: false },
    );
    expect(JSON.stringify(question)).toContain('provisional');
    await app.staff.admin.ok('venue.change_approve', { change_id: id });
    expect(await app.find('venues', venue.id)).toMatchObject({
      version: venue.version,
      provisional_since: null,
    });
    expect(await app.find('venue_verifications', id)).toMatchObject({ applied_at: ago(2) });
  });

  test('adds a new place, and answers those who asked for it', async () => {
    const network = `net_${app.build.next()}`;
    const host = `forum-${app.build.next()}.example`;
    const asked = await buildVenueRequest(app.build, {
      org_id: codonic.id,
      kind: 'add',
      name: 'Another name',
      url: `https://www.${host}/`,
    });
    const { id } = await app.staff.admin.ok('venue.propose', {
      network,
      entry: { name: 'New forum', url: `https://${host}`, links_max: 1 },
    });
    const question = await app.staff.admin.call(
      'venue.change_approve',
      { change_id: id },
      { confirm: false },
    );
    expect(JSON.stringify(question)).toContain('joins the rulebook');
    const answer = await app.staff.admin.ok('venue.change_approve', {
      change_id: id,
      answer: 'It is there.',
    });
    expect(answer).toMatchObject({ venue: { name: 'New forum', network }, requests_answered: 1 });
    expect(await app.find('venues', answer.venue?.id ?? '')).toMatchObject({
      links_max: 1,
      verify_state: 'verified',
    });
    expect(await app.find('venue_requests', asked.id)).toMatchObject({
      state: 'answered',
      answer: 'It is there.',
    });
    expect(await app.find('venue_verifications', id)).toMatchObject({ venue_id: answer.venue?.id });
    expect(carried(id)).toHaveLength(0);
  });

  test('refuses an edit of an entry that moved on, and a check without a change', async () => {
    const venue = await place();
    const { id } = await change(venue.id, { links_max: 1 });
    await app.staff.admin.ok('venue.change_approve', {
      change_id: (await change(venue.id, { links_max: 0 })).id,
    });
    for (const confirm of [false, true]) {
      const answer = await app.staff.admin.call('venue.change_approve', { change_id: id }, { confirm });
      expect(answer).toMatchObject({
        status: 'refused',
        refusal: { reason: 'state', next: { text: expect.stringContaining('links max') } },
      });
    }
    const none = await buildVenueVerification(app.build, { venue_id: venue.id, result: 'no_change' });
    expect(await app.staff.admin.refused('venue.change_approve', { change_id: none.id })).toMatchObject({
      reason: 'state',
    });
    const wrong = await change(venue.id, { no_such_field: 1 });
    expect(await app.staff.admin.refused('venue.change_approve', { change_id: wrong.id })).toMatchObject({
      reason: 'state',
      next: { operation: 'venue.propose' },
    });
    expect(await app.staff.admin.refused('venue.change_approve', { change_id: missing })).toMatchObject({
      reason: 'not_found',
    });
  });
});

describe('venue.change_reject', () => {
  test('takes a provisional rule back, but not what was changed since', async () => {
    const venue = await place({ links_max: 0, tags: ['new'], provisional_since: ago(2) });
    await tied(venue.id, codonic.id);
    const { id } = await change(venue.id, null, {
      diff: stored({ before: { links_max: 2, tags: ['old'] }, after: { links_max: 0, tags: ['other'] } }),
      applied_provisionally: true,
      applied_at: ago(2),
      finished_at: ago(2),
    });
    const answer = await app.staff.admin.ok('venue.change_reject', { change_id: id, reason: 'Misread' });
    expect(answer).toMatchObject({ was_undone: true, change: { decision: 'rejected' } });
    expect(await app.find('venues', venue.id)).toMatchObject({
      links_max: 2,
      tags: ['new'],
      version: venue.version + 1,
      provisional_since: null,
    });
    expect(await app.find('venue_verifications', id)).toMatchObject({ decision_note: 'Misread' });
    expect(carried(id)).toHaveLength(1);
  });

  test('closes the review of an entry that was due, and leaves it due for an edit that nobody read', async () => {
    const venue = await place({ verify_state: 'due', due_at: ago(1) });
    const { id: edit } = await app.staff.admin.ok('venue.propose', {
      venue_id: venue.id,
      entry: { links_max: 1 },
    });
    expect(
      await app.staff.admin.ok('venue.change_reject', { change_id: edit, reason: 'No source' }),
    ).toMatchObject({ was_undone: false, requests_answered: 0 });
    expect(await app.find('venues', venue.id)).toMatchObject({ verify_state: 'due' });
    const { id } = await change(venue.id, { links_max: 0 });
    await app.staff.admin.ok('venue.change_reject', { change_id: id, reason: 'Misread' });
    expect(await app.find('venues', venue.id)).toMatchObject({
      verify_state: 'verified',
      links_max: 2,
      version: venue.version,
    });
    expect(carried(id)).toHaveLength(0);
  });

  test('answers those who asked for a new place only with an answer', async () => {
    const reject = async (more: object) => {
      const name = `Asked for ${app.build.next()}`;
      const request = await buildVenueRequest(app.build, { org_id: codonic.id, name });
      const { id } = await app.staff.admin.ok('venue.propose', {
        network: `net_${app.build.next()}`,
        entry: { name },
      });
      const answer = await app.staff.admin.ok('venue.change_reject', {
        change_id: id,
        reason: 'Wrong address',
        ...more,
      });
      expect(answer.venue).toBeNull();
      return app.find('venue_requests', request.id);
    };
    expect(await reject({})).toMatchObject({ state: 'asked' });
    expect(await reject({ answer: 'It is closed to vendors.' })).toMatchObject({
      state: 'answered',
      answer: 'It is closed to vendors.',
    });
  });
});

describe('the reports of an entry, when an edit of our own is decided', () => {
  test.each(['venue.change_approve', 'venue.change_reject'] as const)(
    '%s answers them with an answer, and leaves them open without one',
    async (operation) => {
      const decided = async (more: object) => {
        const venue = await place();
        const report = await buildVenueRequest(app.build, {
          org_id: codonic.id,
          kind: 'report',
          venue_id: venue.id,
          created_at: ago(1),
        });
        const { id } = await app.staff.admin.ok('venue.propose', {
          venue_id: venue.id,
          entry: { links_max: 1 },
        });
        const answer = await app.staff.admin.ok(operation, {
          change_id: id,
          ...(operation === 'venue.change_reject' ? { reason: 'No source' } : {}),
          ...more,
        } as never);
        const { requests_answered } = answer as { requests_answered: number };
        return { requests_answered, request: await app.find('venue_requests', report.id) };
      };
      expect(await decided({})).toMatchObject({ requests_answered: 0, request: { state: 'asked' } });
      expect(await decided({ answer: 'We read the page again.' })).toMatchObject({
        requests_answered: 1,
        request: { state: 'answered', answer: 'We read the page again.' },
      });
    },
  );
});

describe('an answer to what organizations asked', () => {
  const log = (org_id: string) =>
    app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.selectFrom('access_log').selectAll().where('org_id', '=', org_id).execute(),
    );
  /** What one call left in the log of an organization. */
  const added = async (org_id: string, before: readonly { id: string }[]) =>
    (await log(org_id)).filter(({ id }) => !before.some((row) => row.id === id));

  test.each(['venue.change_approve', 'venue.change_reject'] as const)(
    '%s stands once in the access log of each organization that is answered, and its page reads again',
    async (operation) => {
      const venue = await place({ name: 'A forum' });
      // Codonic has a product there and hears of the decision by that too. Tidewater only reported.
      await tied(venue.id, codonic.id);
      const report = (org_id: string) =>
        buildVenueRequest(app.build, { org_id, kind: 'report', venue_id: venue.id, created_at: ago(1) });
      const reports = [await report(codonic.id), await report(codonic.id), await report(tidewater.id)];
      const { id: change_id } = await app.staff.admin.ok('venue.propose', {
        venue_id: venue.id,
        entry: { links_max: 1 },
      });
      const before = new Map([
        [codonic.id, await log(codonic.id)],
        [tidewater.id, await log(tidewater.id)],
      ]);
      const given = { change_id, answer: 'We read the page again.', reason: 'No source' };
      const { reason: _none, ...approved } = given;
      const { requests_answered } = (await app.staff.admin.ok(
        operation,
        (operation === 'venue.change_reject' ? given : approved) as never,
      )) as { requests_answered: number };
      expect(requests_answered).toBe(3);

      for (const org of [codonic, tidewater]) {
        const rows = await added(org.id, before.get(org.id) ?? []);
        expect(rows, org.name).toMatchObject([
          {
            kind: 'admin_operation',
            operation,
            record_kind: 'venue_request',
            subject: 'A forum',
            caller_kind: 'person',
            identity_id: staff.admin.identityId,
            person_name: staff.admin.name,
            login_id: null,
          },
        ]);
        const own = reports.filter(({ org_id }) => org_id === org.id).map(({ id }) => id);
        expect(own).toContain(rows[0]?.record_id);
        expect(JSON.stringify(rows), 'names and ids, never what was written').not.toContain(given.answer);
      }
      const events = await eventsOf(venue.id);
      const heard = (org: string) => events.filter((event) => event.endsWith(org));
      expect(heard('codonic')).toHaveLength(1);
      expect(heard('tidewater')).toEqual(['venue.verified tidewater']);
    },
  );

  test("names the agent too, and a decision that answers nobody is in nobody's log", async () => {
    const venue = await place();
    const report = await buildVenueRequest(app.build, {
      org_id: tidewater.id,
      kind: 'report',
      venue_id: venue.id,
      created_at: ago(1),
    });
    const before = await log(tidewater.id);
    const decide = async (more: object) => {
      const { id } = await app.staff.admin.ok('venue.propose', {
        venue_id: venue.id,
        entry: { links_max: Object.keys(more).length },
      });
      await app.staffAgent.administer.ok('venue.change_approve', { change_id: id, ...more });
      return added(tidewater.id, before);
    };
    expect(await decide({})).toEqual([]);
    expect(await decide({ answer: 'It is so.' })).toMatchObject([
      {
        record_id: report.id,
        caller_kind: 'person_agent',
        client_name: "The platform owner's coding agent",
        login_id: expect.any(String),
      },
    ]);
  });

  test('answers a refused new place, which has no entry that an event could name', async () => {
    const network = `net_${app.build.next()}`;
    const asked = await buildVenueRequest(app.build, {
      org_id: tidewater.id,
      kind: 'add',
      name: `Place ${network}`,
    });
    const { id } = await app.staff.admin.ok('venue.propose', {
      network,
      entry: { name: `Place ${network}` },
    });
    const events = (await app.events(tidewater.id)).length;
    const before = await log(tidewater.id);
    await app.staff.admin.ok('venue.change_reject', {
      change_id: id,
      reason: 'Closed',
      answer: 'It is closed.',
    });
    expect(await added(tidewater.id, before)).toMatchObject([
      { operation: 'venue.change_reject', record_id: asked.id, subject: `Place ${network}` },
    ]);
    expect(await app.events(tidewater.id)).toHaveLength(events);
  });
});

describe('what a change means in an organization', () => {
  const carry = (id: string, stage: 'applied' | 'decided', orgId = codonic.id) => {
    const { api } = app.main;
    const { database, clock, ids, ports, config } = api;
    return asJob(
      { database, clock, ids, jobs: ports.jobs },
      { server: 'main', orgId, jobKind: 'venue.apply_change' },
      (call) =>
        carryChange(deskFor(call, ports.machines, config.hard), ports.guardrails, {
          venue_verification_id: id,
          stage,
        }),
    );
  };
  const standing = async (venue_id: string) =>
    buildStandingApproval(app.build, {
      org_id: codonic.id,
      product_id: await tied(venue_id, codonic.id),
      venue_id,
      state: 'active',
      given_at: ago(9),
      starts_at: ago(9),
      given_by: people.omar.membershipId,
      examples: stored(['a', 'b', 'c']),
    });

  test('a stricter rule pauses the standing approvals and asks about the own rule, once', async () => {
    const venue = await place({ name: 'A forum' });
    const approval = await standing(venue.id);
    const own = await buildOrgVenueOverride(app.build, {
      org_id: codonic.id,
      venue_id: venue.id,
      text_tier: 'brief_only',
      created_at: ago(5),
    });
    const { id } = await change(venue.id, { links_max: 0 });
    // Before a decision nothing holds.
    expect(await carry(id, 'decided')).toBeNull();
    await app.staff.admin.ok('venue.change_approve', { change_id: id });
    expect(await carry(id, 'decided')).toMatchObject({ standing_paused: [approval.id], reviews_asked: 1 });
    expect(await app.find('standing_approvals', approval.id)).toMatchObject({
      state: 'paused',
      trip: 'rule_changed',
    });
    expect(await app.find('org_venue_overrides', own.id)).toMatchObject({
      review_asked_at: app.clock.now(),
    });
    const asked = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.selectFrom('tasks').select(['kind', 'state']).where('record_id', '=', own.id).execute(),
    );
    expect(asked).toEqual([{ kind: 'knowledge.override_review', state: 'needs_person' }]);
    expect(await carry(id, 'decided')).toMatchObject({ standing_paused: [], reviews_asked: 0 });
    // The other organization has nothing there.
    expect(await carry(id, 'decided', tidewater.id)).toMatchObject({ standing_paused: [], reviews_asked: 0 });
  });

  test('a looser rule pauses nothing, and a decision about a provisional one repeats nothing', async () => {
    const looser = await place();
    const first = await standing(looser.id);
    const { id } = await change(looser.id, { links_max: 5 }, { result: 'loosened' });
    await app.staff.admin.ok('venue.change_approve', { change_id: id });
    expect(await carry(id, 'decided')).toMatchObject({ standing_paused: [] });
    expect(await app.find('standing_approvals', first.id)).toMatchObject({ state: 'active' });

    const venue = await place({ links_max: 0 });
    const second = await standing(venue.id);
    const provisional = await change(
      venue.id,
      { links_max: 0 },
      { applied_provisionally: true, applied_at: ago(1), finished_at: ago(1) },
    );
    expect(await carry(provisional.id, 'decided')).toMatchObject({ standing_paused: [] });
    expect(await carry(provisional.id, 'applied')).toMatchObject({ standing_paused: [second.id] });
  });
});
