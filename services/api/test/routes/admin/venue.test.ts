import { randomUUID } from 'node:crypto';
import { codonic, createTestApp, people, staff, type TestApp, tidewater } from '@superseo/api/testing';
import { type JsonValue, json } from '@superseo/db';
import { buildKnowledgeItem } from '@superseo/testing/builders/knowledge_agents';
import {
  buildOrgVenueOverride,
  buildVenue,
  buildVenueRequest,
  buildVenueVerification,
} from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { conforms } from '../../conforms.ts';

let app: TestApp;
/** The builders take what the database gives back, and an array has to be written as text. */
const stored = (value: JsonValue) => json(value) as never;
const missing = '00000000-0000-4000-8000-000000000001';
const day = 86_400_000;

beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

const ago = (days: number) => new Date(app.clock.now().getTime() - days * day);
const verified = { verify_state: 'verified', last_verified_at: new Date('2027-01-02T09:00:00Z') } as const;
const place = (values: Parameters<typeof buildVenue>[1] = {}) =>
  buildVenue(app.build, { ...verified, ...values });
const tighter = stored({ before: { links_max: 2 }, after: { links_max: 0 } });

const waiting = async () =>
  (
    await buildVenueVerification(app.build, {
      venue_id: (await place({ links_max: 2 })).id,
      result: 'tightened',
      diff: tighter,
    })
  ).id;

conforms('admin', 'venue', () => app, {
  'venue.list': () => ({}),
  'venue.get': async () => ({ venue_id: (await place()).id }),
  'venue.due': () => ({}),
  'venue.request_list': () => ({}),
  'venue.propose': async () => ({ venue_id: (await place()).id, entry: { links_max: 1 } }),
  'venue.verify': async () => ({ venue_id: (await place()).id }),
  'venue.change_approve': async () => ({ change_id: await waiting() }),
  'venue.change_reject': async () => ({
    change_id: await waiting(),
    reason: 'The page says something else.',
  }),
});

