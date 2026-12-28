/**
 * The day-one catalog of tactics, the playbook of each product type, the platform's trademarks and the prices of
 * the answer engines, from `knowledge/`. Chapter 08 sections 3 to 9, chapter 15 section 11.2, chapter 16 section 5.
 *
 * Every row is written once. From then on the knowledge, the playbooks and the settings are the admin app's, so a
 * row that is there is left as it is.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { answerEngines } from '@superseo/api-contract/manifest/metrics';
import { type Trademark, trademarkSchema, trademarksKey } from '@superseo/api-contract/ops';
import { knowledgeVersionContentSchema } from '@superseo/api-contract/ops/main/knowledge';
import { sql } from 'kysely';
import type { Trx } from '../src/database.ts';
import type { Seed } from '../src/seed.ts';

const folder = fileURLToPath(new URL('../../../knowledge', import.meta.url));
const read = <File>(path: string): File => JSON.parse(readFileSync(`${folder}/${path}`, 'utf8'));
const stored = (value: unknown) => sql<string>`${JSON.stringify(value)}::jsonb`;

/** The day from which the next reading is due. No source of the catalog was read before it. */
const verifiedOn = '2026-12-25';

/** Why these versions are live: nobody may read them as versions that won a comparison (16 section 6). */
const overrideReason =
  'This is the first version. It is not evaluated: there was no earlier version to compare it with, and no comparison was run.';

/** What the files hold beside the items. Their form is tested, and what reaches a row is parsed or typed here. */
interface Layer {
  readonly product_type: string;
  readonly summary: string;
  readonly rules: readonly string[];
}
/** The address and the day that a spelling was read from stay in the file, for whoever reviews the list. */
type Mark = Trademark & { readonly source: string; readonly read_on: string };
interface Prices {
  readonly prices: readonly {
    readonly engine: (typeof answerEngines)[number]['key'];
    /** Millionths of a dollar for one call. */
    readonly micros: number;
    readonly address: string;
    readonly read_on: string;
  }[];
  /** The engines without a price, and why. The product says that their cost is not known. */
  readonly left_out: readonly object[];
}

type Content = ReturnType<typeof knowledgeVersionContentSchema.parse>;

const entries = readdirSync(`${folder}/playbooks`, { withFileTypes: true }).sort((one, other) =>
  one.name < other.name ? -1 : 1,
);

/** One file for each row, in the folder of its prefix, so that the name of a file is its key. */
const readItems = (): Content[] =>
  entries
    .filter((entry) => entry.isDirectory())
    .flatMap(({ name: prefix }) =>
      readdirSync(`${folder}/playbooks/${prefix}`)
        .sort()
        .map((file) => {
          const content = knowledgeVersionContentSchema.parse(read(`playbooks/${prefix}/${file}`));
          if (`${content.key}.json` !== `${prefix}.${file}`)
            throw new Error(`knowledge/playbooks/${prefix}/${file} holds the key ${content.key}.`);
          return content;
        }),
    );

const readLayers = () =>
  entries.filter((entry) => entry.isFile()).map(({ name }) => read<Layer>(`playbooks/${name}`));

/** What a first version changed: every field that it fills, as `knowledge.approve` writes it. */
const firstDiff = (content: Content) =>
  Object.fromEntries(
    Object.entries(content)
      .filter(([, after]) => after !== null)
      .map(([field, after]) => [field, { before: null, after }]),
  );

async function writeItem(trx: Trx, content: Content): Promise<void> {
  const { sources, gates, not_for, ...values } = content;
  const item = await trx
    .insertInto('knowledge_items')
    .values({
      ...values,
      not_for: not_for ?? [],
      gates: stored(gates),
      last_verified_at: sql<Date>`${verifiedOn}::timestamptz`,
      verify_due_at: sql<Date>`${verifiedOn}::timestamptz + make_interval(days => ${values.verify_every_days})`,
    })
    .onConflict((conflict) => conflict.column('key').doNothing())
    .returning('id')
    .executeTakeFirst();
  if (item === undefined) return;
  if (sources.length > 0)
    await trx
      .insertInto('knowledge_sources')
      .values(sources.map((source) => ({ ...source, item_id: item.id })))
      .execute();
  await trx
    .insertInto('knowledge_versions')
    .values({ item_id: item.id, version: 1, content: stored(content), diff: stored(firstDiff(content)) })
    .execute();
}

