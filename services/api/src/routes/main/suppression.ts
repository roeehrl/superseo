import { refuse } from '@superseo/api-contract/ops';
import contracts, { suppressionSourceSchema } from '@superseo/api-contract/ops/main/suppression';
import { sql } from 'kysely';
import { actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { mainRoutes } from '../../declare.ts';
import {
  type EntryRow,
  type EntrySource,
  entriesFor,
  entryName,
  entryRefs,
  findToLift,
  importEntries,
  keepTextsOfFewer,
  liftEntry,
  plainValue,
  putOnList,
  readTarget,
  showEntry,
} from '../../domain/outreach/index.ts';
import { deskOf } from '../../domain/release/desk.ts';
import { isAfter, readCursor, toPage } from '../../page.ts';

/** For each address, the last sequence that wrote to it before it was put on the list. */
async function sequencesBefore(ctx: ReadContext, rows: readonly EntryRow[]) {
  const { rows: found } = await sql<{ entry_id: string; id: string; name: string; step: number }>`
    select distinct on (x.id) x.id as entry_id, s.id, s.name, e.step_sent as step
    from suppression x
      join lead_people p on p.org_id = x.org_id and p.email = x.value
      join sequence_enrollments e on e.org_id = p.org_id and e.lead_person_id = p.id
      join sequences s on s.org_id = e.org_id and s.id = e.sequence_id
    where x.org_id = ${ctx.orgId} and x.id = any (${rows.map(({ id }) => id)}::uuid[]) and x.kind = 'address'
      and e.created_at <= x.added_at
      and (${ctx.productId}::uuid is null or s.product_id = ${ctx.productId})
    order by x.id, e.created_at desc, e.id`.execute(ctx.trx);
  return new Map(found.map(({ entry_id, ...sequence }) => [entry_id, sequence]));
}

async function countList(ctx: ReadContext) {
  const { rows } = await sql<{ kind: string; source: string; count: string; written_to: string }>`
    select x.kind, x.source, count(*) as count, count(*) filter (where exists (
        select from lead_people p join sequence_enrollments e on e.org_id = p.org_id and e.lead_person_id = p.id
        where p.org_id = x.org_id and e.step_sent > 0 and case x.kind when 'address' then p.email = x.value
          else right('.' || lower(split_part(p.email::text, '@', 2)), length(x.value::text) + 1)
            = '.' || lower(x.value::text) end)) as written_to
    from suppression x where x.org_id = ${ctx.orgId} and x.lifted_at is null group by x.kind, x.source`.execute(
    ctx.trx,
  );
  const sum = (some: (row: (typeof rows)[number]) => boolean, key: 'count' | 'written_to' = 'count') =>
    rows.filter(some).reduce((total, row) => total + Number(row[key]), 0);
  return {
    all: sum(() => true),
    addresses: sum(({ kind }) => kind === 'address'),
    domains: sum(({ kind }) => kind === 'domain'),
    by_source: Object.fromEntries(
      suppressionSourceSchema.options.map((source) => [source, sum((row) => row.source === source)]),
    ) as Record<(typeof suppressionSourceSchema.options)[number], number>,
    written_to: sum(() => true, 'written_to'),
  };
}

/**
 * Where an entry comes from. An agent of the platform and a job read the mail and name the source. What a member
 * or their coding agent enters is a person's entry: only the recipient's own acts are theirs (14 section 7).
 */
function sourceOf(
  ctx: ReadContext,
  given: { readonly source?: EntrySource | undefined; readonly reason: string },
): EntrySource {
  if (ctx.caller.kind === 'platform_agent') {
    if (given.source === undefined) {
      throw refuse.invalid('source', 'Say what put it on the list, such as reply.');
    }
    return given.source;
  }
  if (given.reason === '') throw refuse.invalid('reason', 'Say why, in a few words.');
  if (ctx.caller.kind === 'job') return given.source ?? 'person';
  if (given.source !== undefined && given.source !== 'person') {
    throw refuse.invalid(
      'source',
      'What a person puts on the list has the source "person". Say the rest in the reason.',
    );
  }
  return 'person';
}

const mine = <Row extends { readonly id: string; readonly name: string; readonly product_id: string }>(
  ctx: ReadContext,
  rows: readonly Row[],
) =>
  rows
    .filter(({ product_id }) => ctx.productId === null || product_id === ctx.productId)
    .map(({ id, name }) => ({ id, name }));

export default mainRoutes(contracts, {
  'suppression.list': {
    async run(ctx, input) {
      let query = ctx.trx
        .selectFrom('suppression')
        .selectAll()
        .where('org_id', '=', ctx.orgId)
        .where('lifted_at', 'is', null);
      if (input.kind !== undefined) query = query.where('kind', '=', input.kind);
      if (input.source !== undefined) query = query.where('source', '=', input.source);
      if (input.search !== undefined) {
        query = query.where(sql<boolean>`strpos(lower(value::text), ${input.search.toLowerCase()}) > 0`);
      }
      const rows = await query
        .where(isAfter('added_at', 'id', readCursor(input.cursor)))
        .orderBy('added_at', 'desc')
        .orderBy('id', 'desc')
        .limit(input.limit + 1)
        .execute();
      const named = await actorsOf(ctx, rows.map(entryRefs));
      const before = await sequencesBefore(ctx, rows);
      return {
        ...toPage(
          rows,
          input.limit,
          (row) => [row.added_at, row.id],
          (row) => ({ ...showEntry(row, named), from_sequence: before.get(row.id) ?? null }),
        ),
        counts: await countList(ctx),
      };
    },
  },

  'suppression.check': {
    async run(ctx, input) {
      const target = readTarget(input.address, 'address');
      const rows = await entriesFor(ctx.trx, ctx.orgId, target);
      const named = await actorsOf(ctx, rows.map(entryRefs));
      return {
        address: target.value,
        is_suppressed: rows.length > 0,
        entries: rows.map((row) => showEntry(row, named)),
      };
    },
  },

  'suppression.add': {
    async run(ctx, input) {
      const value = plainValue(input.kind, input.value);
      const { entry, was_there, changed, stopped, leads } = await putOnList(deskOf(ctx), {
        kind: input.kind,
        value,
        reason: input.reason,
        source: sourceOf(ctx, input),
      });
      await keepTextsOfFewer(ctx, stopped.sequence_ids);
      const sequences =
        stopped.sequence_ids.length === 0
          ? []
          : await ctx.trx
              .selectFrom('sequences')
              .select(['id', 'name', 'product_id'])
              .where('org_id', '=', ctx.orgId)
              .where('id', 'in', [...stopped.sequence_ids])
              .orderBy('name')
              .orderBy('id')
              .execute();
      if (!changed && stopped.people === 0) ctx.unchanged();
      else ctx.record({ kind: 'suppression', id: entry.id, name: entryName(entry) });
      const named = await actorsOf(ctx, [entryRefs(entry)]);
      return {
        entry: showEntry(entry, named),
        was_there,
        stopped: {
          people: stopped.people,
          messages: stopped.messages,
          sequences: mine(ctx, sequences),
        },
        leads: mine(ctx, leads),
      };
    },
  },

  'suppression.import': {
    async run(ctx, input) {
      // The rows may each have a reason, and one of the whole list serves those that have none.
      const reason = input.entries.every((entry) => Boolean(entry.reason)) ? 'given' : input.reason;
      return importEntries(ctx, input, sourceOf(ctx, { source: input.source, reason }));
    },
  },

  'suppression.remove': {
    async would(ctx, input) {
      const entry = await findToLift(ctx, input.suppression_id);
      return {
        what: `${entry.value} comes off the do-not-contact list, and can be written to again. Nobody who was stopped starts again.`,
      };
    },
    async run(ctx, input) {
      const { entry, lifted_at, leads, still } = await liftEntry(ctx, input.suppression_id, input.reason);
      const named = await actorsOf(ctx, [entry, ...still].map(entryRefs));
      return {
        entry: showEntry(entry, named),
        lifted_at,
        leads: mine(ctx, leads),
        still_held_by: still.map((row) => showEntry(row, named)),
      };
    },
  },
});
