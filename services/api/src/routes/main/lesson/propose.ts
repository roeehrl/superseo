/** A lesson with its evidence, waiting for a yes or for the organization's wait to end. 16 sections 7.2 and 7.3. */
import { refuse } from '@superseo/api-contract/ops';
import contracts, { type LessonChange } from '@superseo/api-contract/ops/main/lesson';
import { json } from '@superseo/db';
import { sql } from 'kysely';
import type { ReadContext, WriteContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import {
  changesWhatPeopleHold,
  evidenceKey,
  itemBehind,
  keyIs,
  layerKey,
  layerRows,
  needProduct,
  outsideSourceOf,
  readEvidence,
  refuseThin,
  showLesson,
  tryLesson,
  versionRows,
} from '../../../domain/instructions/index.ts';
import { raiseTask, waits } from '../../../domain/machines/index.ts';
import { findRun } from '../../../domain/runs/index.ts';

type Asked =
  | string
  | {
      layer: LessonChange['layer'];
      campaign_id?: string | undefined;
      agent_type?: LessonChange['agent_type'] | undefined;
      do: LessonChange['do'];
      item_id?: string | undefined;
      text?: string | undefined;
    };

/** The one rule of one layer that the lesson changes, with what the rule says now. */
async function changeOf(ctx: ReadContext, asked: Asked, productId: string | null): Promise<LessonChange> {
  if (typeof asked === 'string') {
    return {
      layer: productId === null ? 'organization' : 'product',
      product_id: productId,
      campaign_id: null,
      agent_type: null,
      do: 'add',
      item_id: null,
      text: asked,
      before: null,
    };
  }
  const { layer, do: does, item_id, text } = asked;
  if (layer === 'organization' && productId !== null) {
    throw refuse.invalid('change', 'A lesson of one product changes no rule for all of them.');
  }
  const key = await layerKey(ctx, {
    layer,
    product_id: layer === 'organization' ? null : productId,
    campaign_id: asked.campaign_id,
    agent_type: asked.agent_type,
  });
  if ((does === 'add') !== (item_id === undefined)) {
    throw refuse.invalid(
      'change',
      does === 'add' ? 'A new rule has no id yet.' : 'Name the rule that changes by `item_id`.',
    );
  }
  if ((does === 'retire') !== (text === undefined)) {
    throw refuse.invalid(
      'change',
      does === 'retire' ? 'A retired rule has no text.' : 'Say what the rule says.',
    );
  }
  let before: string | null = null;
  if (item_id !== undefined) {
    const [row] = await layerRows(ctx, keyIs(key));
    const [current] =
      row === undefined || row.current_version_id === null
        ? []
        : await versionRows(ctx, sql`v.id = ${row.current_version_id}::uuid`);
    const item = current?.items.find(({ id }) => id === item_id);
    if (item === undefined) throw refuse.invalid('change', 'The layer has no such rule now.');
    if (item.text === text) throw refuse.invalid('change', 'The rule says that already.');
    before = item.text;
  }
  return {
    layer,
    product_id: key.product_id,
    campaign_id: key.campaign_id,
    agent_type: key.agent_type,
    do: does,
    item_id: item_id ?? null,
    text: text ?? null,
    before,
  };
}

/** The item of the knowledge base that the caller names, which has to hold still. */
async function needItem(ctx: ReadContext, id: string): Promise<string> {
  const item = await ctx.trx
    .selectFrom('knowledge_items')
    .select(['id', 'state'])
    .where('id', '=', id)
    .executeTakeFirst();
  if (item === undefined) throw refuse.notFound('knowledge item');
  if (item.state === 'retired') {
    throw refuse.invalid('knowledge_item_id', 'That item is retired, and no plan rests on it any more.');
  }
  return item.id;
}

/** The first reading that is due and can check it. */
async function nextReading(ctx: ReadContext, productId: string | null) {
  const { rows } = await sql<{ reading_id: string; due_on: string }>`
    select id as reading_id, due_on::text from readings
    where org_id = ${ctx.orgId} and state = 'due' and (${productId}::uuid is null or product_id = ${productId}::uuid)
    order by due_on, id limit 1`.execute(ctx.trx);
  return rows[0] ?? null;
}

/** The same sentence that waits already is one lesson and not two. */
async function openWith(ctx: WriteContext, statement: string, productId: string | null) {
  await sql`select pg_advisory_xact_lock(hashtextextended(${`org_lessons ${ctx.orgId}`}, 0))`.execute(
    ctx.trx,
  );
  const { rows } = await sql<{ id: string; statement: string }>`
    select id, statement from org_lessons where org_id = ${ctx.orgId} and state = 'proposed'
      and product_id is not distinct from ${productId}::uuid and lower(statement) = lower(${statement})`.execute(
    ctx.trx,
  );
  return rows[0];
}

export default mainPart(contracts, {
  'lesson.propose': {
    async run(ctx, input) {
      const { statement } = input;
      const productId = input.product_id ?? ctx.productId;
      const product = productId === null ? null : await needProduct(ctx, productId);
      const run = input.run_id == null ? null : await findRun(ctx, input.run_id);
      const change = await changeOf(ctx, input.change, productId);
      const held = [statement, change.text ?? ''].flatMap((text) => changesWhatPeopleHold(text) ?? []);
      if (held[0] !== undefined) {
        throw refuse.guardrail(
          'lesson_scope',
          `A lesson cannot change ${held[0]}. Only a person does that, by their own act.`,
        );
      }

      const refs = [...input.insight_ids.map((id) => ({ kind: 'insight' as const, id })), ...input.evidence];
      const unique = [...new Map(refs.map((ref) => [evidenceKey(ref), ref])).values()];
      if (unique.length === 0) {
        throw refuse.invalid(
          'evidence',
          'Name what it rests on: insights, results or decisions of a person.',
        );
      }
      const found = await readEvidence(ctx, unique);
      const evidence = unique.map((ref) => {
        const one = found.get(evidenceKey(ref));
        if (one === undefined) throw refuse.notFound(ref.kind.replace('_', ' '));
        if (one.product_id !== null) ctx.inScope(one.product_id);
        if (productId !== null && one.product_id !== null && one.product_id !== productId) {
          throw refuse.invalid(
            'evidence',
            `The ${ref.kind.replace('_', ' ')} "${one.text}" is of another product.`,
          );
        }
        return one;
      });
      refuseThin(evidence);
      const products = new Set(evidence.flatMap(({ product_id }) => product_id ?? []));
      if (ctx.caller.kind === 'platform_agent' && productId === null && products.size < 2) {
        throw refuse.invalid(
          'evidence',
          'A lesson for the whole organization needs the same thing at two products.',
        );
      }

      const open = await openWith(ctx, statement, productId);
      if (open !== undefined) {
        ctx.unchanged();
        ctx.record({ kind: 'org_lesson', id: open.id, name: open.statement, product_id: productId });
        return showLesson(ctx, open.id);
      }

      const outsideSource = outsideSourceOf(evidence);
      const rests = outsideSource !== null;
      const id = ctx.ids.next();
      const reading = await nextReading(ctx, productId);
      const knowledge_item_id =
        input.knowledge_item_id == null
          ? await itemBehind(ctx, unique)
          : await needItem(ctx, input.knowledge_item_id);
      await ctx.trx
        .insertInto('org_lessons')
        .values({
          id,
          org_id: ctx.orgId,
          product_id: productId,
          statement,
          scope: productId === null ? 'organization' : 'product',
          evidence: json(unique.map((ref) => ({ ...ref }))),
          rests_on_outside_text: rests,
          outside_source: outsideSource,
          prediction: input.prediction ?? 'The next reading shows the same again.',
          prediction_reading: reading === null ? null : json({ ...reading }),
          change: json({ ...change }),
          knowledge_item_id,
          ...(await waits.lesson(ctx.port, { rests_on_outside_text: rests })),
          proposed_by: ctx.who.membership_id,
          proposed_via_login_id: ctx.who.login_id,
          proposed_run_id: run?.id ?? ctx.who.run_id,
          created_at: ctx.now,
        })
        .execute();
      await ctx.created({ table: 'org_lessons', id, state: 'proposed', product_id: productId });
      // A task is always of one product. A lesson for all of them reaches the person by its notice.
      if (product !== null) {
        await raiseTask(ctx.port, {
          product_id: product.id,
          kind: 'knowledge.lesson_review',
          title: `Read a lesson: ${statement}`,
          reason: rests
            ? `It rests on text from outside (${outsideSource}), so it waits for you.`
            : 'It changes how the agents work from now on.',
          record: { kind: 'org_lesson', id },
          minutes: 2,
        });
      }
      const isTested = await tryLesson(ctx, { id, statement }, change);
      // Never the agent whose instruction would change judges the evidence (16 section 7.3, step 2).
      await ctx.enqueue({
        kind: 'lesson.grade',
        payload: { org_lesson_id: id },
        key: `lesson.grade:${id}`,
      });
      ctx.record({ kind: 'org_lesson', id, name: statement, product_id: productId });
      ctx.audit({
        details: {
          evidence: unique.length,
          rests_on_outside_text: rests,
          layer: change.layer,
          does: change.do,
          is_tested: isTested,
        },
      });
      return showLesson(ctx, id);
    },
  },
});