/** The layer of a type, in the way packages/agents/src/seed.ts writes the layers of the platform. */
async function writeLayer(trx: Trx, layer: Layer): Promise<void> {
  const { product_type } = layer;
  const instructions = await trx
    .insertInto('instructions')
    .values({ org_id: null, layer: 'playbook', product_type })
    .onConflict((conflict) => conflict.constraint('instructions_one_key').doNothing())
    .returning('id')
    .executeTakeFirst();
  if (instructions === undefined) return;
  const items = layer.rules.map((text, index) => ({
    id: `playbook.${product_type}.${index + 1}`,
    version: 1,
    text,
    source: 'platform',
  }));
  const version = await trx
    .insertInto('instruction_versions')
    .values({
      org_id: null,
      instruction_id: instructions.id,
      version: 1,
      state: 'current',
      items: stored(items),
      summary: layer.summary,
      author_kind: 'platform_admin',
      made_current_at: sql<Date>`app.now()`,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  await trx
    .updateTable('instructions')
    .set({ current_version_id: version.id })
    .where('id', '=', instructions.id)
    .execute();
}

/** Version 1 of a playbook: its layer and every tactic that names the type. A type with any version keeps its own. */
async function writePlaybook(trx: Trx, type: string): Promise<void> {
  const known = await trx
    .selectFrom('playbook_versions')
    .select('id')
    .where('product_type', '=', type)
    .limit(1)
    .executeTakeFirst();
  if (known !== undefined) return;
  const { current_version_id } = await trx
    .selectFrom('instructions')
    .select('current_version_id')
    .where('layer', '=', 'playbook')
    .where('product_type', '=', type)
    .where('org_id', 'is', null)
    .executeTakeFirstOrThrow();
  const rows = await trx
    .selectFrom('knowledge_items')
    .select(['id as knowledge_item_id', 'version'])
    .where('kind', '=', 'tactic')
    .where('state', '=', 'live')
    .where(sql<boolean>`${type} = any (product_types)`)
    .orderBy('key')
    .execute();
  await trx
    .insertInto('playbook_versions')
    .values({
      product_type: type,
      version: 1,
      state: 'live',
      instruction_version_id: current_version_id,
      catalog_rows: stored(rows),
      override_reason: overrideReason,
      promoted_at: sql<Date>`app.now()`,
    })
    .execute();
}

const writeSetting = (trx: Trx, key: string, value: unknown) =>
  trx
    .insertInto('platform_settings')
    .values({ key, value: stored(value) })
    .onConflict((conflict) => conflict.column('key').doNothing())
    .execute();

const seed: Seed = async (trx) => {
  for (const item of readItems()) await writeItem(trx, item);
  const layers = readLayers();
  for (const layer of layers) await writeLayer(trx, layer);
  for (const { product_type } of layers) await writePlaybook(trx, product_type);

  const marks = read<Mark[]>('lists/trademarks.json');
  await writeSetting(
    trx,
    trademarksKey,
    marks.map(({ mark, spelling, not_in }) => trademarkSchema.parse({ mark, spelling, not_in })),
  );
  // With no price there is no row, so that a price of a later release still finds its place.
  const { prices } = read<Prices>('lists/api-call-prices.json');
  if (prices.length > 0)
    await writeSetting(
      trx,
      'sample.api_call_prices',
      Object.fromEntries(prices.map(({ engine, micros }) => [engine, micros])),
    );
};
export default seed;
