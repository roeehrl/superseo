import type { FactState } from '@superseo/api-contract/manifest/machines/fact';
import { refuse, trademarkSchema, trademarksKey } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/fact';
import type { Facts, NameRules, NeverSay } from '@superseo/db';
import { type Selectable, sql } from 'kysely';
import { z } from 'zod';
import { type ActorRef, actorsOf } from '../../actors.ts';
import type { ReadContext, WriteContext } from '../../context.ts';
import { mainRoutes } from '../../declare.ts';
import { standingOnFacts } from '../../domain/release/trips.ts';
import { readingDesk, standingRefs } from '../../domain/releases/index.ts';
import { stoppedByEntries, stoppedByList } from '../../domain/tasks_drafts/stopped-by.ts';
import { isAfter, readCursor, toPage } from '../../page.ts';

type Fact = Selectable<Facts>;
type Entry = Selectable<NeverSay>;
type NameRule = Selectable<NameRules>;
type Named = Awaited<ReturnType<typeof actorsOf>>;

/** `proposed` and its like: who, through which agent, and when. */
const act = (named: Named, at: Date, ref: ActorRef) => ({ by: named(ref), at });

const factRefs = (fact: Fact): ActorRef[] => [
  { by: fact.proposed_by, via: fact.proposed_via_login_id, run: fact.proposed_run_id },
  { by: fact.confirmed_by, via: fact.confirmed_via_login_id },
  { by: fact.rejected_by, via: fact.rejected_via_login_id },
  { by: fact.retired_by, via: fact.retired_via_login_id },
];

function showFact(fact: Fact, named: Named) {
  const [proposed = {}, confirmed = {}, rejected = {}, retired = {}] = factRefs(fact);
  return {
    id: fact.id,
    product_id: fact.product_id,
    statement: fact.statement,
    state: fact.state as FactState,
    is_public: fact.is_public,
    valid_until: fact.valid_until,
    source: {
      source_id: fact.source_id,
      url: fact.source_url,
      place: fact.source_place,
      from_outside: fact.from_outside,
      changed_at: fact.source_changed_at,
    },
    replaces_fact_id: fact.replaces_fact_id,
    proposed: act(named, fact.created_at, proposed),
    confirmed: fact.confirmed_at === null ? null : act(named, fact.confirmed_at, confirmed),
    rejected:
      fact.rejected_at === null
        ? null
        : { ...act(named, fact.rejected_at, rejected), reason: fact.reject_reason ?? '' },
    retired: fact.retired_at === null ? null : act(named, fact.retired_at, retired),
  };
}

const entryRefs = (entry: Entry): ActorRef[] => [
  { by: entry.proposed_by, via: entry.proposed_via_login_id, run: entry.proposed_run_id },
  { by: entry.confirmed_by, via: entry.confirmed_via_login_id },
];

function showEntry(entry: Entry, named: Named) {
  const [proposed = {}, confirmed = {}] = entryRefs(entry);
  return {
    id: entry.id,
    product_id: entry.product_id,
    kind: entry.kind as 'phrase' | 'pattern' | 'topic' | 'name' | 'claim',
    value: entry.value,
    reason: entry.reason,
    state: entry.state as 'proposed' | 'confirmed' | 'rejected',
    from_outside: entry.from_outside,
    proposed: act(named, entry.created_at, proposed),
    confirmed: entry.confirmed_at === null ? null : act(named, entry.confirmed_at, confirmed),
  };
}

/** The row, for a caller who may see its product. A change locks it. */
async function findFact(ctx: ReadContext, id: string, lock = false): Promise<Fact> {
  let query = ctx.trx.selectFrom('facts').selectAll().where('org_id', '=', ctx.orgId).where('id', '=', id);
  if (lock) query = query.forUpdate();
  const fact = await query.executeTakeFirst();
  if (fact === undefined) throw refuse.notFound('fact');
  ctx.inScope(fact.product_id);
  return fact;
}

