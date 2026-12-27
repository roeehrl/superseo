/**
 * The day-one catalog, playbooks and lists: that chapter 08 is there once and whole, that what is seeded has the
 * form that the operations write, and that a deploy never changes what the platform's team has changed.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { answerEngines } from '@superseo/api-contract/manifest/metrics';
import { trademarkSchema } from '@superseo/api-contract/ops';
import { playbookItemSchema } from '@superseo/api-contract/ops/admin/playbook';
import { knowledgeVersionContentSchema } from '@superseo/api-contract/ops/main/knowledge';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { diffOf } from '../../api/src/domain/knowledge/item.ts';
import { appliesTo } from '../../api/src/domain/knowledge/search.ts';
import playbooks from '../seed/61_playbooks.ts';
import type { Caller } from '../src/caller.ts';
import type { Trx } from '../src/database.ts';
import { createTestDatabase, type TestDatabase } from '../src/testing/index.ts';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const chapter = readFileSync(`${root}/docs/design/08-playbooks.md`, 'utf8');
const list = (name: string) => JSON.parse(readFileSync(`${root}/knowledge/lists/${name}`, 'utf8'));

const platform: Caller = { kind: 'job', app: 'admin' };
const types = [
  'appliance',
  'browser_extension',
  'business_platform',
  'desktop_plugin',
  'open_source',
  'store_app',
];
const typesOf: Record<string, readonly string[]> = {
  base: types,
  store: ['store_app'],
  ext: ['browser_extension'],
  desk: ['desktop_plugin'],
  oss: ['open_source'],
  sec: ['appliance'],
  b2b: ['appliance', 'business_platform'],
  biz: ['business_platform'],
};
/** The kinds of evidence, the strongest first (16 section 5.1). */
const strengths = ['documented', 'measured', 'vendor_published', 'practitioner'];

let db: TestDatabase;
const asOwner = <Result>(work: (trx: Trx) => Promise<Result>) => db.owner.transaction(platform, work);
const itemsOf = () =>
  asOwner((trx) => trx.selectFrom('knowledge_items').selectAll().orderBy('key').execute());
const versionsOf = () =>
  asOwner((trx) =>
    trx
      .selectFrom('knowledge_versions')
      .innerJoin('knowledge_items', 'knowledge_items.id', 'knowledge_versions.item_id')
      .select([
        'knowledge_items.key',
        'knowledge_versions.version',
        'knowledge_versions.content',
        'knowledge_versions.diff',
        'knowledge_versions.proposal_id',
      ])
      .orderBy('knowledge_items.key')
      .execute(),
  );
const settingsOf = () =>
  asOwner((trx) => trx.selectFrom('platform_settings').select(['key', 'value']).execute());
/** Everything the seed writes, as it stands. */
const everything = () =>
  asOwner(async (trx) => {
    const tables = [
      'knowledge_items',
      'knowledge_sources',
      'knowledge_versions',
      'instructions',
      'instruction_versions',
      'playbook_versions',
      'platform_settings',
    ];
    const found: unknown[] = [];
    for (const table of tables)
      found.push((await sql`select * from ${sql.table(table)} order by id`.execute(trx)).rows);
    return found;
  });

beforeAll(async () => {
  db = await createTestDatabase();
  await asOwner(playbooks);
});
afterAll(() => db.drop());

