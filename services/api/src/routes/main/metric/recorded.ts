/** What people write down beside the collected numbers: marks, outcomes and answers. Chapter 15 sections 3, 5 and 7.8. */
import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/metric';
import { sql } from 'kysely';
import { actorsOf } from '../../../actors.ts';
import type { WriteContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import { showMarks, sourceName, timeZoneOf } from '../../../domain/metrics/index.ts';
import { isCurrent } from '../../../domain/metrics/rows.ts';
import { findProduct, mustBeInUse } from '../../../domain/products/find.ts';
import { localTime } from '../../../domain/release/zone.ts';

/** The bundle of another mark, which gets one when it has none. */
async function bundleOf(
  ctx: WriteContext,
  id: string,
  productId: string | null,
): Promise<{ readonly bundle_id: string; readonly changed_mark_id: string | null }> {
  const mark = await ctx.trx
    .selectFrom('annotations')
    .select(['id', 'product_id', 'bundle_id'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst();
  if (mark === undefined) throw refuse.notFound('mark');
  if (mark.product_id !== null) ctx.inScope(mark.product_id);
  if (mark.product_id !== null && productId !== null && mark.product_id !== productId) {
    throw refuse.invalid('bundle_with_id', 'That mark is on another product.');
  }
  if (mark.bundle_id !== null) return { bundle_id: mark.bundle_id, changed_mark_id: null };
  if (mark.product_id === null && ctx.productId !== null) {
    // The mark stands on every product, and an agent of one changes nothing of the others.
    throw refuse.scope(
      'That mark is of the whole organization and is in no bundle yet. A person can bundle it.',
    );
  }
  const bundle_id = ctx.ids.next();
  await ctx.trx
    .updateTable('annotations')
    .set({ bundle_id })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .execute();
  return { bundle_id, changed_mark_id: id };
}

/** The day that is meant, which nobody can record before it came. */
function dayOf(today: string, asked: string | undefined): string {
  if (asked !== undefined && asked > today) {
    throw refuse.invalid('day', 'This day has not come yet.');
  }
  return asked ?? today;
}

/** The entry that a correction replaces. */
async function findEntry(ctx: WriteContext, id: string, productId: string | undefined) {
  const entry = await ctx.trx
    .selectFrom('metric_snapshots as s')
    .select([
      's.id',
      's.product_id',
      's.metric_key',
      's.source',
      's.day',
      's.time_zone',
      isCurrent.as('is_current'),
    ])
    .where('s.org_id', '=', ctx.orgId)
    .where('s.id', '=', id)
    .executeTakeFirst();
  if (entry === undefined || entry.product_id === null) throw refuse.notFound('entry');
  ctx.inScope(entry.product_id);
  if (productId !== undefined && productId !== entry.product_id) throw refuse.notFound('entry');
  if (entry.source !== 'person' || !entry.metric_key.startsWith('outcome.')) {
    throw refuse.invalid('replaces_id', 'Only an outcome that a person entered is corrected by hand.');
  }
  return { ...entry, product_id: entry.product_id };
}

export default mainPart(contracts, {
  'metric.annotation_add': {
    async run(ctx, input) {
      const productId = input.product_id ?? ctx.productId;
      if (productId !== null) mustBeInUse(await findProduct(ctx, productId));
      const { subject, kind, starts_on, note } = input;
      const ends_on = input.ends_on === undefined ? starts_on : input.ends_on;
      if (ends_on !== null && ends_on < starts_on) {
        throw refuse.invalid('ends_on', 'It ends before it begins.');
      }
      const { bundle_id, changed_mark_id } =
        input.bundle_with_id === undefined
          ? { bundle_id: null, changed_mark_id: null }
          : await bundleOf(ctx, input.bundle_with_id, productId);
      if (changed_mark_id !== null) ctx.audit({ details: { bundle_id, changed_mark_id } });
      const { caller } = ctx;
      const mark = await ctx.trx
        .insertInto('annotations')
        .values({
          id: ctx.ids.next(),
          org_id: ctx.orgId,
          product_id: productId,
          subject,
          kind,
          starts_on,
          ends_on,
          source: caller.kind === 'platform_agent' ? caller.agentType : 'person',
          note,
          bundle_id,
          created_by: ctx.who.membership_id,
          created_via_login_id: ctx.who.login_id,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      ctx.record({
        kind: 'annotation',
        id: mark.id,
        name: `${kind.replaceAll('_', ' ')}, ${starts_on}`,
        product_id: productId,
      });
      const [shown] = await showMarks(ctx, [mark]);
      if (shown === undefined) throw new Error(`The mark ${mark.id} was not made`);
      return shown;
    },
  },

  'metric.value_record': {
    async run(ctx, input) {
      const { replaces_id, outcome_type, value, note } = input;
      let old: Awaited<ReturnType<typeof findEntry>> | null = null;
      if (replaces_id !== undefined) {
        // The table is append-only, so two corrections of one entry are kept apart by a lock on its id.
        await sql`select pg_advisory_xact_lock(hashtextextended(${replaces_id}, 0))`.execute(ctx.trx);
        old = await findEntry(ctx, replaces_id, input.product_id);
        if (!old.is_current) {
          throw refuse.state('superseded', 'It was corrected already. Correct the entry that replaced it.');
        }
        if (outcome_type !== undefined && `outcome.${outcome_type}` !== old.metric_key) {
          throw refuse.invalid(
            'outcome_type',
            'A correction keeps the type. Correct this one to 0, and record the other.',
          );
        }
      }
      const productId = old?.product_id ?? input.product_id;
      if (productId === undefined) throw refuse.invalid('product_id', 'An outcome is one of a product.');
      if (old === null && outcome_type === undefined) {
        throw refuse.invalid('outcome_type', 'Say what happened, such as demo_booked.');
      }
      if (old === null && value === 0) {
        throw refuse.invalid('value', 'An outcome that did not happen is not recorded.');
      }
      mustBeInUse(await findProduct(ctx, productId));
      const metric = old?.metric_key ?? `outcome.${outcome_type}`;
      const time_zone = await timeZoneOf(ctx);
      const day = dayOf(localTime(ctx.now, time_zone).date, input.day ?? old?.day);
      const row = await ctx.trx
        .insertInto('metric_snapshots')
        .values({
          id: ctx.ids.next(),
          org_id: ctx.orgId,
          product_id: productId,
          metric_key: metric,
          source: 'person',
          day,
          time_zone,
          value,
          fetched_at: ctx.now,
          supersedes: old?.id ?? null,
          entered_by: ctx.who.membership_id,
          entered_via_login_id: ctx.who.login_id,
          note,
        })
        .returning(['id', 'fetched_at', 'entered_by', 'entered_via_login_id'])
        .executeTakeFirstOrThrow();
      const name = sourceName(metric.slice('outcome.'.length));
      ctx.record({ kind: 'metric_snapshot', id: row.id, name: `${name}, ${day}`, product_id: productId });
      ctx.audit({ details: { metric, day, value, ...(old === null ? {} : { replaces_id: old.id }) } });
      const ref = { by: row.entered_by, via: row.entered_via_login_id };
      const named = await actorsOf(ctx, [ref]);
      return {
        id: row.id,
        product_id: productId,
        metric,
        name,
        day,
        time_zone,
        value,
        note,
        entered_by: named(ref),
        entered_at: row.fetched_at,
        replaces_id: old?.id ?? null,
      };
    },
  },

  'metric.answer_record': {
    async run(ctx, input) {
      mustBeInUse(await findProduct(ctx, input.product_id));
      const time_zone = await timeZoneOf(ctx);
      const day = dayOf(localTime(ctx.now, time_zone).date, input.day);
      const id = ctx.ids.next();
      await ctx.trx
        .insertInto('metric_snapshots')
        .values({
          id,
          org_id: ctx.orgId,
          product_id: input.product_id,
          metric_key: 'selfreport.source',
          source: 'product_form',
          day,
          time_zone,
          text_value: input.answer,
          fetched_at: ctx.now,
          entered_by: ctx.who.membership_id,
          entered_via_login_id: ctx.who.login_id,
        })
        .execute();
      ctx.record({
        kind: 'metric_snapshot',
        id,
        name: `An answer to "how did you hear about us", ${day}`,
        product_id: input.product_id,
      });
      return { id, product_id: input.product_id, day, recorded_at: ctx.now };
    },
  },
});
