import { codonic, createTestApp, people, type TestApp, tidewater } from '@superseo/api/testing';
import { json } from '@superseo/db';
import { buildDraft } from '@superseo/testing/builders/draft';
import { buildFact, buildNeverSay, buildProduct } from '@superseo/testing/builders/product';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { conforms } from '../../conforms.ts';

let app: TestApp;
let pad: string;
let other: string;
beforeAll(async () => {
  app = await createTestApp();
  pad = (await buildProduct(app.build, { org_id: codonic.id, key: 'pad' })).id;
  other = (await buildProduct(app.build, { org_id: codonic.id, key: 'other' })).id;
});
afterAll(() => app.close());

const proposal = {
  product_id: null as string | null,
  statement: 'Pad opens a file of 2 GB in under a second.',
  source: { place: 'The benchmark page' },
};
/** A fact sheet check that found a claim which no fact holds. */
const failFactSheet = (versionId: string) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .updateTable('guardrail_checks')
      .set({ result: 'fail' })
      .where('draft_version_id', '=', versionId)
      .where('check_key', '=', 'fact_sheet')
      .execute(),
  );
const missing = '00000000-0000-4000-8000-000000000001';

describe('fact.propose', () => {
  test('writes a proposed fact, with who and its source', async () => {
    const fact = await app.as.member.ok('fact.propose', { ...proposal, product_id: pad });
    expect(fact).toMatchObject({
      state: 'proposed',
      product_id: pad,
      is_public: true,
      source: { place: 'The benchmark page', from_outside: false },
      proposed: { by: { name: 'Lin Wei' } },
      confirmed: null,
    });
    expect((await app.events()).at(-1)).toMatchObject({
      name: 'fact.propose',
      record_kind: 'fact',
      record_id: fact.id,
      product_id: pad,
      membership_id: people.lin.membershipId,
    });
  });

  test('names the agent and the person behind it', async () => {
    const fact = await app.agent.operate.ok('fact.propose', proposal);
    expect(fact.proposed.by).toMatchObject({ name: 'Dana Reyes', via: "Dana's coding agent" });
  });

  test('holds a platform agent to its product', async () => {
    const agent = app.platformAgent('supervisor', { productId: pad });
    expect((await agent.ok('fact.propose', { ...proposal, product_id: pad })).proposed.by).not.toBeNull();
    expect(await agent.refused('fact.propose', { ...proposal, product_id: other })).toMatchObject({
      reason: 'scope',
    });
    const foreign = await buildFact(app.build, { org_id: codonic.id, product_id: other, state: 'confirmed' });
    expect(
      await agent.refused('fact.propose', { ...proposal, product_id: pad, replaces_fact_id: foreign.id }),
    ).toMatchObject({ reason: 'scope' });
    // Null is every product, which an agent of one does not speak for. A person does.
    expect(await agent.refused('fact.propose', { ...proposal, product_id: null })).toMatchObject({
      reason: 'scope',
    });
    const never = { kind: 'phrase' as const, value: 'the only one' };
    expect(await agent.refused('fact.never_say_propose', { ...never, product_id: null })).toMatchObject({
      reason: 'scope',
    });
    const { id } = await agent.ok('fact.never_say_propose', { ...never, product_id: pad });
    expect(await app.find('never_say', id)).toMatchObject({ product_id: pad });
  });

  test('refuses a fact with no source, of no product, and a change to one that is not confirmed', async () => {
    expect(await app.as.member.refused('fact.propose', { ...proposal, source: {} })).toMatchObject({
      reason: 'invalid',
      field: 'source',
    });
    expect(await app.as.member.refused('fact.propose', { ...proposal, product_id: missing })).toMatchObject({
      reason: 'not_found',
    });
    expect(
      await app.as.member.refused('fact.propose', { ...proposal, source: { source_id: missing } }),
    ).toMatchObject({ reason: 'not_found' });
    const open = await buildFact(app.build, { org_id: codonic.id });
    expect(
      await app.as.member.refused('fact.propose', { ...proposal, replaces_fact_id: open.id }),
    ).toMatchObject({ reason: 'state' });
  });
});

