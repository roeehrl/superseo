import { codonic, tidewater } from '@superseo/api/testing';
import { ConnectorError } from '@superseo/connectors';
import {
  buildKnowledgeItem,
  buildKnowledgeSource,
  buildKnowledgeSupport,
  buildLearningProposal,
} from '@superseo/testing/builders/knowledge_agents';
import { buildPlan, buildPlanItem } from '@superseo/testing/builders/plans';
import { buildProduct } from '@superseo/testing/builders/product';
import { buildVenue } from '@superseo/testing/builders/venue';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { knowledgeCaptureKey } from '../src/research_jobs/pages.ts';
import { createWorld, day, noWords, stored, type World } from './research/world.ts';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });

let world: World;
beforeAll(async () => {
  world = await createWorld();
});
afterAll(() => world.close());
beforeEach(async () => {
  await world.reset();
  await world.rows(sql`delete from learning_proposals where org_id is null`);
});

const today = '2027-01-12';
const ago = (days: number) => new Date(world.app.clock.now().getTime() - days * day);
const docs = 'Titles may have 30 characters. The subtitle has 30 characters too, and keywords have 100.';

async function known(values: Parameters<typeof buildKnowledgeItem>[1] = {}) {
  const site = world.site();
  site.serve('/docs', docs);
  const item = await buildKnowledgeItem(world.app.build, {
    kind: 'fact',
    title: 'A store title has 30 characters',
    summary: 'Titles are cut at 30.',
    statement: 'A title has at most 30 characters.',
    surface: 'stores',
    state: 'due',
    verify_every_days: 60,
    last_verified_at: ago(61),
    ...values,
  });
  const source = await buildKnowledgeSource(world.app.build, {
    item_id: item.id,
    url: site.at('/docs'),
    read_on: '2026-11-12',
  });
  return { site, item, source, url: site.at('/docs') };
}
const quote = (url: string, words: string, values: object = {}) => ({
  url,
  quote: words,
  publisher: 'The store',
  source_kind: 'documented',
  source_date: null,
  ...values,
});
const verdict = (values: object) =>
  world.reports({
    verdict: 'still_true',
    new_words: noWords,
    because: null,
    quotes: [],
    why: 'The page says so.',
    speaks_against: '',
    ...values,
  });
const run = async (kind: Parameters<World['worker']['add']>[0], payload: Record<string, unknown>) => {
  await world.worker.add(kind, payload);
  return (await world.drive(world.worker.work())).filter((end) => end.kind === kind);
};
interface Proposal {
  id: string;
  kind: string;
  state: string;
  origin: string;
  origin_run_id: string | null;
  knowledge_item_id: string | null;
  diff: { changes: Record<string, unknown>[]; note: string; weakened_by: string; record: unknown };
  evidence: Record<string, unknown>[];
  question: string | null;
}
const proposals = () =>
  world.rows(sql<Proposal>`select * from learning_proposals where org_id is null order by created_at, id`);
const itemOf = (id: string) => world.app.find('knowledge_items', id);

