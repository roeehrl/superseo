/**
 * The day-one findings on stores, open source, communities and outreach: that each file keeps the rules of chapter 16
 * section 5, that every dated change of chapters 11 and 13 is there with its date, that what is seeded has the form
 * that the operations write, and that a deploy never changes what the platform's team has changed.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { knowledgeVersionContentSchema } from '@superseo/api-contract/ops/main/knowledge';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { diffOf } from '../../api/src/domain/knowledge/item.ts';
import playbooks from '../seed/61_playbooks.ts';
import findings from '../seed/63_findings_channels.ts';
import type { Caller } from '../src/caller.ts';
import type { Trx } from '../src/database.ts';
import { createTestDatabase, type TestDatabase } from '../src/testing/index.ts';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const surfaces = ['stores', 'oss', 'communities', 'outreach'] as const;
/** The kinds of evidence, the strongest first (16 section 5.1). */
const strengths = ['documented', 'measured', 'vendor_published', 'practitioner'];

const read = (path: string) => readFileSync(`${root}/${path}`, 'utf8');
const parsed = surfaces.flatMap((surface) =>
  readdirSync(`${root}/knowledge/findings/${surface}`).map((file) => ({
    path: `${surface}/${file}`,
    surface,
    item: knowledgeVersionContentSchema.parse(JSON.parse(read(`knowledge/findings/${surface}/${file}`))),
  })),
);
const dated = parsed
  .filter(({ item }) => item.kind === 'dated_change')
  .map(({ path, item }): [string | null, string] => [item.effective_on, path]);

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
      expect(parsed.filter((one) => one.surface === surface).length, surface).toBeGreaterThan(20);
  });

  it('say what holds, when it holds, when it does not, and how one would notice', () => {
    for (const { path, item } of parsed) {
      expect(['fact', 'warning', 'dated_change'], path).toContain(item.kind);
      for (const field of [
        'title',
        'summary',
        'statement',
        'works_when',
        'fails_when',
        'mechanism',
        'mechanism_check',
      ] as const)
        expect(item[field].length, `${path} ${field}`).toBeGreaterThan(10);
      expect([60, 90, 180], path).toContain(item.verify_every_days);
    }
  });

  it('have every dated change of chapters 11 and 13, with its date', () => {
    const at = new Map(dated.map(([day, path]) => [path, day]));
    // 13 section 4.4. The public API of Reddit ends in a month without a day, which is kept as its first.
    expect(at.get('communities/dated-x-replies.json')).toBe('2026-02-23');
    expect(at.get('communities/dated-reddit-new-access.json')).toBe('2026-10-31');
    expect(at.get('communities/dated-reddit-feeds.json')).toBe('2026-11-13');
    expect(at.get('communities/dated-reddit-unregistered-apps.json')).toBe('2027-01-12');
    expect(at.get('communities/dated-reddit-api-end.json')).toBe('2027-03-01');
    const end = parsed.find(({ path }) => path === 'communities/dated-reddit-api-end.json');
    expect(end?.item.statement).toContain('gave the month and no day');
    // 11 section 4.5.
    expect(at.get('stores/dated-chrome-api-new-publishers.json')).toBe('2026-12-16');
    expect(at.get('stores/dated-chrome-api-acknowledge.json')).toBe('2027-04-06');
    expect(at.get('stores/dated-chrome-api-end.json')).toBe('2027-06-30');
  });

  it('give a date to each dated change and to nothing else', () => {
    for (const { path, item } of parsed)
      expect(item.effective_on !== null, path).toBe(item.kind === 'dated_change');
    expect(dated.filter(([, path]) => path.startsWith('stores/')).sort()).toEqual([
      ['2026-08-31', 'stores/dated-play-target-level.json'],
      ['2026-09-30', 'stores/dated-android-verification.json'],
      ['2026-11-04', 'stores/dated-apple-installs-report.json'],
      ['2026-12-16', 'stores/dated-chrome-api-new-publishers.json'],
      ['2027-01-01', 'stores/dated-chrome-privacy-address.json'],
      ['2027-01-26', 'stores/dated-apple-ads-api.json'],
      ['2027-02-15', 'stores/dated-play-memory.json'],
      ['2027-04-01', 'stores/dated-iphone-duo-screenshots.json'],
      ['2027-04-06', 'stores/dated-chrome-api-acknowledge.json'],
      ['2027-06-30', 'stores/dated-chrome-api-end.json'],
      ['2027-09-01', 'stores/dated-homebrew-intel.json'],
      ['2027-09-30', 'stores/dated-play-fee-worldwide.json'],
    ]);
    expect(dated.filter(([, path]) => !path.startsWith('stores/')).sort()).toEqual([
      ['2026-02-23', 'communities/dated-x-replies.json'],
      ['2026-04-16', 'communities/dated-x-writes-removed.json'],
      ['2026-07-22', 'oss/dated-stargazer-lists.json'],
      ['2026-10-31', 'communities/dated-reddit-new-access.json'],
      ['2026-11-13', 'communities/dated-reddit-feeds.json'],
      ['2027-01-05', 'oss/dated-github-app-tokens.json'],
      ['2027-01-12', 'communities/dated-reddit-unregistered-apps.json'],
      ['2027-03-01', 'communities/dated-reddit-api-end.json'],
      ['2027-03-22', 'communities/dated-threads-adults.json'],
    ]);
  });

  it('have no title twice, and none that the catalog or another finding has', () => {
    const titles = ['playbooks', 'findings'].flatMap((folder) =>
      readdirSync(`${root}/knowledge/${folder}`, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .flatMap(({ name }) =>
          readdirSync(`${root}/knowledge/${folder}/${name}`).map((file): string =>
            JSON.parse(read(`knowledge/${folder}/${name}/${file}`)).title.toLowerCase(),
          ),
        ),
    );
    expect(titles.filter((title, index) => titles.indexOf(title) !== index)).toEqual([]);
  });

  it('rest on a source that was opened, and no higher than their sources carry', () => {
    for (const { path, item } of parsed) {
      // `knowledge.propose` refuses an item to add that has none.
      expect(
        item.sources.some(({ opened }) => opened),
        path,
      ).toBe(true);
      const urls = item.sources.map(({ url }) => url);
      expect(urls, path).toEqual([...new Set(urls)].sort());
      for (const { url, publisher, opened, read_on, source_date } of item.sources) {
        expect(url, path).toMatch(/^https:\/\//);
        expect(publisher.length, path).toBeGreaterThan(0);
        // The research knew these from a search result. They were opened when their item was written.
        const isLate = opened && /^(communities\/short-video-|outreach\/small-creators-)/.test(path);
        expect(read_on, path).toBe(isLate ? '2026-12-27' : '2026-12-25');
        if (source_date !== null) expect(source_date <= read_on, path).toBe(true);
      }
      // A page that was never opened counts as the word of a practitioner (16 section 5.1).
      const best = Math.min(
        ...item.sources.map(({ opened, source_kind }) => (opened ? strengths.indexOf(source_kind) : 3)),
      );
      expect(item.evidence_strength, path).toBe(strengths[best]);
    }
  });

  it('quote a page in its own words, or not at all', () => {
    const without: string[] = [];
    for (const { path, item } of parsed)
      for (const { url, quote } of item.sources) {
        if (quote === '') without.push(`${path} ${new URL(url).hostname}`);
        // The field is the quote, so marks around the whole of it are none of the page. Passages of a page that do
        // not follow each other are joined by an ellipsis.
        expect(quote, path).not.toMatch(/^"[^"]*"$|\.\.\. (?=[A-Z])/);
        expect(quote, path).toBe(quote.trim());
        // A day in figures is how the research notes write it, and no page.
        expect(quote, path).not.toMatch(/\b20\d\d-\d\d-\d\d\b/);
      }
    // Two are descriptions of an API that say something by what they leave out. The others do not open here, and the
    // research kept none of their words.
    expect(without.sort()).toEqual([
      'communities/dated-reddit-api-end.json ppc.land',
      'communities/dated-reddit-new-access.json ppc.land',
      'communities/dated-reddit-unregistered-apps.json ppc.land',
      'communities/short-video-seldom-brings-users.json www.indiehackers.com',
      'stores/play-click-metrics-on-screen-only.json playdeveloperreporting.googleapis.com',
      'stores/play-experiments.json developers.google.com',
    ]);
  });

  it('say of numbers that a vendor published that they give a direction only', () => {
    const vendors = parsed.filter(({ item }) => item.evidence_strength === 'vendor_published');
    expect(vendors.length).toBeGreaterThan(0);
    for (const { path, item } of vendors) {
      expect(item.fails_when, path).toMatch(/direction only/i);
      expect(item.confidence, path).not.toBe('high');
    }
  });
});