describe('fact.confirm', () => {
  test('says what it would do, confirms it, and retires the fact it changes', async () => {
    const old = await buildFact(app.build, {
      org_id: codonic.id,
      state: 'confirmed',
      statement: 'It takes 2 s.',
    });
    const fact = await app.as.member.ok('fact.propose', { ...proposal, replaces_fact_id: old.id });
    // Two agent's drafts that missed the fact are checked again, and one that rests on the old one.
    const missed = [
      await buildDraft(app.build, { org_id: codonic.id, product_id: pad }),
      await buildDraft(app.build, { org_id: codonic.id, product_id: other }),
    ];
    for (const { version } of missed) await failFactSheet(version.id);
    const resting = await buildDraft(app.build, { org_id: codonic.id, product_id: pad, fact_ids: [old.id] });
    expect(await app.as.member.call('fact.confirm', { fact_id: fact.id })).toMatchObject({
      status: 'needs_confirm',
      would: { what: expect.stringContaining('2 waiting drafts') },
    });
    expect((await app.find('facts', fact.id))?.state).toBe('proposed');

    const confirmed = await app.as.member.ok('fact.confirm', { fact_id: fact.id });
    expect(confirmed).toMatchObject({
      fact: { state: 'confirmed', confirmed: { by: { name: 'Lin Wei' } } },
      drafts_checked_again: 2,
    });
    expect(await app.find('facts', old.id)).toMatchObject({
      state: 'retired',
      retired_by: people.lin.membershipId,
    });
    expect((await app.find('draft_versions', resting.version.id))?.check_state).toBe('checking');
    expect(app.fakes.release.trips).toContainEqual({
      trip: 'fact_changed',
      record: { kind: 'fact', id: old.id },
    });
  });

  test('is never done twice, and never by a platform agent', async () => {
    const fact = await buildFact(app.build, { org_id: codonic.id, state: 'confirmed' });
    expect(await app.as.member.refused('fact.confirm', { fact_id: fact.id })).toMatchObject({
      reason: 'state',
    });
    const open = await buildFact(app.build, { org_id: codonic.id });
    expect(await app.platformAgent('supervisor').refused('fact.confirm', { fact_id: open.id })).toMatchObject(
      {
        reason: 'never',
      },
    );
  });

  test('two at once: one wins', async () => {
    const fact = await buildFact(app.build, { org_id: codonic.id });
    const answers = await Promise.all(
      ['member', 'admin'].map((role) =>
        app.as[role as 'member' | 'admin'].call('fact.confirm', { fact_id: fact.id }, { confirm: true }),
      ),
    );
    expect(answers.map((answer) => answer.status).sort()).toEqual(['ok', 'refused']);
  });
});