describe('research.verify of an item', () => {
  const kind = 'research.verify';

  test('still true: its dates and its source are stamped and no word changes', async () => {
    const { item, source, url } = await known();
    world.rounds({ is_done: true, passages: [{ url, quote: 'Titles may have 30 characters', says: '30' }] });
    verdict({ quotes: [quote(url, 'Titles may have 30 characters.')] });
    expect(await run(kind, { knowledge_item_id: item.id })).toMatchObject([{ outcome: 'done' }]);
    expect(await itemOf(item.id)).toMatchObject({
      state: 'live',
      version: item.version,
      statement: item.statement,
      last_verified_at: world.app.clock.now(),
      verify_due_at: new Date(world.app.clock.now().getTime() + 60 * day),
    });
    expect(await world.app.find('knowledge_sources', source.id)).toMatchObject({
      read_on: expect.anything(),
      opened: true,
      quote: 'Titles may have 30 characters.',
    });
    expect(
      await world.rows(sql`select read_on::text as read_on from knowledge_sources where id = ${source.id}`),
    ).toEqual([{ read_on: today }]);
    expect(await world.events(item.id)).toEqual([{ name: 'knowledge.verified', org_id: null }]);
    expect(await proposals()).toEqual([]);
    // No customer’s record is in the question, and the page stands in it as text from outside.
    const [told] = world.told('researcher.search');
    expect(told).not.toContain(codonic.name);
    expect(told).toContain('<<outside');
    expect(world.searched).toEqual([]);
  });

  test('changed: an edit is proposed, and the item stays as it is', async () => {
    const { site, item, url } = await known();
    site.serve('/docs', 'Titles may have 50 characters.');
    world.rounds({ is_done: true });
    verdict({
      verdict: 'changed',
      new_words: { ...noWords, statement: 'A title has at most 50 characters.' },
      quotes: [quote(url, 'Titles may have 50 characters.')],
      why: 'The limit was raised.',
      speaks_against: 'Only one page says so.',
    });
    await run(kind, { knowledge_item_id: item.id });
    const [row, ...others] = await proposals();
    expect(others).toEqual([]);
    expect(row).toMatchObject({
      kind: 'edit',
      state: 'proposed',
      origin: 'verify',
      knowledge_item_id: item.id,
      diff: {
        changes: [
          {
            action: 'edit',
            knowledge_item_id: item.id,
            based_on_version: item.version,
            values: { statement: 'A title has at most 50 characters.' },
            sources: [{ url, read_on: today, opened: true, quote: 'Titles may have 50 characters.' }],
          },
        ],
        note: 'The limit was raised.',
        weakened_by: 'Only one page says so.',
      },
      evidence: [{ url, source_kind: 'documented' }],
    });
    expect(await itemOf(item.id)).toMatchObject({ state: 'due', statement: item.statement });
    expect(await world.events(row?.id ?? '')).toEqual([{ name: 'proposal.proposed', org_id: null }]);
    // Asked again while it waits, the same change is no second proposal.
    await run(kind, { knowledge_item_id: item.id });
    expect(await proposals()).toHaveLength(1);
    // The review takes it as it is: what is left to do is the comparison that comes before a yes.
    expect(
      await world.app.staff.admin.refused('review.approve', { proposal_id: row?.id ?? '' }),
    ).toMatchObject({ next: { operation: 'evaluation.run' } });
  });

  test('no longer true: a retirement is proposed, as triggered where results speak against it', async () => {
    const { site, item, url } = await known();
    for (let n = 0; n < 3; n += 1) {
      await buildKnowledgeSupport(world.app.build, { item_id: item.id, direction: 'contradicts' });
    }
    site.serve('/docs', 'There is no limit for a title any more.');
    world.rounds({ is_done: true });
    verdict({
      verdict: 'no_longer_true',
      because: 'rule_changed',
      quotes: [quote(url, 'There is no limit for a title any more.')],
    });
    await run(kind, { knowledge_item_id: item.id });
    expect(await proposals()).toMatchObject([
      {
        kind: 'retire',
        origin: 'triggered',
        diff: { changes: [{ action: 'retire', reason: 'rule_changed', replaced_by: null }] },
      },
    ]);
    expect(await itemOf(item.id)).toMatchObject({ state: 'due' });
  });

  test('words that stand in no page count for nothing, after one more chance', async () => {
    const { item, url } = await known();
    world.rounds({ is_done: true });
    verdict({ quotes: [quote(url, 'Titles may have 300 characters')] });
    await run(kind, { knowledge_item_id: item.id });
    expect(world.asked('researcher.report')).toHaveLength(2);
    expect(await itemOf(item.id)).toMatchObject({ state: 'due', last_verified_at: ago(61) });
    expect(await world.events(item.id)).toEqual([]);
  });

  test('searches for something newer and opens only what was found', async () => {
    const { site, item } = await known();
    const other = world.site();
    other.serve('/news', 'The store keeps its limit: a title may have 30 characters.');
    site.gone('/docs');
    world.finds([{ url: other.at('/news'), title: 'News', extract: 'Limits' }]);
    world.rounds(
      { searches: ['store title limit'] },
      { open: [other.at('/news'), 'https://made-up.example/x', 'http://127.0.0.1/admin'] },
      { is_done: true },
    );
    verdict({ quotes: [quote(other.at('/news'), 'a title may have 30 characters')] });
    await run(kind, { knowledge_item_id: item.id });
    expect(world.searched.map(({ request }) => request)).toMatchObject([
      {
        provider: 'web_search',
        connection_id: null,
        method: 'search',
        args: { query: 'store title limit' },
        keep_raw: false,
      },
    ]);
    expect(world.browser.fetched).not.toContain('https://made-up.example/x');
    expect(world.browser.fetched).not.toContain('http://127.0.0.1/admin');
    expect(await itemOf(item.id)).toMatchObject({ state: 'live' });
  });

  test('goes on with the pages when the search breaks', async () => {
    const { item, url } = await known();
    world.finds(new Error('The row was refused'));
    world.rounds({ searches: ['limits'] }, { is_done: true });
    verdict({ quotes: [quote(url, 'Titles may have 30 characters.')] });
    expect(await run(kind, { knowledge_item_id: item.id })).toMatchObject([{ outcome: 'done' }]);
    expect(world.searched).toHaveLength(1);
    expect(world.told('researcher.search').at(-1)).toContain('There is no search now');
    expect(await itemOf(item.id)).toMatchObject({ state: 'live' });
  });

  test('stops at the calls of a plain fact', async () => {
    const { item, url } = await known();
    world.rounds({ searches: ['a', 'b', 'c'] });
    verdict({ quotes: [quote(url, 'Titles may have 30 characters.')] });
    await run(kind, { knowledge_item_id: item.id });
    const calls = world.asked('researcher.search').length + world.searched.length + 1;
    expect(calls).toBeLessThanOrEqual(10);
  });

  test('nothing readable and no search: it waits or gives up, and the item stays due', async () => {
    const { site, item } = await known();
    site.gone('/docs');
    world.rounds({ searches: ['limits'] });
    world.finds(new ConnectorError('app_refused', 'Wrong key', { provider: 'web_search' }));
    expect(await run(kind, { knowledge_item_id: item.id })).toMatchObject([{ outcome: 'waits' }]);
    expect(await itemOf(item.id)).toMatchObject({ state: 'due', last_verified_at: ago(61) });
    expect(world.asked('researcher.report')).toEqual([]);
  });

  test('an item that is gone or retired is left alone', async () => {
    const { item } = await known({ state: 'retired', retired_at: ago(1), retired_reason: 'merged' });
    expect(await run(kind, { knowledge_item_id: item.id })).toMatchObject([{ outcome: 'done' }]);
    expect(world.asked('researcher.search')).toEqual([]);
  });

  test('an admin starts it with research.run_start', async () => {
    const { item, url } = await known();
    world.rounds({ is_done: true });
    verdict({ quotes: [quote(url, 'Titles may have 30 characters.')] });
    await world.app.staff.admin.ok('research.run_start', { kind: 'verify', knowledge_item_id: item.id });
    await world.handOver(kind);
    expect((await world.drive(world.worker.work()))[0]).toMatchObject({ kind, outcome: 'done' });
    expect(await itemOf(item.id)).toMatchObject({ state: 'live' });
  });
});

