/** What the numbers show. Chapter 15 section 12, chapter 21 section 19. */
import { confidenceLevels } from '@superseo/api-contract/manifest/metrics';
import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/insight';
import { json } from '@superseo/db';
import { sql } from 'kysely';
import { actorsOf } from '../../actors.ts';
import type { ReadContext, WriteContext } from '../../context.ts';
import { mainRoutes } from '../../declare.ts';
import { recordPrediction } from '../../domain/instructions/predictions.ts';
import { showChecks } from '../../domain/metrics/checks.ts';
import {
  type Claim,
  checkEvidence,
  isReadOn,
  judgesSearch,
  mostSure,
  openEvidence,
  placeOfConfidence,
  saysUnshownChange,
} from '../../domain/metrics/evidence.ts';
import { daysBefore, marksIn, updateThatFreezes, windowOf } from '../../domain/metrics/index.ts';
import {
  fillIn,
  findInsight,
  type InsightRow,
  numberIn,
  showInsights,
  slotNames,
  textsOf,
} from '../../domain/metrics/insights.ts';
import { findProduct, mustBeInUse } from '../../domain/products/find.ts';
import { addDays } from '../../domain/release/zone.ts';
import { runOfProduct } from '../../domain/runs/of-product.ts';
import { mustBeThere } from '../../named.ts';
import { isAfter, readCursor, toPage } from '../../page.ts';

async function showOne(ctx: ReadContext, row: InsightRow) {
  const [shown] = await showInsights(ctx, [row]);
  return shown as NonNullable<typeof shown>;
}

/** "28 days" is the name of the window and no measured value. */
const hasOwnNumber = (sentence: string): boolean =>
  /\d/.test(sentence.replace(/\{[a-z_]+\}/g, '').replace(/\b28[- ]days?\b/g, ''));

const saysRank =
  /\brank(?:s|ed|ing)?\b|\bposition\b|\bnumber one\b|\bfirst place\b|\btop (?:spot|\w+)\b|#\s*\{/i;

async function findCampaign(ctx: ReadContext, id: string, productId: string): Promise<void> {
  const campaign = await ctx.trx
    .selectFrom('campaigns')
    .select('product_id')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (campaign?.product_id !== productId) throw refuse.notFound('campaign');
}

/**
 * The run that says it, for "who said so" and for the reading: the agent's own, or the Analyst's that it asked and
 * whose result it records (15 section 12.1). Nobody else speaks for a run: a person is named themselves.
 */
async function runOf(ctx: WriteContext, asked: string | null | undefined, productId: string) {
  const own = ctx.who.run_id;
  const id = asked ?? own;
  if (id === null) return null;
  if (own === null) {
    throw refuse.invalid('run_id', 'Only an agent of the platform names a run. Leave it out: you are named.');
  }
  const run = await runOfProduct(ctx, id, productId);
  if (id !== own && run.parent_run_id !== own) {
    throw refuse.invalid('run_id', 'Name your own run, or one that you started.');
  }
  return run.id;
}

/** Each text that holds a number of its own is refused by its name. */
function checkTexts(input: {
  readonly sentence: string;
  readonly mechanism: string;
  readonly confidence_reason: string;
  readonly other_explanations: readonly string[];
}): void {
  const { sentence, mechanism, confidence_reason, other_explanations } = input;
  for (const [field, texts] of Object.entries({
    sentence: [sentence],
    mechanism: [mechanism],
    confidence_reason: [confidence_reason],
    other_explanations,
  })) {
    if (texts.some(hasOwnNumber)) {
      throw refuse.invalid(field, 'A number is typed in it. Use a slot that points at a stored number.');
    }
  }
}