describe('fact.reject and fact.retire', () => {
  test('reject keeps the reason', async () => {
    const fact = await buildFact(app.build, { org_id: codonic.id });
    expect(
      await app.as.member.ok('fact.reject', { fact_id: fact.id, reason: 'It was measured once' }),
    ).toMatchObject({ state: 'rejected', rejected: { reason: 'It was measured once' } });
    expect(await app.as.member.refused('fact.reject', { fact_id: fact.id })).toMatchObject({
      reason: 'invalid',
      field: 'reason',
    });
  });

  test('retire pauses the standing approvals that rest on it', async () => {
    // A product of its own, so that no other draft of this file waits in it.
    const { id: product_id } = await buildProduct(app.build, { org_id: codonic.id });
    const fact = await buildFact(app.build, { org_id: codonic.id, product_id, state: 'confirmed' });
    const { draft, version } = await buildDraft(app.build, {
      org_id: codonic.id,
      product_id,
      fact_ids: [fact.id],
    });
    const standing = await app.build.row('standing_approvals', {
      org_id: codonic.id,
      product_id,
      kind: 'post_api',
      state: 'active',
      venue_id: draft.venue_id,
      route: 'api',
      scope: json({ text_kinds: ['weekly_note'], campaign: null }) as never,
      fingerprint: 'a'.repeat(64),
      caps: json({ per_day: 1 }) as never,
      budget_cents: 500,
      starts_at: app.build.at(),
      ends_at: app.build.at(28 * 86_400_000),
      examples: json(Array(3).fill({ draft_version_id: version.id })) as never,
      proposed_by_kind: 'platform_agent',
      given_by: people.dana.membershipId,
      given_at: app.build.at(),
    });
    expect(await app.as.member.call('fact.retire', { fact_id: fact.id })).toMatchObject({
      status: 'needs_confirm',
      would: { what: expect.stringContaining('1 waiting draft is') },
    });
    expect(await app.as.member.ok('fact.retire', { fact_id: fact.id })).toMatchObject({
      fact: { state: 'retired', retired: { by: { name: 'Lin Wei' } } },
      drafts_checked_again: 1,
      standing_approvals_paused: [standing.id],
    });
    expect((await app.find('standing_approvals', standing.id))?.state).toBe('paused');
  });
});

describe('fact.list', () => {
  test('gives the facts of a product and those of the organization, page by page, newest first', async () => {
    const made: string[] = [];
    for (let n = 0; n < 5; n += 1) {
      made.unshift(
        (
          await buildFact(app.build, {
            org_id: codonic.id,
            product_id: other,
            state: 'retired',
            created_at: app.build.at(n * 1000),
          })
        ).id,
      );
    }
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await app.as.viewer.ok('fact.list', {
        product_id: other,
        states: ['retired'],
        limit: 2,
        ...(cursor === undefined ? {} : { cursor }),
      });
      seen.push(...page.items.filter((row) => row.product_id === other).map((row) => row.id));
      cursor = page.next_cursor ?? undefined;
    } while (cursor !== undefined);
    expect(seen).toEqual(made);
  });

  test('shows the product page', async () => {
    expect(await app.agent.operate.call('fact.list', { product_id: pad })).toMatchObject({
      show: { result: { screen: 'ProductProfile', params: { product: 'pad' } } },
    });
  });
});

describe('the never-say list', () => {
  test('an entry is proposed, confirmed and taken away with a reason', async () => {
    const proposed = await app.as.member.ok('fact.never_say_propose', {
      product_id: null,
      kind: 'phrase',
      value: 'world class',
    });
    expect(proposed.state).toBe('proposed');
    const confirmed = await app.as.member.ok('fact.never_say_add', { entry_id: proposed.id });
    expect(confirmed.entry).toMatchObject({ state: 'confirmed', confirmed: { by: { name: 'Lin Wei' } } });
    expect(await app.as.member.refused('fact.never_say_add', { entry_id: proposed.id })).toMatchObject({
      reason: 'state',
    });
    expect(
      await app.as.member.refused('fact.never_say_remove', { entry_id: proposed.id, reason: 'Fine now' }),
    ).toMatchObject({ reason: 'role', needs: 'admin' });
    expect(
      await app.as.admin.call('fact.never_say_remove', { entry_id: proposed.id, reason: 'Fine now' }),
    ).toMatchObject({ status: 'needs_confirm' });
    await app.as.admin.ok('fact.never_say_remove', { entry_id: proposed.id, reason: 'Fine now' });
    expect(await app.find('never_say', proposed.id)).toBeUndefined();
    expect(await app.audit('fact.never_say_remove')).toContainEqual(
      expect.objectContaining({ outcome: 'ok', reason: 'Fine now', record_id: proposed.id }),
    );
  });

  test('an entry can be added at once, and needs what it stops', async () => {
    expect(
      await app.as.member.ok('fact.never_say_add', { product_id: pad, kind: 'name', value: 'Acme' }),
    ).toMatchObject({ entry: { state: 'confirmed', product_id: pad } });
    expect(await app.as.member.refused('fact.never_say_add', {})).toMatchObject({ reason: 'invalid' });
    for (const name of ['fact.never_say_add', 'fact.never_say_propose'] as const) {
      expect(
        await app.as.member.refused(name, { product_id: pad, kind: 'name', value: 'Acme' }),
      ).toMatchObject({
        reason: 'state',
      });
    }
  });

  test('is listed with the names and the trademarks of the platform', async () => {
    await app.build.row('platform_settings', {
      key: 'trademarks',
      value: JSON.stringify([{ mark: 'iPhone', spelling: 'iPhone', not_in: ['the name of an app'] }]),
      changed_at: app.build.at(),
    });
    await buildNeverSay(app.build, { org_id: tidewater.id, value: 'tide secret' });
    const list = await app.as.viewer.ok('fact.never_say_list', {});
    expect(list.trademarks).toEqual([{ mark: 'iPhone', spelling: 'iPhone', not_in: ['the name of an app'] }]);
    expect(JSON.stringify(list)).not.toContain('tide secret');
  });
});