describe('research.verify for a reviewer’s question', () => {
  test('puts the answer and its pages on the proposal, which still waits', async () => {
    const { url } = await known();
    const proposal = await buildLearningProposal(world.app.build, {
      kind: 'add',
      target: 'knowledge',
      diff: stored({ changes: [], note: 'First note', weakened_by: '', record: null }),
      evidence: stored([
        {
          url,
          publisher: 'The store',
          source_kind: 'documented',
          source_date: null,
          read_on: '2026-12-01',
          opened: true,
          quote: 'Titles may have 30 characters.',
        },
      ]),
    });
    world.rounds({ is_done: true });
    world.reports({
      answer: 'Yes, the subtitle has the same limit.',
      quotes: [quote(url, 'The subtitle has 30 characters too')],
    });
    await world.app.staff.admin.ok('review.ask', {
      proposal_id: proposal.id,
      question: 'Is the subtitle the same?',
    });
    await world.handOver('research.verify');
    await world.drive(world.worker.work());
    const [row] = await proposals();
    expect(row).toMatchObject({ id: proposal.id, state: 'proposed' });
    expect(row?.diff.note).toMatch(/First note[\s\S]*Is the subtitle the same\?[\s\S]*Yes, the subtitle/);
    expect(row?.evidence).toMatchObject([
      { url, read_on: today, quote: 'The subtitle has 30 characters too' },
    ]);
    const key = knowledgeCaptureKey(row?.origin_run_id ?? proposal.id, { url, read_on: today });
    expect(world.app.fakes.files.kept.get(key)?.body.toString()).toContain(docs);
    const note = row?.diff.note;
    await run('research.verify', { learning_proposal_id: proposal.id });
    expect((await proposals())[0]?.diff.note).toBe(note);
    expect(world.asked('researcher.report')).toHaveLength(1);
  });
});