async function findEntry(ctx: ReadContext, id: string, lock = false): Promise<Entry> {
  let query = ctx.trx
    .selectFrom('never_say')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id);
  if (lock) query = query.forUpdate();
  const entry = await query.executeTakeFirst();
  if (entry === undefined) throw refuse.notFound('never-say entry');
  ctx.inScope(entry.product_id);
  return entry;
}

async function checkProduct(ctx: ReadContext, productId: string | null): Promise<void> {
  if (productId === null) return;
  const found = await ctx.trx
    .selectFrom('products')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', productId)
    .executeTakeFirst();
  if (found === undefined) throw refuse.notFound('product');
}

/** ProductProfile has the product's key in its address. */
async function showProduct(ctx: ReadContext, productId: string | null | undefined): Promise<void> {
  if (productId == null) return;
  const product = await ctx.trx
    .selectFrom('products')
    .select('key')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', productId)
    .executeTakeFirst();
  if (product !== undefined) ctx.show({ product: product.key });
}

async function answerFact(ctx: ReadContext, id: string) {
  const fact = await findFact(ctx, id);
  await showProduct(ctx, fact.product_id);
  return showFact(fact, await actorsOf(ctx, factRefs(fact)));
}

async function answerEntry(ctx: ReadContext, entry: Entry) {
  await showProduct(ctx, entry.product_id);
  return showEntry(entry, await actorsOf(ctx, entryRefs(entry)));
}

/** One entry for one thing, until it is rejected. */
const isThere = () =>
  refuse.state(
    'there',
    'The list has this entry already. A proposed one is confirmed by its id.',
    'fact.never_say_list',
  );

const about = (fact: Fact) => ({ kind: 'fact', id: fact.id, product_id: fact.product_id });

/** Waiting drafts that the change touches are checked again (23 sections 4 and 5). */
async function checkAgain(
  ctx: WriteContext,
  record: { kind: string; id: string },
  productId: string | null,
): Promise<{ drafts_checked_again: number }> {
  const { drafts } = await ctx.guardrails.sheetChanged(ctx.port, { record, product_id: productId });
  return { drafts_checked_again: drafts };
}

/** " 3 waiting drafts are checked again." */
async function draftsWords(
  ctx: ReadContext,
  record: { kind: string; id: string } | null,
  productId: string | null,
): Promise<string> {
  const { drafts } = await ctx.guardrails.waitingDrafts(ctx.port, { record, product_id: productId });
  return ` ${drafts} waiting ${drafts === 1 ? 'draft is' : 'drafts are'} checked again.`;
}

const mustBe = (fact: Fact, state: FactState, text: string, operation: string): void => {
  if (fact.state !== state) throw refuse.state(fact.state, text, operation);
};

/** Retires a fact, and pauses the standing approvals whose drafts rest on it (28 section 2.4). */
async function retire(ctx: WriteContext, fact: Fact): Promise<string[]> {
  await ctx.transition({
    table: 'facts',
    id: fact.id,
    from: ['confirmed'],
    to: 'retired',
    as: 'fact.retire',
    set: { retired_at: ctx.now, retired_by: ctx.who.membership_id, retired_via_login_id: ctx.who.login_id },
  });
  return ctx.trip('fact_changed', { kind: 'fact', id: fact.id });
}

async function names(ctx: ReadContext, productId: string | undefined) {
  const rows = await ctx.trx
    .selectFrom('name_rules')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .$if(productId !== undefined, (query) =>
      query.where((eb) => eb.or([eb('product_id', 'is', null), eb('product_id', '=', productId ?? null)])),
    )
    .orderBy('spelling')
    .orderBy('id')
    .execute();
  const named = await actorsOf(
    ctx,
    rows.map((row) => ({ by: row.set_by, via: row.set_via_login_id })),
  );
  const show = (row: NameRule) => ({
    id: row.id,
    product_id: row.product_id,
    spelling: row.spelling,
    set_by: named({ by: row.set_by, via: row.set_via_login_id }),
    set_at: row.set_at,
  });
  return {
    own_names: rows.filter((row) => row.kind === 'own_name').map(show),
    other_products: rows.filter((row) => row.kind === 'other_product').map(show),
  };
}