describe('names', () => {
  test('a list is replaced whole, and the other list stays', async () => {
    await app.as.member.ok('fact.names_set', {
      product_id: pad,
      own_names: ['Codonic Pad', 'Pad'],
      other_products: ['Notepad'],
    });
    expect(await app.as.member.call('fact.names_set', { product_id: pad, own_names: ['Pad'] })).toMatchObject(
      {
        status: 'needs_confirm',
        would: { what: expect.stringContaining('Taken from own names: Codonic Pad') },
      },
    );
    const names = await app.as.member.ok('fact.names_set', { product_id: pad, own_names: ['Pad', 'Pad 2'] });
    expect(names.own_names.map((row) => row.spelling)).toEqual(['Pad', 'Pad 2']);
    expect(names.other_products.map((row) => row.spelling)).toEqual(['Notepad']);
    expect(await app.as.viewer.ok('fact.names_get', { product_id: pad })).toMatchObject({
      own_names: names.own_names,
    });
    expect(await app.as.member.refused('fact.names_set', { product_id: pad })).toMatchObject({
      reason: 'invalid',
    });
  });

  test('nothing to change is no event', async () => {
    const before = (await app.events()).length;
    const answer = await app.as.member.call(
      'fact.names_set',
      { product_id: other, own_names: [] },
      { confirm: true },
    );
    expect(answer.status).toBe('ok');
    expect(answer.event).toBeUndefined();
    expect(await app.events()).toHaveLength(before);
  });
});

const factIn = (state: 'proposed' | 'confirmed') => async (app: TestApp) => ({
  fact_id: (await buildFact(app.build, { org_id: codonic.id, state })).id,
});

conforms('main', 'fact', () => app, {
  'fact.list': () => ({ product_id: pad }),
  'fact.propose': () => ({ ...proposal, product_id: pad }),
  'fact.confirm': factIn('proposed'),
  'fact.reject': async (app) => ({ ...(await factIn('proposed')(app)), reason: 'It is not true' }),
  'fact.retire': factIn('confirmed'),
  'fact.never_say_list': () => ({}),
  'fact.never_say_propose': (app) => ({ product_id: pad, kind: 'phrase', value: `best ${app.build.next()}` }),
  'fact.never_say_add': (app) => ({ product_id: pad, kind: 'phrase', value: `best ${app.build.next()}` }),
  'fact.never_say_remove': async (app) => ({
    entry_id: (await buildNeverSay(app.build, { org_id: codonic.id, state: 'confirmed' })).id,
    reason: 'It is allowed now',
  }),
  'fact.names_get': () => ({ product_id: pad }),
  'fact.names_set': () => ({ product_id: pad, own_names: [`Pad ${app.build.next()}`] }),
});