describe('venue.list', () => {
  test('answers the entry itself, its schedule, and what organizations have on it as counts', async () => {
    const network = `net-${app.build.next()}`;
    const entry = await place({
      network,
      name: 'A site',
      post_route: 'api',
      text_tier: 'draft_ok',
      tier_reason: 'Its rules allow it',
      community: 'entry',
      pacing: stored({ account_per_week: 2 }),
      verify_every_days: 30,
      automation_rule: 'No automated posts.',
      automation_rule_read_on: '2027-01-02',
      account_risk: 'The account can be closed.',
    });
    await buildOrgVenueOverride(app.build, {
      org_id: codonic.id,
      venue_id: entry.id,
      text_tier: 'brief_only',
      paused_at: app.clock.now(),
    });
    await buildOrgVenueOverride(app.build, {
      org_id: tidewater.id,
      venue_id: entry.id,
      post_route: 'by_hand',
      autopost: stored({
        [randomUUID()]: { by: people.ravi.membershipId, at: app.clock.now().toISOString() },
      }),
    });
    await buildVenueRequest(app.build, { org_id: codonic.id, kind: 'report', venue_id: entry.id });
    const change = await buildVenueVerification(app.build, {
      venue_id: entry.id,
      result: 'loosened',
      diff: tighter,
    });
    const answer = await app.staff.support.ok('venue.list', { networks: [network] });
    expect(answer.items).toMatchObject([
      {
        id: entry.id,
        post_route: 'api',
        text_tier: 'draft_ok',
        tier_reason: 'Its rules allow it',
        pacing: { account_per_week: 2 },
        pacing_in_force: { account_per_day: 1, account_per_week: 2, community: { posts: 1, days: 14 } },
        verification: {
          state: 'verified',
          every_days: 30,
          next_at: '2027-02-01T09:00:00.000Z',
          provisional_since: null,
        },
        is_overdue: false,
        automation_rule: 'No automated posts.',
        automation_rule_read_on: '2027-01-02',
        account_risk: 'The account can be closed.',
        version: 1,
        overrides: { organizations: 2, routes: 1, tighter: 1, paused: 1, posts_as_you: 1 },
        waiting_changes: [change.id],
        open_reports: 1,
      },
    ]);
    expect(JSON.stringify(answer)).not.toMatch(/Codonic|Tidewater/);
    expect(JSON.stringify(answer)).not.toContain(codonic.id);
  });

  test('has the changes that wait, a new place among them, and the dated changes ahead', async () => {
    const entry = await place({ name: 'Tightened' });
    const applied = await buildVenueVerification(app.build, {
      venue_id: entry.id,
      result: 'tightened',
      trigger: 'removal',
      diff: tighter,
      applied_provisionally: true,
      applied_at: ago(1),
      run_id: randomUUID(),
    });
    const fresh = await buildVenueVerification(app.build, {
      venue_id: null,
      result: 'new_entry',
      trigger: 'admin',
      diff: stored({ before: {}, after: { name: 'New Forum', network: 'new_forum' } }),
      proposed_by: staff.admin.identityId,
    });
    const decided = await buildVenueVerification(app.build, {
      venue_id: entry.id,
      result: 'loosened',
      diff: tighter,
      decision: 'rejected',
    });
    const change = (title: string, effective_on: string, more: object = {}) =>
      buildKnowledgeItem(app.build, {
        kind: 'dated_change',
        surface: 'communities',
        title,
        summary: 'What changes',
        effective_on,
        ...more,
      });
    await change('In March', '2027-03-01');
    await change('Today', '2027-01-12');
    await change('Gone by', '2027-01-11');
    await change('Of the stores', '2027-02-01', { surface: 'stores' });
    const answer = await app.staff.support.ok('venue.list', { waiting: true });
    expect(answer.items.map(({ id }) => id)).toContain(entry.id);
    const of = (id: string) => answer.waiting_changes.find((one) => one.id === id);
    expect(of(applied.id)).toMatchObject({
      venue: { id: entry.id },
      name: 'Tightened',
      result: 'tightened',
      trigger: 'removal',
      is_provisional: true,
      diff: [{ field: 'links_max', before: 2, after: 0 }],
      proposed_by: null,
      run_id: applied.run_id,
    });
    expect(of(fresh.id)).toMatchObject({
      venue: null,
      name: 'New Forum',
      is_provisional: false,
      proposed_by: { id: staff.admin.identityId },
      diff: [
        { field: 'name', before: null, after: 'New Forum' },
        { field: 'network', before: null, after: 'new_forum' },
      ],
    });
    expect(of(decided.id)).toBeUndefined();
    expect(answer.dated_changes.map(({ title }) => title)).toEqual(['Today', 'In March']);
  });

  test('filters, and goes on over pages', async () => {
    const network = `net-${app.build.next()}`;
    const names = async (input: object) =>
      (await app.staff.support.ok('venue.list', { networks: [network], ...input })).items.map(
        ({ name }) => name,
      );
    await place({ network, community: 'one', name: 'One', listen_route: 'browser' });
    app.clock.advance(1000);
    await place({ network, community: 'two', name: 'Two', text_tier: 'draft_ok' });
    app.clock.advance(1000);
    await place({ network, community: 'three', name: 'Three', verify_state: 'unverified' });
    expect(await names({})).toEqual(['Three', 'Two', 'One']);
    expect(await names({ route: 'browser' })).toEqual(['One']);
    expect(await names({ text_tiers: ['draft_ok'] })).toEqual(['Two']);
    expect(await names({ verify_states: ['unverified'] })).toEqual(['Three']);
    expect(await names({ q: 'tw' })).toEqual(['Two']);
    expect(await names({ waiting: true })).toEqual([]);
    const first = await app.staff.support.ok('venue.list', { networks: [network], limit: 2 });
    expect(await names({ limit: 2, cursor: first.next_cursor })).toEqual(['One']);
  });

  test('counts for a scoped admin only the organizations in their scope', async () => {
    const network = `net-${app.build.next()}`;
    const entry = await place({ network });
    for (const org_id of [codonic.id, tidewater.id]) {
      await buildOrgVenueOverride(app.build, { org_id, venue_id: entry.id, text_tier: 'brief_only' });
      await buildVenueRequest(app.build, { org_id, kind: 'report', venue_id: entry.id });
    }
    const row = async (caller: typeof app.staff.support) =>
      (await caller.ok('venue.list', { networks: [network] })).items[0];
    expect(await row(app.staff.support)).toMatchObject({ open_reports: 2, overrides: { organizations: 2 } });
    expect(await row(app.staff.scoped)).toMatchObject({ open_reports: 1, overrides: { organizations: 1 } });
  });
});

