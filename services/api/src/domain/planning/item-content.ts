/**
 * What a proposal or a change of a plan item says, checked against the records it names, and what the platform works
 * out of it: whether it fits the budgets, what its gates come to, and which standing approval could let it out.
 * Chapter 08 section 2, chapter 21 sections 3 and 26, chapter 28 section 2.
 */
import {
  type StandingKind,
  standingKind,
  standingKinds,
} from '@superseo/api-contract/manifest/standing-kinds';
import { type InputOf, refuse } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/main/plan';
import { json } from '@superseo/db';
import { sql } from 'kysely';
import type { ReadContext } from '../../context.ts';
import { fitsBudgets } from '../machines/conditions.ts';
import { findAudience } from '../products/index.ts';
import { assertGateRecords, gateOf, lacksOf } from '../tasks_drafts/gates.ts';
import { assertRecord } from '../tasks_drafts/records.ts';
import { gateDeskOf } from '../tasks_drafts/tasks.ts';
import { isSame } from '../venues/entry.ts';
import { gateStateOf, gatesOf, showGates } from './gates.ts';
import type { ItemRow } from './items.ts';
import { present } from './names.ts';

type Operations = (typeof contracts)['operations'];
export type ProposeInput = InputOf<Operations['plan.item_propose']>;
export type ReviseInput = InputOf<Operations['plan.item_revise']>;
type Given = Omit<ReviseInput, 'item_id' | 'run_id' | 'left_out'>;

const microsPerCent = 10_000;

interface Leaving extends Pick<ItemRow, 'route' | 'surface' | 'text_tier'> {
  /** The place, where one is named. */
  readonly venue: { readonly directory_kind: string | null } | null;
}

/** What speaks against the kind for such an item. Null: nothing. Chapter 28 section 2.2. */
function whyNotKind(kind: StandingKind, { route, surface, text_tier, venue }: Leaving): string | null {
  const { routes, place_tier, task_kinds } = standingKind(kind);
  if (!(routes as readonly (string | null)[]).includes(route)) {
    return `A standing approval of the kind ${kind} covers what leaves by ${routes.join(' or ')}.`;
  }
  if (!task_kinds.some((task) => task.startsWith(`${surface}.`))) {
    return `A standing approval of the kind ${kind} covers no work of the surface ${surface}.`;
  }
  if (place_tier !== null && text_tier !== null && text_tier !== place_tier) {
    return `A standing approval of the kind ${kind} covers only texts of the tier ${place_tier}.`;
  }
  return kind === 'directory_form' && venue !== null && venue.directory_kind === null
    ? 'A standing approval of the kind directory_form covers directories, and the place is none.'
    : null;
}

/**
 * The kind of standing approval that could let such an item out, where what it says leaves one alone. A post and a
 * reply, or a listing and an answer to a review, leave by one route on one surface: there the item has to say which.
 */
function standingKindOf(item: Leaving): StandingKind | null {
  const possible = standingKinds
    .map(({ key }) => key)
    .filter((kind) => {
      if (whyNotKind(kind, item) !== null) return false;
      const isDirectory = (item.venue?.directory_kind ?? null) !== null;
      // A form is sent to a directory and a post is not. An answer by mail follows a first mail that the plan names.
      if (kind === 'directory_form' || kind === 'browser_post')
        return (kind === 'directory_form') === isDirectory;
      return kind !== 'email_answer';
    })
    // The place decides on the tier, and nobody read it yet.
    .filter((kind) => standingKind(kind).place_tier === null || item.text_tier !== null);
  return possible.length === 1 ? (possible[0] ?? null) : null;
}