/** The first insight of a run marks its reading: as read, or as read once more by a later run. */
async function markReading(
  ctx: WriteContext,
  { id, runId, productId, today }: { id: string; runId: string | null; productId: string; today: string },
) {
  const reading = await ctx.trx
    .selectFrom('readings')
    .select(['id', 'product_id', 'state', 'due_on', 'run_id', 'read_again_run_id'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst();
  if (reading === undefined || reading.product_id !== productId) throw refuse.notFound('reading');
  if (reading.due_on > today) {
    throw refuse.state(
      reading.state,
      `Its block is read from ${reading.due_on} on, when the sources have settled.`,
      'insight.list',
    );
  }
  if (reading.state === 'due') {
    await ctx.transition({ table: 'readings', id, from: ['due'], to: 'read', set: { run_id: runId } });
  } else if (reading.state === 'read' && runId !== null && reading.run_id !== runId) {
    const set = { read_again_run_id: runId };
    await ctx.transition({ table: 'readings', id, from: ['read'], to: 'read_again', set });
  }
}

const refOf = (row: InsightRow, who: 'disputed' | 'dismissed') => ({
  by: row[`${who}_by`],
  via: row[`${who}_via_login_id`],
});

const about = ({
  id,
  surface,
  kind,
  product_id,
}: Pick<InsightRow, 'id' | 'surface' | 'kind' | 'product_id'>) => ({
  kind: 'insight',
  id,
  name: `${surface} ${kind}`,
  product_id,
});

export default mainRoutes(contracts, {
  'insight.list': {
    async run(ctx, input) {
      await mustBeThere(ctx, input);
      const productId = input.product_id ?? ctx.productId;
      if (productId !== null) await findProduct(ctx, productId);
      const { campaign_id, reading_id, surface, kinds, states, confidence, metric } = input;
      let query = ctx.trx
        .selectFrom('insights')
        .selectAll()
        .where('org_id', '=', ctx.orgId)
        .where(isAfter('insights.created_at', 'insights.id', readCursor(input.cursor)));
      if (productId !== null) query = query.where('product_id', '=', productId);
      if (campaign_id !== undefined) query = query.where('campaign_id', '=', campaign_id);
      if (reading_id !== undefined) query = query.where('reading_id', '=', reading_id);
      if (surface !== undefined) query = query.where('surface', '=', surface);
      if (kinds !== undefined) query = query.where('kind', 'in', kinds);
      if (states !== undefined) query = query.where('state', 'in', states);
      if (confidence !== undefined) query = query.where('confidence', 'in', confidence);
      if (metric !== undefined) {
        query = query.where(
          sql<boolean>`exists (select from jsonb_array_elements_text(evidence) e where split_part(e, '?', 1) = ${metric})`,
        );
      }
      const rows = await query
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .limit(input.limit + 1)
        .execute();
      const page = toPage(
        rows,
        input.limit,
        (row) => [row.created_at, row.id],
        (row) => row,
      );
      return { items: await showInsights(ctx, page.items), next_cursor: page.next_cursor };
    },
  },

  'insight.get': {
    async run(ctx, input) {
      const row = await findInsight(ctx, input.insight_id);
      const shown = await showOne(ctx, row);
      const { today } = await windowOf(ctx);
      const evidence = await openEvidence(ctx, shown.evidence);
      const reading =
        row.reading_id === null
          ? undefined
          : await ctx.trx
              .selectFrom('readings')
              .select(['id', 'block_start', 'block_end', 'state', 'missing_metrics'])
              .where('org_id', '=', ctx.orgId)
              .where('id', '=', row.reading_id)
              .executeTakeFirst();
      const named = await actorsOf(ctx, [refOf(row, 'disputed'), refOf(row, 'dismissed')]);
      const checks = showChecks(
        evidence.flatMap((one) => (one.kind === 'check' && one.check !== null ? [one.check] : [])),
      );
      return {
        ...shown,
        other_explanations: row.other_explanations.map((text) => fillIn(text, shown.slots)),
        evidence_opened: evidence.map((one) => {
          const none = {
            reference: one.reference,
            kind: one.kind,
            value: null,
            check: null,
            experiment: null,
          };
          if (one.kind === 'value') return { ...none, value: one.value };
          if (one.kind === 'check') {
            return { ...none, check: checks.find(({ id }) => id === one.check?.id) ?? null };
          }
          const { experiment } = one;
          if (experiment === null) return none;
          const hasResult = isReadOn(experiment, today) && experiment.result !== null;
          if (hasResult) {
            ctx.outside({
              from: 'store_console',
              source: `The result of experiment ${experiment.id}, as the store states it`,
              read_at: experiment.result_recorded_at ?? experiment.updated_at,
              text: JSON.stringify(experiment.result),
            });
          }
          return {
            ...none,
            experiment: {
              id: experiment.id,
              store: experiment.store,
              locale: experiment.locale,
              element: experiment.element,
              state: experiment.state,
              read_after: experiment.read_after,
              has_result: hasResult,
            },
          };
        }),
        reading:
          reading === undefined
            ? null
            : { ...reading, state: reading.state as 'due' | 'read' | 'read_again' },
        run_id: row.run_id,
        disputed:
          row.disputed_at === null ? null : { by: named(refOf(row, 'disputed')), at: row.disputed_at },
        dismissed:
          row.dismissed_at === null ? null : { by: named(refOf(row, 'dismissed')), at: row.dismissed_at },
        superseded_at: row.superseded_at,
      };
    },
  },

  'insight.save': {
    async run(ctx, input) {
      const { sentence, slots, kind, surface, confidence } = input;
      const answered =
        input.answers_id === undefined || input.answers_id === null
          ? undefined
          : await findInsight(ctx, input.answers_id, true);
      const replaced =
        input.replaces_id === undefined || input.replaces_id === null
          ? undefined
          : await findInsight(ctx, input.replaces_id, true);
      if (answered !== undefined && replaced !== undefined) {
        throw refuse.invalid('replaces_id', 'An insight is kept or replaced, not both.');
      }
      const productId = input.product_id ?? ctx.productId ?? answered?.product_id ?? replaced?.product_id;
      if (productId === undefined) throw refuse.invalid('product_id', 'An insight is about one product.');
      mustBeInUse(await findProduct(ctx, productId));
      if (answered !== undefined && answered.product_id !== productId) throw refuse.notFound('insight');
      if (replaced !== undefined && replaced.product_id !== productId) throw refuse.notFound('insight');
      if (answered !== undefined && answered.state !== 'disputed') {
        throw refuse.state(answered.state, 'Only a disputed insight waits for an answer.', 'insight.get');
      }
      if (replaced !== undefined && !['new', 'disputed', 'dismissed'].includes(replaced.state)) {
        throw refuse.state(replaced.state, 'It is not replaced any more.', 'insight.get');
      }
      if (input.campaign_id != null) await findCampaign(ctx, input.campaign_id, productId);
      await mustBeThere(ctx, { reading_id: input.reading_id });
      const runId = await runOf(ctx, input.run_id, productId);

      // No text holds a number of its own, and each slot is one of the list.
      const names = slotNames(...textsOf(input));
      const given = slots.map(({ slot }) => slot);
      if (new Set(given).size !== given.length) throw refuse.invalid('slots', 'A slot is given twice.');
      if (names.length !== given.length || names.some((name) => !given.includes(name))) {
        throw refuse.invalid('slots', 'The slots of the texts and of the list are not the same.');
      }
      checkTexts(input);

      const { today } = await windowOf(ctx);
      const texts = [...new Set([...input.evidence, ...slots.map(({ lineage }) => lineage)])];
      const evidence = await openEvidence(ctx, texts);
      checkEvidence(evidence, { productId, kind, surface, today });
      const values = new Map(
        evidence.flatMap((one) =>
          one.kind === 'value' && one.value !== null ? [[one.reference, one.value] as const] : [],
        ),
      );
      const stored = Object.fromEntries(
        slots.map(({ slot, lineage, value: which }) => {
          const value = values.get(lineage);
          const saved = value === undefined ? null : numberIn(value, which);
          if (saved === null) {
            throw refuse.invalid('slots', `{${slot}} does not point at a stored number that is shown.`);
          }
          return [slot, { lineage, value: which, saved }];
        }),
      );
      const used = [...values.values()];
      if (used.some(({ metric }) => metric.startsWith('answers.')) && saysRank.test(sentence)) {
        throw refuse.invalid('sentence', 'An AI engine has no rank. Say the share, with its range.');
      }

      const claim: Claim = { kind, surface, evidence, slots };
      if (judgesSearch(claim)) {
        const update = await updateThatFreezes(ctx, today, productId);
        if (update !== undefined) {
          const until = update.ends_on === null ? null : addDays(update.ends_on, 8);
          throw refuse.state(
            'frozen',
            until === null
              ? 'A ranking update is under way. No search number is judged until a week after it ends.'
              : `A ranking update has just ended. No search number is judged before ${until}.`,
          );
        }
      }
      if (confidence !== 'too_few_to_tell' && saysUnshownChange(claim)) {
        throw refuse.invalid(
          'kind',
          'No number that it rests on shows a change. Say too_few_to_tell, or no_change.',
        );
      }
      const windows = used.map(({ window }) => window).sort((a, b) => (a.from < b.from ? -1 : 1));
      const [first] = windows;
      const marks =
        first === undefined
          ? []
          : await marksIn(
              ctx,
              {
                from: daysBefore(first).from,
                to:
                  windows
                    .map(({ to }) => to)
                    .sort()
                    .at(-1) ?? first.to,
              },
              productId,
            );
      const ceiling = mostSure(claim, marks);
      if (placeOfConfidence(confidence) < placeOfConfidence(ceiling.level)) {
        const label = confidenceLevels.find(({ key }) => key === ceiling.level)?.label ?? ceiling.level;
        throw refuse.invalid('confidence', `The evidence allows ${label} at most. ${ceiling.why}.`);
      }

      const written = {
        campaign_id: input.campaign_id ?? answered?.campaign_id ?? null,
        reading_id: input.reading_id ?? answered?.reading_id ?? null,
        surface,
        kind,
        sentence,
        slots: stored,
        evidence: json(texts),
        confidence,
        confidence_reason: input.confidence_reason,
        mechanism: input.mechanism,
        other_explanations: input.other_explanations,
        run_id: runId,
        saved_by: ctx.who.membership_id,
        saved_via_login_id: ctx.who.login_id,
      };
      let id: string;
      if (answered === undefined) {
        id = ctx.ids.next();
        await ctx.trx
          .insertInto('insights')
          .values({ id, org_id: ctx.orgId, product_id: productId, ...written })
          .execute();
        await ctx.created({ table: 'insights', id, state: 'new', product_id: productId });
      } else {
        id = answered.id;
        await ctx.trx
          .updateTable('insights')
          .set(written)
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', id)
          .execute();
        await ctx.transition({ table: 'insights', id, from: ['disputed'], to: 'new' });
      }
      if (replaced !== undefined) {
        await ctx.transition({
          table: 'insights',
          id: replaced.id,
          to: 'superseded',
          set: { superseded_by: id },
        });
      }
      const checks = input.checks_lesson ?? null;
      if (checks !== null) {
        if (ctx.caller.kind !== 'platform_agent')
          throw refuse.invalid(
            'checks_lesson',
            'Only an agent of the platform checks what a lesson predicted.',
          );
        if (written.reading_id === null)
          throw refuse.invalid('reading_id', 'A prediction is checked at a reading. Name it.');
        // Too little to go by is no check: the next reading looks again.
        if (confidence === 'too_few_to_tell' || kind === 'missing_number')
          throw refuse.invalid('checks_lesson', 'The numbers are too few to say whether it held.');
        const reading_id = written.reading_id;
        await recordPrediction(ctx, { ...checks, reading_id, product_id: productId, sentence });
        ctx.audit({ details: { ...checks, reading_id } });
      }
      if (input.reading_id != null) {
        await markReading(ctx, { id: input.reading_id, runId, productId, today });
      }
      ctx.record(about({ ...written, id, product_id: productId }));
      return showOne(ctx, await findInsight(ctx, id));
    },
  },

  'insight.dispute': {
    async run(ctx, input) {
      const row = await findInsight(ctx, input.insight_id, true);
      mustBeInUse(await findProduct(ctx, row.product_id));
      await ctx.transition({
        table: 'insights',
        id: row.id,
        from: ['new'],
        to: 'disputed',
        set: { objection: input.objection },
      });
      // A person has answered, so what rests on it is not accepted by default any more. 15 section 12.3.
      const waits = await ctx.trx
        .updateTable('revisions')
        .set({ default_action: 'wait' })
        .where('org_id', '=', ctx.orgId)
        .where('product_id', '=', row.product_id)
        .where('state', '=', 'proposed')
        .where('default_action', '<>', 'wait')
        .where((eb) =>
          eb.or([
            sql<boolean>`${row.id}::uuid = any(insight_ids)`,
            ...(row.revision_id === null ? [] : [eb('id', '=', row.revision_id)]),
          ]),
        )
        .returning('id')
        .execute();
      ctx.record(about(row));
      ctx.audit({ reason: input.objection, details: { waiting_revision_ids: waits.map(({ id }) => id) } });
      return showOne(ctx, await findInsight(ctx, row.id));
    },
  },

  'insight.dismiss': {
    async run(ctx, input) {
      const row = await findInsight(ctx, input.insight_id, true);
      mustBeInUse(await findProduct(ctx, row.product_id));
      await ctx.transition({ table: 'insights', id: row.id, from: ['new'], to: 'dismissed' });
      ctx.record(about(row));
      return showOne(ctx, await findInsight(ctx, row.id));
    },
  },
});