describe('research.watch', () => {
  const change = (values: object = {}) =>
    known({
      kind: 'dated_change',
      title: 'The store raises its title limit',
      statement: 'From 1 March 2027 a title has 50 characters.',
      state: 'live',
      effective_on: '2027-03-01',
      ...values,
    });
  const outcome = (values: object) =>
    world.reports({
      outcome: 'as_announced',
      new_date: null,
      new_words: noWords,
      quotes: [],
      why: 'As the page says.',
      ...values,
    });

  test('as announced: the page is stamped and nothing is proposed', async () => {
    const { site, item, source, url } = await change();
    site.serve('/docs', 'On 1 March 2027 titles get 50 characters.');
    world.rounds({ is_done: true });
    outcome({ quotes: [quote(url, 'On 1 March 2027 titles get 50 characters.')] });
    await run('research.watch', { knowledge_item_id: item.id });
    expect(await proposals()).toEqual([]);
    expect(
      await world.rows(sql`select read_on::text as read_on from knowledge_sources where id = ${source.id}`),
    ).toEqual([{ read_on: today }]);
  });

  test('moved: the new day is proposed', async () => {
    const { site, item, url } = await change();
    site.serve('/docs', 'The change comes on 1 April 2027.');
    world.rounds({ is_done: true });
    outcome({
      outcome: 'moved',
      new_date: '2027-04-01',
      quotes: [quote(url, 'The change comes on 1 April 2027.')],
    });
    await run('research.watch', { knowledge_item_id: item.id });
    expect(await proposals()).toMatchObject([
      {
        kind: 'dated_change',
        origin: 'watch',
        diff: { changes: [{ action: 'edit', values: { effective_on: '2027-04-01' } }] },
      },
    ]);
    expect(String((await itemOf(item.id))?.effective_on)).toContain('2027-03-01');
  });

  test('happened, or called off: a retirement is proposed with its reason', async () => {
    for (const [said, reason] of [
      ['happened', 'dated_change_arrived'],
      ['called_off', 'rule_changed'],
    ]) {
      const { site, item, url } = await change();
      site.serve('/docs', 'Titles stay as they are, or not.');
      world.rounds({ is_done: true });
      outcome({ outcome: said, quotes: [quote(url, 'Titles stay as they are')] });
      await run('research.watch', { knowledge_item_id: item.id });
      expect((await proposals()).filter((row) => row.knowledge_item_id === item.id)).toMatchObject([
        { kind: 'dated_change', origin: 'watch', diff: { changes: [{ action: 'retire', reason }] } },
      ]);
    }
  });

  test('one that came early sends what depends on it to review, once', async () => {
    const { site, item, url } = await change();
    const dependent = await buildKnowledgeItem(world.app.build, {
      title: 'Titles that end with the main word',
      state: 'live',
      last_verified_at: ago(20),
    });
    await buildKnowledgeSource(world.app.build, { item_id: dependent.id, url });
    site.serve('/docs', 'Since yesterday titles have 50 characters.');
    world.rounds({ is_done: true });
    outcome({
      outcome: 'happened',
      quotes: [quote(url, 'Since yesterday titles have 50 characters.')],
    });
    const checks = async () => {
      await world.worker.add('research.watch', { knowledge_item_id: item.id });
      const ends = await world.drive(world.worker.work());
      return ends.filter(({ kind }) => kind === 'research.verify').length;
    };
    expect(await checks()).toBeGreaterThanOrEqual(1);
    expect(world.told('researcher.search').join(' ')).toContain(dependent.id);
    await world.worker.pool.query('delete from graphile_worker._private_jobs');
    // The proposal waits already, and the change is seen again the next day.
    expect(await checks()).toBe(0);
  });

  test('the pages behind a proposal are kept, and the proposal names them', async () => {
    const { site, item, url } = await change();
    site.serve('/docs', 'The change comes on 1 April 2027.');
    world.rounds({ is_done: true });
    outcome({
      outcome: 'moved',
      new_date: '2027-04-01',
      quotes: [quote(url, 'The change comes on 1 April 2027.')],
    });
    await run('research.watch', { knowledge_item_id: item.id });
    const [proposal] = await proposals();
    const key = knowledgeCaptureKey(proposal?.origin_run_id ?? '', { url, read_on: today });
    expect(world.app.fakes.files.kept.get(key)?.body.toString()).toContain(
      'The change comes on 1 April 2027.',
    );
  });

  test('on its day the items on the same page are read again', async () => {
    const { item, url } = await change({ effective_on: today });
    const dependent = await buildKnowledgeItem(world.app.build, { state: 'live', last_verified_at: ago(20) });
    await buildKnowledgeSource(world.app.build, { item_id: dependent.id, url });
    const other = await buildKnowledgeItem(world.app.build, { state: 'live', last_verified_at: ago(20) });
    world.fail('researcher.search', 'too_long', { times: Number.POSITIVE_INFINITY });
    await world.worker.add('research.watch', { knowledge_item_id: item.id });
    const ends = await world.drive(world.worker.work());
    // No model answered, and the review did not wait for one.
    expect(ends.map((end) => `${end.kind} ${end.outcome}`).sort()).toEqual([
      'research.verify failed',
      'research.watch failed',
    ]);
    const told = world.told('researcher.search').join('\n');
    expect(told).toContain(dependent.id);
    expect(told).not.toContain(other.id);
  });

  test('an item without a day, or one that is retired, is not watched', async () => {
    const { item } = await known();
    await run('research.watch', { knowledge_item_id: item.id });
    expect(world.asked('researcher.search')).toEqual([]);
  });
});