async function trademarks(ctx: ReadContext) {
  const row = await ctx.trx
    .selectFrom('platform_settings')
    .select('value')
    .where('key', '=', trademarksKey)
    .executeTakeFirst();
  return z.array(trademarkSchema).parse(row?.value ?? []);
}

/** What a list of names loses and gains. */
async function namesChange(
  ctx: ReadContext,
  input: {
    product_id: string | null;
    own_names?: string[] | undefined;
    other_products?: string[] | undefined;
  },
) {
  if (input.own_names === undefined && input.other_products === undefined) {
    throw refuse.invalid('own_names', 'Give own_names, other_products or both.');
  }
  await checkProduct(ctx, input.product_id);
  const held = await ctx.trx
    .selectFrom('name_rules')
    .select(['id', 'kind', 'spelling'])
    .where('org_id', '=', ctx.orgId)
    .where('product_id', input.product_id === null ? 'is' : '=', input.product_id)
    .execute();
  const change = (kind: 'own_name' | 'other_product', wanted: readonly string[] | undefined) => {
    if (wanted === undefined) return { kind, added: [], removed: [] };
    const now = held.filter((row) => row.kind === kind);
    return {
      kind,
      added: [...new Set(wanted)].filter((spelling) => !now.some((row) => row.spelling === spelling)),
      removed: now.filter((row) => !wanted.includes(row.spelling)),
    };
  };
  return [change('own_name', input.own_names), change('other_product', input.other_products)] as const;
}