it('name only pages that the research read', () => {
  const notes = readdirSync(`${root}/research_notes`, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.md'))
    .map((file) => read(`research_notes/${file}`))
    .join('\n');
  for (const { path, item } of parsed)
    for (const { url } of item.sources) expect(notes.includes(url), `${path} ${url}`).toBe(true);
});

describe('the rows', () => {
  it('are one live item for each file, and none is due before its interval, whatever its date', async () => {
    const items = await itemsOf();
    expect(items).toHaveLength(parsed.length);
    expect(new Set(items.map(({ id }) => id)).size).toBe(parsed.length);
    for (const item of items) {
      expect(item).toMatchObject({ key: null, state: 'live', version: 1 });
      expect(item.last_verified_at?.toISOString()).toBe('2026-12-25T00:00:00.000Z');
      const days =
        ((item.verify_due_at?.getTime() ?? 0) - (item.last_verified_at?.getTime() ?? 0)) / (24 * 3_600_000);
      expect(days, item.title).toBe(item.verify_every_days);
    }
  });

  it('hold what their files say', async () => {
    expect(await itemOf('GitHub shows the traffic of the last 14 days and nothing older')).toMatchObject({
      kind: 'fact',
      surface: 'oss',
      evidence_strength: 'documented',
      confidence: 'high',
      verify_every_days: 60,
      product_types: ['open_source'],
      effective_on: null,
    });
    expect(await itemOf('Reddit closes its public API in March 2027, with no day given')).toMatchObject({
      kind: 'dated_change',
      surface: 'communities',
      // Reddit's own pages could not be opened, so it stands on the press.
      evidence_strength: 'practitioner',
      confidence: 'low',
      effective_on: '2027-03-01',
    });
    expect(await itemOf('Lists of 21 to 50 people had 6.2% replies, lists over 500 had 2.4%')).toMatchObject({
      kind: 'fact',
      surface: 'outreach',
      evidence_strength: 'vendor_published',
      confidence: 'medium',
    });
    expect(await itemOf('Every kind of reply needs its own next step')).toMatchObject({
      // The standard on automatic replies proves its header alone, which is an item of its own.
      evidence_strength: 'vendor_published',
    });
    expect(await itemOf('A header tells an automatic reply from the answer of a person')).toMatchObject({
      evidence_strength: 'documented',
      surface: 'outreach',
    });
    expect(await itemOf("No API returns Play's click and reach numbers yet")).toMatchObject({
      // Google's page says two things about the exports.
      confidence: 'medium',
    });
    expect(await itemOf('Play may count memory use against visibility from 15 February 2027')).toMatchObject({
      kind: 'dated_change',
      surface: 'stores',
      effective_on: '2027-02-15',
    });
  });

  it('have a first version that holds the item and its sources as an approved change would', async () => {
    const items = new Map((await itemsOf()).map((item) => [item.id, item]));
    const [versions, sources] = await asOwner(async (trx) => [
      await trx.selectFrom('knowledge_versions').selectAll().execute(),
      await trx.selectFrom('knowledge_sources').selectAll().orderBy('url').execute(),
    ]);
    expect(versions).toHaveLength(parsed.length);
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
    const edited = await itemOf('Reddit ended its RSS feeds on 13 November 2026');
    const retired = await itemOf('Chrome Web Store API version 1 is shut down on 30 June 2027');
    const missing = await itemOf('Every kind of reply needs its own next step');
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