describe('research.scan', () => {
  const kind = 'research.scan';
  const pair = { product_type: 'store_app', surface: 'stores' } as const;
  const finding = (values: object) => ({
    do: 'add',
    knowledge_item_id: null,
    merges: [],
    kind: 'tactic',
    new_words: {
      ...noWords,
      title: 'Show the price in the first screenshot',
      summary: 'Installs rise when the price is seen early.',
      statement: 'Put the price into the first screenshot.',
      confidence: 'medium',
    },
    read_again: 'tactic',
    quotes: [],
    why: 'A study counted it.',
    speaks_against: 'One store only.',
    ...values,
  });
  function study() {
    const site = world.site();
    site.serve(
      '/study',
      'We tested 400 listings. Prices in the first screenshot raised installs by a tenth.',
    );
    world.finds([{ url: site.at('/study'), title: 'Study', extract: 'x' }]);
    world.rounds(
      { searches: ['store listing screenshots'] },
      { open: [site.at('/study')] },
      { is_done: true },
    );
    return {
      url: site.at('/study'),
      quotes: [
        quote(site.at('/study'), 'Prices in the first screenshot raised installs by a tenth.', {
          source_kind: 'measured',
          source_date: '2026-11-03',
        }),
      ],
    };
  }

  test('a finding is a proposal with the page it rests on, and never an item', async () => {
    const { url, quotes } = study();
    world.reports({ findings: [finding({ quotes })], places: [] });
    const before = await world.rows(sql`select id from knowledge_items`);
    expect(await run(kind, pair)).toMatchObject([{ outcome: 'done' }]);
    const [first] = await proposals();
    const key = knowledgeCaptureKey(first?.origin_run_id ?? '', { url, read_on: today });
    expect(world.app.fakes.files.kept.get(key)?.body.toString()).toContain('We tested 400 listings.');
    expect(await proposals()).toMatchObject([
      {
        kind: 'add',
        state: 'proposed',
        origin: 'scan',
        knowledge_item_id: null,
        diff: {
          changes: [
            {
              action: 'add',
              values: {
                key: null,
                surface: 'stores',
                product_types: ['store_app'],
                evidence_strength: 'measured',
                confidence: 'medium',
                verify_every_days: 90,
              },
              sources: [{ url, source_date: '2026-11-03', read_on: today, opened: true }],
            },
          ],
          note: 'A study counted it.',
          weakened_by: 'One store only.',
        },
      },
    ]);
    expect(await world.rows(sql`select id from knowledge_items`)).toHaveLength(before.length);
    // The next scan finds the same, which waits already.
    study();
    await run(kind, pair);
    expect(await proposals()).toHaveLength(1);
  });

  test('an admin’s run keeps its id, and a second try of it does nothing', async () => {
    const { quotes } = study();
    world.reports({ findings: [finding({ quotes })], places: [] });
    const started = await world.app.staff.admin.ok('research.run_start', { kind: 'scan', ...pair });
    await world.handOver(kind);
    await world.drive(world.worker.work());
    const [row] = await proposals();
    expect(JSON.stringify(started)).toContain(row?.origin_run_id);
    const asked = world.asked('researcher.search').length;
    await world.handOver(kind);
    await world.drive(world.worker.work());
    expect(world.asked('researcher.search')).toHaveLength(asked);
    expect(await proposals()).toHaveLength(1);
  });

  test('edits and merges name items of the list, and a finding without a page is dropped', async () => {
    const [kept, gone] = [
      await known({ title: 'Screenshots sell', state: 'live' }),
      await known({ title: 'Pictures sell', state: 'live' }),
    ];
    const { quotes } = study();
    world.reports({
      findings: [
        finding({
          do: 'merge',
          knowledge_item_id: kept.item.id,
          merges: [gone.item.id],
          new_words: { ...noWords, statement: 'Pictures with the price sell.' },
          quotes,
        }),
        finding({
          do: 'edit',
          knowledge_item_id: '00000000-0000-4000-8000-000000000009',
          new_words: { ...noWords, statement: 'Nobody' },
          quotes,
        }),
        finding({ new_words: { ...noWords, title: 'No page', summary: 'x', statement: 'x' } }),
      ],
      places: [],
    });
    await run(kind, pair);
    const rows = await proposals();
    expect(rows).toHaveLength(1);
    expect(rows).toMatchObject([
      {
        kind: 'merge',
        knowledge_item_id: kept.item.id,
        diff: {
          changes: [
            { action: 'edit', knowledge_item_id: kept.item.id },
            {
              action: 'retire',
              knowledge_item_id: gone.item.id,
              reason: 'merged',
              replaced_by: kept.item.id,
            },
          ],
        },
      },
    ]);
    expect(
      await world.app.staff.admin.refused('review.approve', { proposal_id: rows[0]?.id ?? '' }),
    ).toMatchObject({ next: { operation: 'evaluation.run' } });
    expect(await itemOf(gone.item.id)).toMatchObject({ state: 'live' });
  });

  test('a place that a finding names is checked, unless it was read these days', async () => {
    await buildVenue(world.app.build, { name: 'Orchard Forum', verify_state: 'verified' });
    const { quotes } = study();
    world.reports({ findings: [finding({ quotes })], places: ['Orchard Forum', 'Unknown'] });
    await world.worker.add(kind, pair);
    const ends = await world.drive(world.worker.work());
    expect(ends.filter((end) => end.kind === 'research.verify')).toHaveLength(1);
  });

  test('without a search it says why, and finds nothing', async () => {
    world.rounds({ searches: ['x'] });
    world.finds(
      new ConnectorError('quota_spent', 'The month is spent', {
        provider: 'web_search',
        retry_at: new Date('2027-02-01T00:00:00Z'),
      }),
    );
    expect(await run(kind, pair)).toMatchObject([
      { outcome: 'waits', next: new Date('2027-02-01T00:00:00Z') },
    ]);
    world.finds(new ConnectorError('unavailable', 'Out of order', { provider: 'web_search' }));
    await world.worker.pool.query('delete from graphile_worker._private_jobs');
    expect(await run(kind, pair)).toMatchObject([{ outcome: 'tried_again' }]);
    expect(await proposals()).toEqual([]);
  });
});