export default mainRoutes(contracts, {
  'fact.list': {
    async run(ctx, input) {
      if (input.product_id !== undefined) await checkProduct(ctx, input.product_id);
      const { product_id: productId, states } = input;
      const rows = await ctx.trx
        .selectFrom('facts')
        .selectAll()
        .where('org_id', '=', ctx.orgId)
        .where(isAfter('created_at', 'id', readCursor(input.cursor)))
        .$if(productId !== undefined, (query) =>
          query.where((eb) =>
            eb.or([eb('product_id', 'is', null), eb('product_id', '=', productId ?? null)]),
          ),
        )
        .$if(states !== undefined, (query) => query.where('state', 'in', states ?? []))
        .$if(input.source_changed !== undefined, (query) =>
          query.where('source_changed_at', input.source_changed === true ? 'is not' : 'is', null),
        )
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .limit(input.limit + 1)
        .execute();
      await showProduct(ctx, productId);
      const named = await actorsOf(ctx, rows.flatMap(factRefs));
      const resting = await standingOnFacts(
        readingDesk(ctx),
        rows.map(({ id }) => id),
      );
      const refs = await standingRefs(
        ctx,
        resting.map(({ id }) => id),
      );
      const page = toPage(
        rows,
        input.limit,
        (row) => [row.created_at, row.id],
        (row) => ({
          ...showFact(row, named),
          standing_approvals: resting.flatMap(({ fact_id, id, state }) =>
            fact_id === row.id ? [{ id, sentence: refs.get(id)?.sentence ?? '', state }] : [],
          ),
        }),
      );
      return {
        ...page,
        stopped_28_days: await stoppedByList(ctx, 'fact_sheet', productId ?? ctx.productId),
      };
    },
  },

  'fact.propose': {
    async run(ctx, input) {
      const { source } = input;
      let productId = input.product_id;
      if (input.replaces_fact_id !== undefined) {
        const replaced = await findFact(ctx, input.replaces_fact_id);
        mustBe(replaced, 'confirmed', 'Only a confirmed fact can be changed.', 'fact.propose');
        if (replaced.product_id !== productId) {
          throw refuse.invalid('product_id', 'A change keeps the product of the fact it changes.');
        }
        productId = replaced.product_id;
      }
      await checkProduct(ctx, productId);
      if (source.source_id === undefined && source.url === undefined && source.place === undefined) {
        throw refuse.invalid('source', 'Say where it comes from: source_id, url or place.');
      }
      if (source.source_id !== undefined) {
        const found = await ctx.trx
          .selectFrom('product_sources')
          .select('product_id')
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', source.source_id)
          .executeTakeFirst();
        if (found === undefined || (productId !== null && found.product_id !== productId)) {
          throw refuse.notFound('source');
        }
        ctx.inScope(found.product_id);
      }
      const fact = await ctx.trx
        .insertInto('facts')
        .values({
          org_id: ctx.orgId,
          product_id: productId,
          statement: input.statement,
          source_id: source.source_id ?? null,
          source_url: source.url ?? null,
          source_place: source.place ?? null,
          from_outside: source.from_outside,
          is_public: input.is_public,
          valid_until: input.valid_until,
          replaces_fact_id: input.replaces_fact_id ?? null,
          proposed_by: ctx.who.membership_id,
          proposed_via_login_id: ctx.who.login_id,
          proposed_run_id: ctx.who.run_id,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      await ctx.created({ table: 'facts', id: fact.id, state: 'proposed', product_id: productId });
      ctx.record(about(fact));
      return answerFact(ctx, fact.id);
    },
  },

  'fact.confirm': {
    async would(ctx, input) {
      const fact = await findFact(ctx, input.fact_id);
      mustBe(fact, 'proposed', 'Only a proposed fact can be confirmed.', 'fact.list');
      const replaces = fact.replaces_fact_id === null ? '' : ' The fact it changes is retired.';
      const drafts = await draftsWords(ctx, about(fact), fact.product_id);
      return { what: `Drafts could say: "${fact.statement}".${replaces}${drafts}` };
    },
    async run(ctx, input) {
      const fact = await findFact(ctx, input.fact_id, true);
      await ctx.transition({
        table: 'facts',
        id: fact.id,
        from: ['proposed'],
        to: 'confirmed',
        set: {
          confirmed_at: ctx.now,
          confirmed_by: ctx.who.membership_id,
          confirmed_via_login_id: ctx.who.login_id,
        },
      });
      ctx.record(about(fact));
      if (fact.replaces_fact_id !== null) {
        const replaced = await findFact(ctx, fact.replaces_fact_id, true);
        if (replaced.state === 'confirmed') {
          await retire(ctx, replaced);
          await checkAgain(ctx, about(replaced), replaced.product_id);
          ctx.audit({ details: { retired_fact_id: replaced.id } });
        }
      }
      const checked = await checkAgain(ctx, about(fact), fact.product_id);
      return { fact: await answerFact(ctx, fact.id), ...checked };
    },
  },

  'fact.reject': {
    async run(ctx, input) {
      const fact = await findFact(ctx, input.fact_id, true);
      await ctx.transition({
        table: 'facts',
        id: fact.id,
        from: ['proposed'],
        to: 'rejected',
        set: {
          rejected_at: ctx.now,
          rejected_by: ctx.who.membership_id,
          rejected_via_login_id: ctx.who.login_id,
          reject_reason: input.reason,
        },
      });
      ctx.record(about(fact));
      ctx.audit({ reason: input.reason });
      return answerFact(ctx, fact.id);
    },
  },

  'fact.retire': {
    async would(ctx, input) {
      const fact = await findFact(ctx, input.fact_id);
      mustBe(fact, 'confirmed', 'Only a confirmed fact can be retired.', 'fact.list');
      const drafts = await draftsWords(ctx, about(fact), fact.product_id);
      return {
        what: `No draft could say any more: "${fact.statement}".${drafts} A standing approval whose drafts rest on it pauses.`,
      };
    },
    async run(ctx, input) {
      const fact = await findFact(ctx, input.fact_id, true);
      const paused = await retire(ctx, fact);
      ctx.record(about(fact));
      const checked = await checkAgain(ctx, about(fact), fact.product_id);
      return { fact: await answerFact(ctx, fact.id), ...checked, standing_approvals_paused: paused };
    },
  },

  'fact.never_say_list': {
    async run(ctx, input) {
      if (input.product_id !== undefined) await checkProduct(ctx, input.product_id);
      const { product_id: productId, states } = input;
      const rows = await ctx.trx
        .selectFrom('never_say')
        .selectAll()
        .where('org_id', '=', ctx.orgId)
        .where(isAfter('created_at', 'id', readCursor(input.cursor)))
        .$if(productId !== undefined, (query) =>
          query.where((eb) =>
            eb.or([eb('product_id', 'is', null), eb('product_id', '=', productId ?? null)]),
          ),
        )
        .$if(states !== undefined, (query) => query.where('state', 'in', states ?? []))
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .limit(input.limit + 1)
        .execute();
      await showProduct(ctx, productId);
      const named = await actorsOf(ctx, rows.flatMap(entryRefs));
      const about = productId ?? ctx.productId;
      const stopped = await stoppedByEntries(ctx, rows, about);
      const page = toPage(
        rows,
        input.limit,
        (row) => [row.created_at, row.id],
        (row) => ({ ...showEntry(row, named), stopped_28_days: stopped.get(row.id) ?? null }),
      );
      return {
        ...page,
        stopped_28_days: await stoppedByList(ctx, 'never_say', about),
        names: await names(ctx, productId),
        trademarks: await trademarks(ctx),
      };
    },
  },

  'fact.never_say_propose': {
    async run(ctx, input) {
      await checkProduct(ctx, input.product_id);
      const entry = await ctx.trx
        .insertInto('never_say')
        .values({
          org_id: ctx.orgId,
          product_id: input.product_id,
          kind: input.kind,
          value: input.value,
          reason: input.reason,
          from_outside: input.from_outside,
          proposed_by: ctx.who.membership_id,
          proposed_via_login_id: ctx.who.login_id,
          proposed_run_id: ctx.who.run_id,
        })
        .onConflict((conflict) => conflict.doNothing())
        .returningAll()
        .executeTakeFirst();
      if (entry === undefined) throw isThere();
      ctx.record({ kind: 'never_say', id: entry.id, product_id: entry.product_id });
      return answerEntry(ctx, entry);
    },
  },

  'fact.never_say_add': {
    async run(ctx, input) {
      const confirmed = {
        state: 'confirmed',
        confirmed_at: ctx.now,
        confirmed_by: ctx.who.membership_id,
        confirmed_via_login_id: ctx.who.login_id,
      };
      let entry: Entry | undefined;
      if (input.entry_id !== undefined) {
        const waiting = await findEntry(ctx, input.entry_id, true);
        if (waiting.state !== 'proposed') {
          throw refuse.state(waiting.state, 'Only a proposed entry can be confirmed.', 'fact.never_say_list');
        }
        entry = await ctx.trx
          .updateTable('never_say')
          .set(confirmed)
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', waiting.id)
          .returningAll()
          .executeTakeFirstOrThrow();
      } else {
        if (input.kind === undefined || input.value === undefined) {
          throw refuse.invalid('kind', 'phrase, pattern, topic, name or claim.');
        }
        await checkProduct(ctx, input.product_id);
        entry = await ctx.trx
          .insertInto('never_say')
          .values({
            org_id: ctx.orgId,
            product_id: input.product_id,
            kind: input.kind,
            value: input.value,
            reason: input.reason,
            proposed_by: ctx.who.membership_id,
            proposed_via_login_id: ctx.who.login_id,
            proposed_run_id: ctx.who.run_id,
            ...confirmed,
          })
          .onConflict((conflict) => conflict.doNothing())
          .returningAll()
          .executeTakeFirst();
        if (entry === undefined) throw isThere();
      }
      const record = { kind: 'never_say', id: entry.id, product_id: entry.product_id };
      ctx.record(record);
      const checked = await checkAgain(ctx, record, entry.product_id);
      return { entry: await answerEntry(ctx, entry), ...checked };
    },
  },

  'fact.never_say_remove': {
    async would(ctx, input) {
      const entry = await findEntry(ctx, input.entry_id);
      const record = { kind: 'never_say', id: entry.id };
      const drafts = await draftsWords(ctx, record, entry.product_id);
      return {
        what: `The never-say check would no longer stop the ${entry.kind} "${entry.value}".${drafts}`,
      };
    },
    async run(ctx, input) {
      const entry = await findEntry(ctx, input.entry_id, true);
      const answer = await answerEntry(ctx, entry);
      const record = { kind: 'never_say', id: entry.id, product_id: entry.product_id };
      await ctx.trx
        .deleteFrom('never_say')
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', entry.id)
        .execute();
      ctx.record(record);
      ctx.audit({ reason: input.reason, details: { kind: entry.kind } });
      const checked = await checkAgain(ctx, record, entry.product_id);
      return { entry: answer, ...checked };
    },
  },

  'fact.names_get': {
    async run(ctx, input) {
      if (input.product_id !== undefined) await checkProduct(ctx, input.product_id);
      await showProduct(ctx, input.product_id);
      return names(ctx, input.product_id);
    },
  },

  'fact.names_set': {
    async would(ctx, input) {
      const changes = await namesChange(ctx, input);
      const words = changes.flatMap(({ kind, added, removed }) => {
        const what = kind === 'own_name' ? 'own names' : 'other products a draft may name';
        return [
          ...(added.length === 0 ? [] : [`added to ${what}: ${added.join(', ')}`]),
          ...(removed.length === 0
            ? []
            : [`taken from ${what}: ${removed.map((row) => row.spelling).join(', ')}`]),
        ];
      });
      const drafts = await draftsWords(ctx, null, input.product_id);
      return {
        what:
          words.length === 0
            ? 'The names are already so. Nothing changes.'
            : `${sentence(words.join('; '))}.${drafts}`,
      };
    },
    async run(ctx, input) {
      await sql`select pg_advisory_xact_lock(hashtextextended(${`names:${ctx.orgId}`}, 0))`.execute(ctx.trx);
      const changes = await namesChange(ctx, input);
      const removed = changes.flatMap((change) => change.removed.map((row) => row.id));
      const added = changes.flatMap(({ kind, added: spellings }) =>
        spellings.map((spelling) => ({
          org_id: ctx.orgId,
          product_id: input.product_id,
          kind,
          spelling,
          set_by: ctx.who.membership_id,
          set_via_login_id: ctx.who.login_id,
          set_at: ctx.now,
        })),
      );
      if (removed.length > 0) {
        await ctx.trx
          .deleteFrom('name_rules')
          .where('org_id', '=', ctx.orgId)
          .where('id', 'in', removed)
          .execute();
      }
      if (added.length > 0) await ctx.trx.insertInto('name_rules').values(added).execute();
      // The names belong to the product, or to the organization.
      const record =
        input.product_id === null
          ? { kind: 'organization', id: ctx.orgId }
          : { kind: 'product', id: input.product_id };
      ctx.record({ ...record, product_id: input.product_id });
      ctx.audit({ details: { added: added.length, removed: removed.length } });
      const changed = added.length + removed.length > 0;
      if (!changed) ctx.unchanged();
      const checked = changed ? await checkAgain(ctx, record, input.product_id) : { drafts_checked_again: 0 };
      await showProduct(ctx, input.product_id);
      return { ...(await names(ctx, input.product_id ?? undefined)), ...checked };
    },
  },
});

const sentence = (words: string): string => `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
