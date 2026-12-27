/**
 * The knowledge base as an agent reads it, and the vectors that it is searched by. Chapter 16 sections 4 to 6. The
 * search itself is the operation `knowledge.search`, which has `embedQuery` make a vector of the words before its
 * transaction. A definition calls `knowledgeFor`, which goes through that operation.
 */
import type { Database, Trx } from '@superseo/db';
import { CallFailed, loadRoute, type ModelLayer } from '@superseo/llm';
import { z } from 'zod';
import type { Reference, RunKit } from './define.ts';

/** The one model that makes vectors now. Those of two models cannot be compared, also where the lengths agree. */
async function embeddingModel(trx: Trx, orgId: string | null): Promise<string | null> {
  return (await loadRoute(trx, 'embed.text', orgId))?.pairs[0]?.model ?? null;
}

/**
 * The words of a search as a vector, or null where none can be had now: no model answers, a budget is spent, or the provider
 * refuses the words. The search then goes by the words themselves.
 * Makes a model call, so it stands outside a transaction.
 */
export async function embedQuery(
  model: Pick<ModelLayer, 'embed'>,
  words: string,
  orgId: string,
): Promise<readonly number[] | null> {
  if (words.trim() === '') return null;
  try {
    const { vectors } = await model.embed({ org_id: orgId, texts: [words] });
    return vectors[0] ?? null;
  } catch (error) {
    if (error instanceof CallFailed) return null;
    throw error;
  }
}

/** The text that the vector of an item is made from. */
const embeddedText = (item: {
  title: string;
  statement: string;
  works_when: string;
  fails_when: string;
}): string =>
  [
    item.title,
    item.statement,
    ...(item.works_when === '' ? [] : [`Works when: ${item.works_when}`]),
    ...(item.fails_when === '' ? [] : [`Fails when: ${item.fails_when}`]),
  ].join('\n');

export interface EmbedKnowledge {
  /** The handle of the admin app: the main app may not write the shared knowledge. */
  readonly platform: Database;
  readonly model: Pick<ModelLayer, 'embed'>;
}

const perCall = 50;

/**
 * Gives a vector to each item that has none, that changed since, or whose vector is of an earlier model. Called
 * after a change of the knowledge base and after a change of the route of `embed.text`. Answers how many.
 */
export async function embedKnowledge(deps: EmbedKnowledge, itemIds?: readonly string[]): Promise<number> {
  const { platform, model } = deps;
  const caller = { kind: 'job', app: 'admin' } as const;
  let done = 0;
  let after = '00000000-0000-0000-0000-000000000000';
  for (;;) {
    const items = await platform.transaction(caller, async (trx) => {
      const current = await embeddingModel(trx, null);
      if (current === null) throw new Error('No model is set for embed.text');
      let query = trx
        .selectFrom('knowledge_items')
        .select(['id', 'version', 'title', 'statement', 'works_when', 'fails_when'])
        .where('state', '!=', 'retired')
        .where('id', '>', after);
      query =
        itemIds === undefined
          ? query.where((eb) =>
              eb.or([eb('embedding', 'is', null), eb('embedding_model', 'is distinct from', current)]),
            )
          : query.where('id', 'in', [...itemIds]);
      return query.orderBy('id').limit(perCall).execute();
    });
    if (items.length === 0) return done;
    const { model: maker, vectors } = await model.embed({ org_id: null, texts: items.map(embeddedText) });
    await platform.transaction(caller, async (trx) => {
      for (const [index, { id, version }] of items.entries()) {
        const vector = vectors[index];
        if (vector === undefined) throw new Error('The model left an item without its vector');
        const { numUpdatedRows } = await trx
          .updateTable('knowledge_items')
          .set({ embedding: `[${vector.join(',')}]`, embedding_model: maker })
          .where('id', '=', id)
          // It was changed meanwhile: whoever changed it asks for the vector of the new text.
          .where('version', '=', version)
          .executeTakeFirst();
        done += Number(numUpdatedRows);
      }
    });
    after = items.at(-1)?.id ?? after;
  }
}

const shownItem = z.looseObject({
  title: z.string(),
  key: z.string().nullable().optional(),
  statement: z.string().optional(),
  summary: z.string().optional(),
  works_when: z.string().optional(),
  fails_when: z.string().optional(),
  confidence: z.string().optional(),
  stale: z.boolean().optional(),
});
const shownItems = z.looseObject({ items: z.array(shownItem) });

/** For the `gather` of a definition: the knowledge that fits a task, as blocks of layer 9. */
export async function knowledgeFor(
  kit: RunKit,
  asked: Readonly<Record<string, unknown>>,
): Promise<readonly Reference[]> {
  const answer = await kit.call('knowledge.search', asked);
  if (answer.status !== 'ok') return [];
  const found = shownItems.safeParse(answer.data);
  if (!found.success || found.data.items.length === 0) return [];
  const text = found.data.items
    .map((item) => {
      const { title, key, statement, summary, works_when, fails_when, confidence, stale } = item;
      const lines = [
        `## ${title}`,
        key ? `Key: ${key}` : '',
        statement || summary || '',
        works_when ? `Works when: ${works_when}` : '',
        fails_when ? `Fails when: ${fails_when}` : '',
        confidence ? `Confidence: ${confidence}` : '',
        stale === true ? 'Not verified lately: say so where you rest on it.' : '',
      ];
      return lines.filter((line) => line !== '').join('\n');
    })
    .join('\n\n');
  return [{ title: 'What the platform knows about this', text, isKnowledge: true }];
}