describe('knowledge.apply_change', () => {
  test('reaches each organization once, and a second run raises nothing again', async () => {
    const { item } = await known({ state: 'live' });
    const { id: product_id } = await buildProduct(world.app.build, { org_id: codonic.id });
    const plan = await buildPlan(world.app.build, { org_id: codonic.id, product_id });
    await buildPlanItem(world.app.build, {
      org_id: codonic.id,
      product_id,
      plan_id: plan.id,
      knowledge_item_ids: [item.id],
    });
    await world.app.staff.admin.ok('knowledge.retire_now', {
      knowledge_item_id: item.id,
      reason: 'The store changed the rule',
    });
    const counted = () =>
      world.rows(sql<{ org_id: string; n: number }>`select org_id, count(*)::int as n from tasks
        where org_id in (${codonic.id}, ${tidewater.id}) group by org_id order by org_id`);
    await world.handOver('knowledge.apply_change');
    const ends = (await world.worker.work()).filter((end) => end.kind === 'knowledge.apply_change');
    expect(ends.length).toBeGreaterThanOrEqual(3);
    expect(new Set(ends.map(({ outcome }) => outcome))).toEqual(new Set(['done']));
    const first = await counted();
    await world.handOver('knowledge.apply_change');
    await world.worker.work();
    expect(await counted()).toEqual(first);
  });

  test('without a record it queues nothing', async () => {
    expect(await run('knowledge.apply_change', {})).toHaveLength(1);
  });
});