describe('venue.get', () => {
  test('answers the entry, its checks, and what is proposed with the copy of the pages', async () => {
    const entry = await place({
      works_there: 'A story of one bug',
      rules: stored(['No links']),
      account_gates: stored({ karma: 50 }),
    });
    const old = await buildVenueVerification(app.build, {
      venue_id: entry.id,
      result: 'loosened',
      diff: tighter,
      decision: 'rejected',
      decided_by: staff.admin.identityId,
      decision_note: 'Not on that page',
      finished_at: ago(3),
    });
    app.clock.advance(1000);
    const waiting = await buildVenueVerification(app.build, {
      venue_id: entry.id,
      result: 'tightened',
      diff: tighter,
      applied_provisionally: true,
      applied_at: app.clock.now(),
      pages_read: stored([
        {
          url: 'https://a.example/rules',
          read_at: '2027-01-12T08:00:00Z',
          capture_key: 'platform/rulebook/one',
        },
        { url: 'https://a.example/faq' },
        // Never a customer's file, whatever a row says.
        { url: 'https://a.example/x', capture_key: `org/${codonic.id}/capture/one` },
      ]),
    });
    const answer = await app.staff.support.ok('venue.get', { venue_id: entry.id });
    expect(answer.venue).toMatchObject({
      id: entry.id,
      works_there: 'A story of one bug',
      rules: [{ text: 'No links', source_url: null }],
      account_gates: { karma: 50 },
      waiting_changes: [waiting.id],
    });
    expect(answer.checks.map(({ id }) => id)).toEqual([waiting.id, old.id]);
    expect(answer.checks[1]).toMatchObject({
      decision: 'rejected',
      decided_by: { id: staff.admin.identityId },
      decision_note: 'Not on that page',
      is_provisional: false,
    });
    expect(answer.proposed).toMatchObject([
      {
        id: waiting.id,
        is_provisional: true,
        diff: [{ field: 'links_max', before: 2, after: 0 }],
        pages_read: [
          { url: 'https://a.example/rules', read_at: '2027-01-12T08:00:00.000Z' },
          { url: 'https://a.example/faq', read_at: null, capture_url: null },
          { url: 'https://a.example/x', capture_url: null },
        ],
      },
    ]);
    expect(answer.proposed[0]?.pages_read[0]?.capture_url).toContain('platform/rulebook/one');
    // By the change, that one alone. One that is decided is proposed no more.
    const byOld = await app.staff.support.ok('venue.get', { change_id: old.id });
    expect(byOld).toMatchObject({ venue: { id: entry.id }, proposed: [] });
    const byChange = await app.staff.support.ok('venue.get', { change_id: waiting.id });
    expect(byChange.proposed.map(({ id }) => id)).toEqual([waiting.id]);
  });

  test('has the rule that an organization reported, in its words, and not who reported it', async () => {
    const entry = await place();
    const reported = await buildVenueRequest(app.build, {
      org_id: codonic.id,
      kind: 'report',
      venue_id: entry.id,
      detail: 'Vendors post on Fridays only.',
      url: 'https://a.example/wiki/rules',
    });
    await buildVenueRequest(app.build, {
      org_id: tidewater.id,
      kind: 'report',
      venue_id: entry.id,
      detail: 'Settled long ago.',
      state: 'answered',
    });
    const answer = await app.staff.support.call('venue.get', { venue_id: entry.id });
    expect(answer).toMatchObject({
      status: 'ok',
      data: {
        reports: [
          {
            id: reported.id,
            url: 'https://a.example/wiki/rules',
            asked_at: reported.created_at.toISOString(),
            has_words: true,
          },
        ],
      },
      outside: [{ source: `venue_request:${reported.id}`, text: 'Vendors post on Fridays only.' }],
    });
    const { outside: _words, ...rest } = answer as { outside: unknown };
    expect(JSON.stringify(rest)).not.toContain('Fridays');
    expect(JSON.stringify(answer)).not.toMatch(new RegExp(`Settled|Codonic|Tidewater|${codonic.id}`));
    // The list has them too, beside the counts.
    const list = await app.staff.support.call('venue.request_list', { kind: 'report', limit: 200 });
    if (list.status !== 'ok') throw new Error('It was refused');
    expect(list.data.items.find(({ venue }) => venue?.id === entry.id)?.details).toMatchObject([
      { id: reported.id, has_words: true },
    ]);
    expect(JSON.stringify(list)).toContain('Vendors post on Fridays only.');
  });

  test('answers a proposed new place, which has no entry', async () => {
    const fresh = await buildVenueVerification(app.build, {
      venue_id: null,
      result: 'new_entry',
      diff: stored({ before: {}, after: { name: 'New Forum' } }),
    });
    expect(await app.staff.support.ok('venue.get', { change_id: fresh.id })).toMatchObject({
      venue: null,
      proposed: [{ id: fresh.id, result: 'new_entry' }],
      checks: [{ id: fresh.id }],
    });
  });

  test('refuses what is not there, and both or neither of the ids', async () => {
    const refused = (input: object) => app.staff.support.refused('venue.get', input);
    expect(await refused({ venue_id: missing })).toMatchObject({ reason: 'not_found' });
    expect(await refused({ change_id: missing })).toMatchObject({ reason: 'not_found' });
    expect(await refused({})).toMatchObject({ reason: 'invalid', field: 'venue_id' });
    expect(await refused({ venue_id: missing, change_id: missing })).toMatchObject({ reason: 'invalid' });
  });
});

