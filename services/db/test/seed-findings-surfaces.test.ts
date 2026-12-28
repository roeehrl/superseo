/**
 * The day-one findings on search, AI answers, measurement and agents: that each file keeps the rules of chapter 16
 * section 5, that what is seeded has the form that the operations write, and that a deploy never changes what the
 * platform's team has changed.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { knowledgeVersionContentSchema } from '@superseo/api-contract/ops/main/knowledge';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { diffOf } from '../../api/src/domain/knowledge/item.ts';
import playbooks from '../seed/61_playbooks.ts';
import findings from '../seed/62_findings_surfaces.ts';
import type { Caller } from '../src/caller.ts';
import type { Trx } from '../src/database.ts';
import { createTestDatabase, type TestDatabase } from '../src/testing/index.ts';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const surfaces = ['search', 'answers', 'measure', 'knowledge'] as const;
/** The kinds of evidence, the strongest first (16 section 5.1). */
const strengths = ['documented', 'measured', 'vendor_published', 'practitioner'];

const files = surfaces.flatMap((surface) =>
  readdirSync(`${root}/knowledge/findings/${surface}`).map((file) => ({
    path: `${surface}/${file}`,
    surface,
    content: JSON.parse(readFileSync(`${root}/knowledge/findings/${surface}/${file}`, 'utf8')),
  })),
);
const parsed = files.map(({ path, surface, content }) => ({
  path,
  surface,
  item: knowledgeVersionContentSchema.parse(content),
}));

const platform: Caller = { kind: 'job', app: 'admin' };
let db: TestDatabase;
const asOwner = <Result>(work: (trx: Trx) => Promise<Result>) => db.owner.transaction(platform, work);
const itemsOf = () =>
  asOwner((trx) => trx.selectFrom('knowledge_items').selectAll().orderBy('title').execute());
const itemOf = async (title: string) => {
  const item = (await itemsOf()).find((one) => one.title === title);
  if (item === undefined) throw new Error(`No item is called ${title}.`);
  return item;
};
/** Everything the seed writes, as it stands. */
const everything = () =>
  asOwner(async (trx) => {
    const found: unknown[] = [];
    for (const table of ['knowledge_items', 'knowledge_sources', 'knowledge_versions'])
      found.push((await sql`select * from ${sql.table(table)} order by id`.execute(trx)).rows);
    return found;
  });

beforeAll(async () => {
  db = await createTestDatabase();
  await asOwner(findings);
});
afterAll(() => db.drop());