async function campaignOf(ctx: ReadContext, id: string | null, productId: string) {
  if (id === null) return null;
  const campaign = await ctx.trx
    .selectFrom('campaigns')
    .select(['id', 'state', 'audience_id'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .where('product_id', '=', productId)
    .executeTakeFirst();
  if (campaign === undefined) throw refuse.notFound('campaign');
  return campaign;
}

/** Knowledge that is new to the item must hold, and must not be vetoed. What it rests on already is checked too. */
async function knowledgeOf(ctx: ReadContext, ids: readonly string[], productId: string) {
  if (ids.length === 0) return [];
  const rows = await ctx.trx
    .selectFrom('knowledge_items as k')
    .select([
      'k.id',
      'k.key',
      'k.version',
      'k.phase',
      'k.title',
      'k.state',
      sql<boolean>`exists (select from org_knowledge_prefs p where p.org_id = ${ctx.orgId} and p.item_id = k.id
        and p.kind = 'veto' and (p.product_id is null or p.product_id = ${productId}))`.as('is_vetoed'),
    ])
    .where('k.id', 'in', [...ids])
    .execute();
  const found = new Map(rows.map((row) => [row.id, row]));
  return ids.map((id) => {
    const row = found.get(id);
    if (row === undefined) throw refuse.notFound('knowledge item');
    if (row.is_vetoed) {
      throw refuse.state(
        'vetoed',
        `Your organization vetoed "${row.title}", so no item rests on it until the veto is cleared.`,
        'knowledge.clear',
      );
    }
    if (row.state === 'retired') {
      throw refuse.state('retired', `"${row.title}" no longer holds, so no new item rests on it.`);
    }
    return row;
  });
}

async function mustExist(
  ctx: ReadContext,
  table: 'org_lessons' | 'facts',
  ids: readonly string[],
  productId: string,
  what: string,
): Promise<void> {
  if (ids.length === 0) return;
  const rows = await ctx.trx
    .selectFrom(table)
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('id', 'in', [...ids])
    // A lesson and a fact of the whole organization name no product.
    .where((eb) => eb.or([eb('product_id', 'is', null), eb('product_id', '=', productId)]))
    .execute();
  if (rows.length < ids.length) throw refuse.notFound(what);
}

const orHeld = <Value>(given: Value | undefined, held: Value): Value => (given === undefined ? held : given);

/** The columns of an item as `given` leaves them. `held`: the item that is changed. */
export async function contentOf(ctx: ReadContext, productId: string, given: Given, held: ItemRow | null) {
  const campaign_id = orHeld(given.campaign_id, held?.campaign_id ?? null);
  const campaign = await campaignOf(ctx, campaign_id, productId);
  if (
    campaign !== null &&
    given.campaign_id !== undefined &&
    (campaign.state === 'finished' || campaign.state === 'discarded')
  ) {
    throw refuse.state(campaign.state, 'The campaign takes no new work.');
  }
  const audience_id = orHeld(
    given.audience_id,
    given.campaign_id === undefined
      ? (held?.audience_id ?? campaign?.audience_id ?? null)
      : (campaign?.audience_id ?? null),
  );
  if (audience_id !== null) {
    const audience = await findAudience(ctx, audience_id);
    if (audience.product_id !== productId) throw refuse.notFound('audience');
    if (campaign !== null && campaign.audience_id !== audience_id) {
      throw refuse.invalid('audience_id', 'The campaign has another audience. A campaign has one.');
    }
  }
  const venue_id = orHeld(given.venue_id, held?.venue_id ?? null);
  const venue =
    venue_id === null
      ? null
      : await ctx.trx
          .selectFrom('venues')
          .select(['id', 'directory_kind'])
          .where('id', '=', venue_id)
          .executeTakeFirst();
  if (venue === undefined) throw refuse.notFound('venue');

  const knowledge_item_ids = present(given.knowledge_item_ids ?? held?.knowledge_item_ids ?? []);
  const knowledge = await knowledgeOf(ctx, knowledge_item_ids, productId);
  const lesson_ids = present(given.lesson_ids ?? held?.lesson_ids ?? []);
  await mustExist(ctx, 'org_lessons', lesson_ids, productId, 'lesson');
  if (given.facts_needed !== undefined) {
    const named = present(given.facts_needed.map(({ fact_id }) => fact_id));
    await mustExist(ctx, 'facts', named, productId, 'fact');
  }
  for (const gate of given.gates ?? []) {
    const lacks = 'key' in gate ? lacksOf(gate) : null;
    if (lacks !== null) throw refuse.invalid('gates', lacks);
  }
  const desk = await gateDeskOf(ctx);
  await assertGateRecords(
    desk,
    productId,
    (given.gates ?? []).flatMap((gate) => ('key' in gate ? [gateOf(ctx.ids, gate)] : [])),
  );

  const normalizedEvidence =
    given.evidence === undefined
      ? undefined
      : await Promise.all(
          given.evidence.map(async (entry) => {
            if (entry.record === null) return entry;
            let record = entry.record;
            if (record.kind === 'audit') {
              const direct = await ctx.trx
                .selectFrom('audits')
                .select('id')
                .where('org_id', '=', ctx.orgId)
                .where('id', '=', record.id)
                .where('product_id', '=', productId)
                .executeTakeFirst();
              if (direct === undefined) {
                const byRun = await ctx.trx
                  .selectFrom('audits')
                  .select('id')
                  .where('org_id', '=', ctx.orgId)
                  .where('product_id', '=', productId)
                  .where('run_id', '=', record.id)
                  .executeTakeFirst();
                if (byRun !== undefined) record = { kind: 'audit', id: byRun.id };
              }
            }
            try {
              await assertRecord(desk, record, productId);
              return record === entry.record ? entry : { ...entry, record };
            } catch (error) {
              if (ctx.caller.kind !== 'platform_agent') throw error;
              const asRun = await ctx.trx
                .selectFrom('runs')
                .select('id')
                .where('org_id', '=', ctx.orgId)
                .where('id', '=', record.id)
                .where('product_id', '=', productId)
                .executeTakeFirst();
              return {
                ...entry,
                record: asRun === undefined ? null : { kind: 'run' as const, id: asRun.id },
              };
            }
          }),
        );

  const route = orHeld(given.route, (held?.route ?? null) as NonNullable<Given['route']> | null);
  // Somebody asked for a yes each time where a standing approval of a kind would be possible.
  const couldRun = held !== null && (held.standing_kind !== null || held.route === 'pull_request');
  const heldHow = held?.runs_how === 'yes_each' && couldRun ? 'yes_each' : null;
  const asked =
    given.runs_how === undefined
      ? held?.runs_how === 'by_hand' && given.route === undefined
        ? 'by_hand'
        : heldHow
      : given.runs_how;
  const rawSurface = given.surface ?? held?.surface ?? '';
  const surface =
    ctx.caller.kind === 'platform_agent' &&
    given.standing_kind === 'directory_form' &&
    route === 'browser' &&
    venue !== null &&
    venue.directory_kind !== null &&
    rawSurface !== 'communities' &&
    rawSurface !== 'answers'
      ? venue.directory_kind === 'assistant_directory'
        ? 'answers'
        : 'communities'
      : rawSurface;
  const text_tier = orHeld(
    given.text_tier,
    (held?.text_tier ?? null) as NonNullable<Given['text_tier']> | null,
  );
  const isElsewhere = [given.route, given.surface, given.text_tier, given.venue_id].some(
    (one) => one !== undefined,
  );
  const leaving = { route, surface, text_tier, venue };
  let standing_kind =
    given.standing_kind !== undefined
      ? given.standing_kind
      : held !== null && !isElsewhere
        ? (held.standing_kind as StandingKind | null)
        : standingKindOf(leaving);
  if (given.standing_kind) {
    const why = whyNotKind(given.standing_kind, leaving);
    if (why !== null) {
      if (ctx.caller.kind !== 'platform_agent') throw refuse.invalid('standing_kind', why);
      standing_kind = standingKindOf(leaving);
    }
  }

  const restsAnew = held === null || given.knowledge_item_ids !== undefined;
  const playbook = knowledge.find(({ key }) => key !== null);
  const cost_cents = orHeld(given.cost_cents, held?.cost_cents == null ? null : Number(held.cost_cents));
  const gates = given.gates ?? (held === null ? [] : gatesOf(held.gates));
  return {
    campaign_id,
    audience_id,
    venue_id,
    title: given.title ?? held?.title ?? '',
    detail: given.detail ?? held?.detail ?? '',
    surface,
    reasoning: given.reasoning ?? held?.reasoning ?? '',
    evidence: normalizedEvidence ?? held?.evidence ?? [],
    rejected_alternatives: given.rejected_alternatives ?? held?.rejected_alternatives ?? [],
    confidence: given.confidence ?? held?.confidence ?? 'low',
    expected_effect: orHeld(given.expected_effect, held?.expected_effect ?? null),
    risk: orHeld(given.risk, held?.risk ?? null),
    facts_needed: given.facts_needed ?? held?.facts_needed ?? [],
    mechanism: given.mechanism ?? held?.mechanism ?? '',
    how_we_will_know: given.how_we_will_know ?? held?.how_we_will_know ?? '',
    effort_minutes: given.effort_minutes ?? held?.effort_minutes ?? 0,
    is_weekly: given.is_weekly ?? held?.is_weekly ?? playbook?.phase === 'weekly',
    lead_time_days: orHeld(given.lead_time_days, held?.lead_time_days ?? null),
    route,
    text_tier,
    // `alone`: it may go alone once a standing approval covers it. Which one does is read when it is shown. The
    // platform opens a pull request on the customer's own repository by itself (08 section 3).
    runs_how:
      route === 'by_hand' || asked === 'by_hand'
        ? 'by_hand'
        : route === null
          ? null
          : asked === 'yes_each' || (standing_kind === null && route !== 'pull_request')
            ? 'yes_each'
            : 'alone',
    standing_kind,
    cost_cents,
    is_within_budget: await fitsBudgets(ctx, {
      productId,
      campaignId: campaign_id,
      costMicros: (cost_cents ?? 0) * microsPerCent,
    }),
    needs_new_connection: given.needs_new_connection ?? held?.needs_new_connection ?? false,
    gates,
    ...gateStateOf(await showGates(desk, { product_id: productId, campaign_id, venue_id }, gates)),
    knowledge_item_ids,
    lesson_ids,
    after_titles: given.after ?? held?.after_titles ?? [],
    // The row of the playbook that the item came from stays its row while it rests on the same knowledge.
    playbook_key: restsAnew ? (playbook?.key ?? null) : held.playbook_key,
    playbook_row_version: restsAnew ? (playbook?.version ?? null) : held.playbook_row_version,
  };
}
export type ItemContent = Awaited<ReturnType<typeof contentOf>>;

export const columnsOf = (content: ItemContent) => ({
  ...content,
  evidence: json(content.evidence),
  rejected_alternatives: json(content.rejected_alternatives),
  facts_needed: json(content.facts_needed),
  gates: json(content.gates),
});

/** What the platform works out changes with the day and the budgets, and is no change of the item. */
const workedOut = new Set(['is_within_budget', 'gate_state', 'blocked_until', 'blocked_on']);

/** The fields that say something else than before. */
export const changedIn = (content: ItemContent, held: ItemRow): string[] =>
  Object.entries(content).flatMap(([field, value]) => {
    const before = held[field as keyof ItemRow] ?? null;
    const same = field === 'cost_cents' && before !== null ? Number(before) : before;
    return workedOut.has(field) || isSame(same, value) ? [] : [field];
  });