describe('the catalog', () => {
  it('has every row of sections 3 to 9 of chapter 08 once, and no other', async () => {
    const part = chapter.slice(chapter.indexOf('\n## 3.'), chapter.indexOf('\n## 10.'));
    const named = [...part.matchAll(/^\| `([a-z0-9]+\.[a-z_]+)` \|/gm)].map(([, key]) => key);
    expect(named).toHaveLength(90);
    expect((await itemsOf()).map(({ key }) => key)).toEqual([...named].sort());
  });

  it('gives each row the text tier and the route that its line of the chapter begins with', async () => {
    const words: Record<string, string> = {
      'By hand': 'by_hand',
      'Pull request': 'pull_request',
      API: 'api',
      Apple: 'api',
      Browser: 'browser',
      'Brief only': 'brief_only',
      'Assisted draft': 'assisted_draft',
      'Draft ok': 'draft_ok',
    };
    const start = (cell = '') => Object.entries(words).find(([word]) => cell.startsWith(word))?.[1] ?? null;
    for (const { key, route, text_tier } of await itemsOf()) {
      const line = chapter.split('\n').find((row) => row.startsWith(`| \`${key}\` |`)) ?? '';
      const cells = line.split(' | ');
      expect({ key, route, text_tier }).toEqual({
        key,
        route: start(cells.at(-3)),
        text_tier: start(cells.at(-2)),
      });
    }
  });

  it('holds the surface, the phase, the times and the traits of its rows', async () => {
    const items = new Map((await itemsOf()).map((item) => [item.key, item]));
    expect(items.get('store.closed_test')).toMatchObject({
      surface: 'stores',
      phase: 'before_launch',
      route: 'by_hand',
      text_tier: null,
      lead_time_days: 14,
      effort_minutes: 30,
      evidence_strength: 'documented',
      verify_every_days: 60,
    });
    expect(items.get('desk.page')).toMatchObject({
      needs: ['direct_download'],
      also_for: ['direct_download'],
      product_types: ['desktop_plugin'],
      route: 'pull_request',
      text_tier: 'draft_ok',
      evidence_strength: 'practitioner',
    });
    expect(items.get('desk.plugin_db')).toMatchObject({ needs: ['audio_plugin'], text_tier: 'brief_only' });
    expect(items.get('oss.show_hn')).toMatchObject({
      route: 'by_hand',
      text_tier: 'brief_only',
      phase: 'launch',
      evidence_strength: 'measured',
    });
    expect(items.get('base.facts')).toMatchObject({ route: null, text_tier: null, lead_time_days: null });
  });

  it('names the types by the prefix, and asks a site of what every product with a site has', async () => {
    for (const { key, product_types, needs, kind, state, version } of await itemsOf()) {
      const prefix = key?.split('.')[0] ?? '';
      expect([...product_types].sort(), `${key}`).toEqual([...(typesOf[prefix] ?? [])].sort());
      if (prefix === 'base') expect(needs, `${key}`).toContain('has_site');
      expect({ kind, state, version }).toEqual({ kind: 'tactic', state: 'live', version: 1 });
    }
  });

  it('uses only the trait words of section 1', async () => {
    const start = chapter.indexOf('\n## 1.');
    const words = chapter.slice(start, chapter.indexOf('\n## 2.', start));
    for (const { key, needs, also_for } of await itemsOf())
      for (const trait of [...needs, ...also_for]) expect(words, `${key}`).toContain(`\`${trait}\``);
  });

  it('says for each row how it is noticed and when its sources are read again', async () => {
    for (const item of await itemsOf()) {
      for (const field of ['title', 'summary', 'statement', 'works_when', 'fails_when'] as const)
        expect(item[field].length, `${item.key} ${field}`).toBeGreaterThan(10);
      expect(item.mechanism.length, `${item.key}`).toBeGreaterThan(10);
      expect(item.mechanism_check.length, `${item.key}`).toBeGreaterThan(10);
      expect(item.last_verified_at?.toISOString()).toBe('2026-12-25T00:00:00.000Z');
      const days =
        ((item.verify_due_at?.getTime() ?? 0) - (item.last_verified_at?.getTime() ?? 0)) / (24 * 3_600_000);
      expect(days, `${item.key}`).toBe(item.verify_every_days);
      expect([60, 90, 180]).toContain(item.verify_every_days);
    }
  });

  it('rests each row on a source, and no higher than its sources carry', async () => {
    const sources = await asOwner((trx) => trx.selectFrom('knowledge_sources').selectAll().execute());
    for (const { id, key, evidence_strength } of await itemsOf()) {
      const own = sources.filter(({ item_id }) => item_id === id);
      expect(own.length, `${key}`).toBeGreaterThan(0);
      for (const { url, publisher, quote, read_on } of own) {
        expect(url).toMatch(/^https:\/\//);
        expect(publisher.length).toBeGreaterThan(0);
        expect(quote.length).toBeGreaterThan(0);
        expect(read_on).toBe('2026-12-25');
      }
      // A page that was never opened counts as the word of a practitioner (16 section 5.1).
      const best = Math.min(
        ...own.map(({ opened, source_kind }) => (opened ? strengths.indexOf(source_kind) : 3)),
      );
      expect(evidence_strength, `${key}`).toBe(strengths[best]);
      if (own.some(({ opened }) => !opened)) expect(evidence_strength, `${key}`).toBe('practitioner');
    }
  });

  it('has a first version that holds the item and its sources as an approved change would', async () => {
    const items = new Map((await itemsOf()).map((item) => [item.key, item]));
    const versions = await versionsOf();
    expect(versions).toHaveLength(90);
    for (const { key, version, content, diff, proposal_id } of versions) {
      expect({ version, proposal_id }).toEqual({ version: 1, proposal_id: null });
      const parsed = knowledgeVersionContentSchema.parse(content);
      expect(diff).toEqual(diffOf({}, parsed));
      const { sources, ...values } = parsed;
      expect(items.get(key)).toMatchObject(values);
      expect(sources.map(({ url }) => url)).toEqual(sources.map(({ url }) => url).sort());
    }
  });

  it('gives a store app that people download from its site the row on the download page', async () => {
    const forStoreApp = async (traits: string[]) =>
      (
        await asOwner((trx) =>
          sql<{ key: string }>`select k.key from knowledge_items k
            where ${appliesTo(sql`'store_app'::text`, sql`${traits}::text[]`)} order by k.key`.execute(trx),
        )
      ).rows.map(({ key }) => key);
    const direct = await forStoreApp(['has_site', 'ios', 'android', 'direct_download']);
    expect(direct).toEqual(
      expect.arrayContaining(['base.facts', 'store.apple_text', 'desk.page', 'desk.sign']),
    );
    expect(direct).not.toContain('desk.cask');
    // It is no Windows app, and the text beside the button is for Windows.
    expect(direct).not.toContain('desk.warning_copy');
    const plain = await forStoreApp(['has_site', 'ios']);
    expect(plain.filter((key) => key.startsWith('desk.'))).toEqual([]);
    expect(plain).not.toContain('store.play_text');
  });
});

describe('the playbooks', () => {
  it('has one live version for each type, with its layer and its rows', async () => {
    const items = await itemsOf();
    const versions = await asOwner((trx) =>
      trx
        .selectFrom('playbook_versions')
        .innerJoin(
          'instruction_versions',
          'instruction_versions.id',
          'playbook_versions.instruction_version_id',
        )
        .innerJoin('instructions', 'instructions.id', 'instruction_versions.instruction_id')
        .select([
          'playbook_versions.product_type',
          'playbook_versions.version',
          'playbook_versions.state',
          'playbook_versions.catalog_rows',
          'playbook_versions.promoted_at',
          'playbook_versions.override_reason',
          'playbook_versions.eval_run_id',
          'instructions.product_type as layer_type',
          'instructions.current_version_id',
          'instructions.org_id',
          'instruction_versions.id as layer_version_id',
          'instruction_versions.state as layer_state',
          'instruction_versions.summary',
          'instruction_versions.items',
        ])
        .orderBy('playbook_versions.product_type')
        .execute(),
    );
    expect(versions.map(({ product_type }) => product_type)).toEqual(types);
    for (const version of versions) {
      const type = version.product_type;
      expect(version).toMatchObject({ version: 1, state: 'live', layer_state: 'current', org_id: null });
      expect(version.layer_type).toBe(type);
      expect(version.current_version_id).toBe(version.layer_version_id);
      expect(version.promoted_at).not.toBeNull();
      expect(version.eval_run_id).toBeNull();
      expect(version.override_reason).toContain('not evaluated');
      expect(version.catalog_rows).toEqual(
        items
          .filter(({ product_types }) => product_types.includes(type))
          .map(({ id }) => ({ knowledge_item_id: id, version: 1 })),
      );
      expect(version.summary.length).toBeGreaterThan(50);
      const rules = playbookItemSchema.array().parse(version.items);
      expect(rules.length).toBeGreaterThanOrEqual(8);
      expect(rules.length).toBeLessThanOrEqual(15);
      expect(rules.map(({ id }) => id)).toEqual(rules.map((_, index) => `playbook.${type}.${index + 1}`));
      expect(new Set(rules.map(({ text }) => text)).size).toBe(rules.length);
    }
  });
});

describe('the lists', () => {
  it('has the trademarks as the guardrails read them, each spelled once', async () => {
    const setting = (await settingsOf()).find(({ key }) => key === 'trademarks');
    const marks = trademarkSchema.array().parse(setting?.value);
    expect(marks).toHaveLength(list('trademarks.json').length);
    expect(new Set(marks.map(({ mark }) => mark.toLowerCase())).size).toBe(marks.length);
    expect(marks).toContainEqual({
      mark: 'GitHub',
      spelling: 'GitHub',
      not_in: ['the keyword field of a store'],
    });
    for (const { source, read_on } of list('trademarks.json')) {
      expect(source).toMatch(/^https:\/\//);
      expect(read_on).toMatch(/^2026-12-\d\d$/);
    }
  });

  it('prices a call only where a provider states a price for one, and says why the others have none', async () => {
    const { prices, left_out } = list('api-call-prices.json');
    const named = [...prices, ...left_out].map(({ engine }: { engine: string }) => engine).sort();
    expect(named).toEqual(answerEngines.map(({ key }) => key).sort());
    for (const { why } of left_out) expect(why.length).toBeGreaterThan(10);
    const setting = (await settingsOf()).find(({ key }) => key === 'sample.api_call_prices');
    expect(setting?.value).toEqual(
      prices.length === 0
        ? undefined
        : Object.fromEntries(
            prices.map(({ engine, micros }: { engine: string; micros: number }) => [engine, micros]),
          ),
    );
  });

  it('has nothing in its folders that no row comes from', () => {
    expect(readdirSync(`${root}/knowledge/playbooks`).sort()).toEqual(
      [...Object.keys(typesOf), ...types.map((type) => `${type}.json`)].sort(),
    );
  });
});

// The last ones change rows.
describe('a second deploy', () => {
  it('changes nothing', async () => {
    const before = await everything();
    await asOwner(playbooks);
    expect(await everything()).toEqual(before);
  });

  it('leaves what the team changed, and brings back only what is missing', async () => {
    await asOwner(async (trx) => {
      await trx
        .updateTable('knowledge_items')
        .set({ title: 'As the team has it', version: 2 })
        .where('key', '=', 'store.test')
        .execute();
      await trx
        .updateTable('platform_settings')
        .set({ value: sql<string>`'[]'::jsonb` })
        .where('key', '=', 'trademarks')
        .execute();
      await trx.deleteFrom('playbook_versions').where('product_type', '=', 'store_app').execute();
    });
    await asOwner(playbooks);
    const item = (await itemsOf()).find(({ key }) => key === 'store.test');
    expect(item).toMatchObject({ title: 'As the team has it', version: 2 });
    expect((await settingsOf()).find(({ key }) => key === 'trademarks')?.value).toEqual([]);
    const [playbook, ...others] = await asOwner((trx) =>
      trx.selectFrom('playbook_versions').selectAll().where('product_type', '=', 'store_app').execute(),
    );
    expect(others).toEqual([]);
    // The rows are named with the version that they have on that day.
    expect(playbook?.catalog_rows).toContainEqual({ knowledge_item_id: item?.id, version: 2 });
  });
});