describe('the files', () => {
  it('stand in the folder of their surface, have a plain name and no key', () => {
    for (const { path, surface, item } of parsed) {
      expect(path).toMatch(/^[a-z]+\/[a-z0-9]+(-[a-z0-9]+)*\.json$/);
      expect(item.surface, path).toBe(surface);
      expect(item.key, path).toBeNull();
    }
    for (const surface of surfaces)
      expect(parsed.filter((one) => one.surface === surface).length, surface).toBeGreaterThan(10);
  });

  it('say what holds, when it holds and when it does not', () => {
    for (const { path, item } of parsed) {
      expect(['fact', 'warning', 'tactic', 'dated_change'], path).toContain(item.kind);
      for (const field of ['title', 'summary', 'statement', 'works_when', 'fails_when'] as const)
        expect(item[field].length, `${path} ${field}`).toBeGreaterThan(10);
      expect([60, 90, 180], path).toContain(item.verify_every_days);
      // A mechanism without its check could never be noticed, and a check needs something to check.
      expect(item.mechanism === '', path).toBe(item.mechanism_check === '');
    }
  });

  it('give a date to each dated change and to nothing else, and only one that lies ahead', () => {
    for (const { path, item } of parsed) {
      expect(item.effective_on !== null, path).toBe(item.kind === 'dated_change');
      if (item.effective_on !== null) expect(item.effective_on > '2026-12-25', path).toBe(true);
    }
    expect(
      parsed
        .filter(({ item }) => item.kind === 'dated_change')
        .map(({ path, item }) => [item.effective_on, path])
        .sort(),
    ).toEqual([
      ['2027-01-01', 'measure/google-custom-search-ends.json'],
      ['2027-01-01', 'search/core-update-of-january-2027.json'],
      ['2027-01-11', 'measure/firebase-dynamic-links-end.json'],
      ['2027-02-01', 'answers/microsoft-ai-preferences.json'],
      ['2027-03-30', 'knowledge/mcp-revision-of-march-2027.json'],
      ['2027-09-28', 'knowledge/mcp-revision-of-september-2027.json'],
    ]);
  });

  it('have no title twice, and none that the catalog has', async () => {
    const catalog = readdirSync(`${root}/knowledge/playbooks`, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .flatMap(({ name }) =>
        readdirSync(`${root}/knowledge/playbooks/${name}`).map(
          (file): string =>
            JSON.parse(readFileSync(`${root}/knowledge/playbooks/${name}/${file}`, 'utf8')).title,
        ),
      );
    const titles = [...catalog, ...parsed.map(({ item }) => item.title)].map((title) => title.toLowerCase());
    expect(titles.filter((title, index) => titles.indexOf(title) !== index)).toEqual([]);
  });

  it('name their sources, and stand no higher than these carry', () => {
    for (const { path, item } of parsed) {
      expect(item.sources.length, path).toBeGreaterThan(0);
      // What is known from the summary of a search alone keeps that mark, and little trust.
      if (!item.sources.some(({ opened }) => opened)) expect(item.confidence, path).toBe('low');
      const urls = item.sources.map(({ url }) => url);
      expect(urls, path).toEqual([...new Set(urls)].sort());
      for (const { url, publisher, quote, read_on, opened } of item.sources) {
        expect(url, path).toMatch(/^https:\/\//);
        expect(publisher.length, path).toBeGreaterThan(0);
        // Nobody can quote a page that was not opened.
        if (!opened) expect(quote, path).toBe('');
        expect(read_on, path).toBe('2026-12-25');
      }
      // One page that was only seen in a search result caps the item (16 section 5.1).
      const best = Math.min(...item.sources.map(({ source_kind }) => strengths.indexOf(source_kind)));
      expect(item.evidence_strength, path).toBe(
        item.sources.every(({ opened }) => opened) ? strengths[best] : 'practitioner',
      );
    }
  });

  it('quote only words that the research gives as the words of a page', () => {
    // A quote is shown as text of its publisher. The sentences of the notes outside quotation marks are not.
    const plain = (text: string) =>
      text
        .replaceAll(/\*\*|[`\\]/g, '')
        .replaceAll(/[“”]/g, '"')
        .replaceAll(/[‘’]/g, "'")
        .toLowerCase();
    const notes = `${root}/research_notes/SuperSEO discovery and outreach research`;
    const texts = [
      ...readdirSync(notes).map((file) => `${notes}/${file}`),
      `${root}/reports/SuperSEO discovery and outreach research.md`,
    ].map((file) => plain(readFileSync(file, 'utf8')));
    const quoted = texts.flatMap((text) =>
      text.split('\n').flatMap((line) => [...line.matchAll(/"([^"]*)"/g)].map(([, words = '']) => words)),
    );
    const made = parsed.flatMap(({ path, item }) =>
      item.sources
        .filter(({ quote }) => !quoted.some((words) => words.includes(plain(quote).replace(/\.$/, ''))))
        .map(({ quote }) => `${path}: ${quote}`),
    );
    expect(made).toEqual([]);
  });

  it('say of numbers that a vendor published that they give a direction only', () => {
    const vendors = parsed.filter(({ item }) => item.evidence_strength === 'vendor_published');
    expect(vendors.length).toBeGreaterThan(0);
    for (const { path, item } of vendors) {
      expect(`${item.statement} ${item.fails_when}`, path).toMatch(/direction only/i);
      expect(item.confidence, path).not.toBe('high');
    }
  });
});

describe('the rows', () => {
  it('are one live item for each file, due from the day the sources were read', async () => {
    const items = await itemsOf();
    expect(items).toHaveLength(files.length);
    expect(new Set(items.map(({ id }) => id)).size).toBe(files.length);
    for (const item of items) {
      expect(item).toMatchObject({ key: null, state: 'live', version: 1 });
      expect(item.last_verified_at?.toISOString()).toBe('2026-12-25T00:00:00.000Z');
      const days =
        ((item.verify_due_at?.getTime() ?? 0) - (item.last_verified_at?.getTime() ?? 0)) / (24 * 3_600_000);
      expect(days, item.title).toBe(item.verify_every_days);
    }
  });

  it('hold what their files say', async () => {
    expect(await itemOf('robots.txt does not keep out a page fetch that a user asked for')).toMatchObject({
      kind: 'fact',
      surface: 'answers',
      evidence_strength: 'documented',
      confidence: 'high',
      verify_every_days: 60,
      product_types: [],
      effective_on: null,
    });
    expect(
      await itemOf("Firebase Dynamic Links stop working, on 11 January 2027 by Google's own page"),
    ).toMatchObject({
      kind: 'dated_change',
      surface: 'measure',
      confidence: 'low',
      product_types: ['store_app'],
      effective_on: '2027-01-11',
    });
    expect(await itemOf('Whether many self-ranked "best" lists sink a site is disputed')).toMatchObject({
      kind: 'warning',
      surface: 'search',
      evidence_strength: 'vendor_published',
      confidence: 'low',
    });
  });

  it('keep the mark of a page that was only seen in a search result', async () => {
    const item = await itemOf('The first result gets far fewer clicks below an AI Overview');
    expect(item).toMatchObject({ evidence_strength: 'practitioner', confidence: 'low' });
    const sources = await asOwner((trx) =>
      trx
        .selectFrom('knowledge_sources')
        .select(['publisher', 'opened', 'quote'])
        .where('item_id', '=', item.id)
        .orderBy('publisher')
        .execute(),
    );
    expect(sources).toEqual([
      { publisher: 'Ahrefs', opened: true, quote: '' },
      { publisher: 'Seer Interactive', opened: false, quote: '' },
    ]);
  });

  it('have a first version that holds the item and its sources as an approved change would', async () => {
    const items = new Map((await itemsOf()).map((item) => [item.id, item]));
    const [versions, sources] = await asOwner(async (trx) => [
      await trx.selectFrom('knowledge_versions').selectAll().execute(),
      await trx.selectFrom('knowledge_sources').selectAll().orderBy('url').execute(),
    ]);
    expect(versions).toHaveLength(files.length);
    for (const { item_id, version, content, diff, proposal_id } of versions) {
      expect({ version, proposal_id }).toEqual({ version: 1, proposal_id: null });
      const whole = knowledgeVersionContentSchema.parse(content);
      expect(diff).toEqual(diffOf({}, whole));
      const { sources: named, ...values } = whole;
      expect(items.get(item_id)).toMatchObject(values);
      const own = sources.filter((source) => source.item_id === item_id);
      expect(own).toHaveLength(named.length);
      for (const source of named) expect(own).toContainEqual(expect.objectContaining(source));
    }
  });
});

// The last ones change rows.
describe('a second deploy', () => {
  it('changes nothing, and keeps to its own items beside the catalog', async () => {
    const before = await everything();
    await asOwner(findings);
    expect(await everything()).toEqual(before);
    await asOwner(playbooks);
    const both = await everything();
    await asOwner(findings);
    expect(await everything()).toEqual(both);
  });

  it('leaves an item that was edited or retired, and brings back only one that is missing', async () => {
    const edited = await itemOf('The next version of the Model Context Protocol comes out on 30 March 2027');
    const retired = await itemOf('A Google core update is announced for January 2027');
    const missing = await itemOf('Crawl budget is no concern for a small site');
    await asOwner(async (trx) => {
      await trx
        .updateTable('knowledge_items')
        .set({ title: 'As the team has it', version: 2 })
        .where('id', '=', edited.id)
        .execute();
      await trx.deleteFrom('knowledge_sources').where('item_id', '=', edited.id).execute();
      await trx
        .updateTable('knowledge_items')
        .set({
          state: 'retired',
          retired_at: sql<Date>`app.now()`,
          retired_reason: 'dated_change_arrived',
        })
        .where('id', '=', retired.id)
        .execute();
      await trx.deleteFrom('knowledge_items').where('id', '=', missing.id).execute();
    });
    await asOwner(findings);
    const items = new Map((await itemsOf()).map((item) => [item.id, item]));
    expect(items.get(edited.id)).toMatchObject({ title: 'As the team has it', version: 2 });
    expect(items.get(retired.id)).toMatchObject({
      state: 'retired',
      retired_reason: 'dated_change_arrived',
    });
    expect(items.get(missing.id)).toMatchObject({ title: missing.title, state: 'live', version: 1 });
    const sources = await asOwner((trx) =>
      trx.selectFrom('knowledge_sources').select('id').where('item_id', '=', edited.id).execute(),
    );
    expect(sources).toEqual([]);
  });
});
