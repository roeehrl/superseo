/**
 * What the shared knowledge says beside the catalog about stores, open source, communities and outreach, with the
 * dated changes of those places, from `knowledge/findings/`. One file is one finding with its sources. Chapter 16
 * section 5.
 *
 * Every row is written once. From then on the knowledge is the admin app's, so an item that is there is left as it
 * is, one that was edited or retired among them.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { knowledgeVersionContentSchema } from '@superseo/api-contract/ops/main/knowledge';
import { sql } from 'kysely';
import type { Trx } from '../src/database.ts';
import type { Seed } from '../src/seed.ts';

const folder = fileURLToPath(new URL('../../../knowledge/findings', import.meta.url));
/** The surfaces of this file. The other folders of `knowledge/findings` have a seed of their own. */
const surfaces = ['stores', 'oss', 'communities', 'outreach'] as const;

/**
 * The day on which the sources were read. The next reading is due from here, for a change whose date has passed too:
 * the timer `knowledge_verification` looks at `verify_due_at` alone, and the weekly watch at dates still to come.
 */
const verifiedOn = '2026-12-25';

const stored = (value: unknown) => sql<string>`${JSON.stringify(value)}::jsonb`;

type Content = ReturnType<typeof knowledgeVersionContentSchema.parse>;

/**
 * A finding has no key, so its id comes from its path: a UUID of version 8, made from the hash. A file that is
 * renamed is another finding.
 */
function idOf(path: string): string {
  const hash = createHash('sha256').update(path).digest('hex');
  const variant = ((Number.parseInt(hash.slice(16, 17), 16) & 0x3) | 0x8).toString(16);
  return [
    hash.slice(0, 8),
    hash.slice(8, 12),
    `8${hash.slice(13, 16)}`,
    `${variant}${hash.slice(17, 20)}`,
    hash.slice(20, 32),
  ].join('-');
}

const readFindings = (): { id: string; content: Content }[] =>
  surfaces.flatMap((surface) =>
    readdirSync(`${folder}/${surface}`)
      .sort()
      .map((file) => {
        const path = `findings/${surface}/${file}`;
        const content = knowledgeVersionContentSchema.parse(
          JSON.parse(readFileSync(`${folder}/${surface}/${file}`, 'utf8')),
        );
        if (content.surface !== surface)
          throw new Error(`knowledge/${path} is about the surface ${content.surface}.`);
        if (content.key !== null) throw new Error(`knowledge/${path} has a key, which only the catalog has.`);
        if ((content.kind === 'dated_change') !== (content.effective_on !== null))
          throw new Error(`knowledge/${path} needs a date exactly when it is a dated change.`);
        return { id: idOf(path), content };
      }),
  );

/** What a first version changed: every field that it fills, as `knowledge.approve` writes it. */
const firstDiff = (content: Content) =>
  Object.fromEntries(
    Object.entries(content)
      .filter(([, after]) => after !== null)
      .map(([field, after]) => [field, { before: null, after }]),
  );

async function writeFinding(trx: Trx, id: string, content: Content): Promise<void> {
  const { sources, gates, ...values } = content;
  const item = await trx
    .insertInto('knowledge_items')
    .values({
      ...values,
      id,
      gates: stored(gates),
      last_verified_at: sql<Date>`${verifiedOn}::timestamptz`,
      verify_due_at: sql<Date>`${verifiedOn}::timestamptz + make_interval(days => ${values.verify_every_days})`,
    })
    .onConflict((conflict) => conflict.column('id').doNothing())
    .returning('id')
    .executeTakeFirst();
  if (item === undefined) return;
  await trx
    .insertInto('knowledge_sources')
    .values(sources.map((source) => ({ ...source, item_id: id })))
    .execute();
  await trx
    .insertInto('knowledge_versions')
    .values({ item_id: id, version: 1, content: stored(content), diff: stored(firstDiff(content)) })
    .execute();
}

const seed: Seed = async (trx) => {
  for (const { id, content } of readFindings()) await writeFinding(trx, id, content);
};
export default seed;