describe('venue.due', () => {
  test('has what is due longest first, then what was never verified, over pages', async () => {
    const due = (name: string, days: number) => place({ name, verify_state: 'due', due_at: ago(days) });
    const recent = await due('Recent', 14);
    const longest = await due('Longest', 15);
    const never = await place({ name: 'Never', verify_state: 'unverified', last_verified_at: null });
    const fine = await place({ name: 'Fine' });
    const mine = new Set([recent.id, longest.id, never.id, fine.id]);
    const seen: { name: string; is_overdue: boolean }[] = [];
    let cursor: string | undefined;
    do {
      const page = await app.staff.support.ok('venue.due', { limit: 1, ...(cursor ? { cursor } : {}) });
      expect(page.items.length).toBeLessThanOrEqual(1);
      seen.push(...page.items.filter(({ id }) => mine.has(id)));
      cursor = page.next_cursor ?? undefined;
    } while (cursor !== undefined);
    expect(seen.map(({ name, is_overdue }) => [name, is_overdue])).toEqual([
      ['Longest', true],
      ['Recent', false],
      ['Never', false],
    ]);
    const only = await app.staff.support.ok('venue.due', { states: ['due'], limit: 200 });
    expect(only.items.map(({ name }) => name)).toEqual(['Longest', 'Recent']);
    expect(await app.staff.support.refused('venue.due', { cursor: 'x' })).toMatchObject({ field: 'cursor' });
  });
});

describe('venue.request_list', () => {
  test('counts the places that were asked for, and names no organization', async () => {
    const asked = (org_id: string, name: string, url: string | null = null, more: object = {}) =>
      buildVenueRequest(app.build, { org_id, name, url, ...more });
    await asked(codonic.id, 'Tiny Forum', 'https://www.tiny.example/');
    app.clock.advance(1000);
    const newest = await asked(tidewater.id, 'The tiny one', 'http://tiny.example');
    await asked(codonic.id, 'By Name');
    await asked(codonic.id, 'by name');
    await asked(codonic.id, 'Answered', null, { state: 'answered' });
    const entry = await place({ name: 'Reported' });
    await asked(codonic.id, 'Reported', null, { kind: 'report', venue_id: entry.id });

    const first = await app.staff.support.ok('venue.request_list', { limit: 1 });
    expect(first.items).toMatchObject([
      {
        id: newest.id,
        venue: null,
        name: 'The tiny one',
        url: 'http://tiny.example',
        organizations: 2,
        requests: 2,
        last_asked_at: newest.created_at.toISOString(),
      },
    ]);
    expect(Date.parse(first.items[0]?.first_asked_at ?? '')).toBe(newest.created_at.getTime() - 1000);
    const second = await app.staff.support.ok('venue.request_list', { cursor: first.next_cursor ?? '' });
    expect(second.items).toMatchObject([{ organizations: 1, requests: 2 }]);
    expect(second.items[0]?.name.toLowerCase()).toBe('by name');
    expect(second.next_cursor).toBeNull();
    expect(JSON.stringify([first, second])).not.toMatch(/Codonic|Tidewater/);

    const answered = await app.staff.support.ok('venue.request_list', { state: 'answered' });
    expect(answered.items.map(({ name }) => name)).toEqual(['Answered']);
    const reports = await app.staff.support.ok('venue.request_list', { kind: 'report', limit: 200 });
    expect(reports.items.find(({ venue }) => venue?.id === entry.id)).toMatchObject({ requests: 1 });
    const scoped = await app.staff.scoped.ok('venue.request_list', {});
    expect(scoped.items.every(({ organizations }) => organizations === 1)).toBe(true);
  });
});
