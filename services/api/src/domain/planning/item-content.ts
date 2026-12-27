/**
 * What a proposal or a change of a plan item says, checked against the records it names, and what the platform works
 * out of it: whether it fits the budgets, what its gates come to, and which standing approval could let it out.
 * Chapter 08 section 2, chapter 21 sections 3 and 26, chapter 28 section 2.
 */
import type { StandingKind } from '@superseo/api-contract/manifest/standing-kinds';
import { type InputOf, refuse } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/main/plan';
import { json } from '@superseo/db';
import { sql } from 'kysely';
import type { ReadContext } from '../../context.ts';
import { fitsBudgets } from '../machines/conditions.ts';
import { findAudience } from '../products/index.ts';
import { lacksOf } from '../tasks_drafts/gates.ts';
import { isSame } from '../venues/entry.ts';
import { gateStateOf, gatesOf } from './gates.ts';
import type { ItemRow } from './items.ts';
import { present, todayOf } from './names.ts';

type Operations = (typeof contracts)['operations'];
export type ProposeInput = InputOf<Operations['plan.item_propose']>;
export type ReviseInput = InputOf<Operations['plan.item_revise']>;
type Given = Omit<ReviseInput, 'item_id' | 'run_id' | 'left_out'>;

const microsPerCent = 10_000;

/** The kind of standing approval that could let such an item out, where that follows from what it says. 28 §2.2. */
function standingKindOf(
  item: Pick<ItemRow, 'route' | 'surface' | 'text_tier'>,
  directory: string | null,
): StandingKind | null {
  const isDraftOk = item.text_tier === 'draft_ok';
  if (item.route !== 'api' && item.route !== 'browser') return null;
  if (item.surface === 'stores') return 'listing_change';
  if (item.route === 'browser' && directory !== null) return 'directory_form';
  if (!isDraftOk) return null;
  if (item.surface === 'communities') return item.route === 'api' ? 'post_api' : 'browser_post';
  return item.surface === 'outreach' && item.route === 'api' ? 'email_first' : null;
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

  const route = orHeld(given.route, (held?.route ?? null) as NonNullable<Given['route']> | null);
  // Somebody asked for a yes each time where a standing approval of a kind would be possible.
  const heldHow = held?.runs_how === 'yes_each' && held.standing_kind !== null ? 'yes_each' : null;
  const asked =
    given.runs_how === undefined
      ? held?.runs_how === 'by_hand' && given.route === undefined
        ? 'by_hand'
        : heldHow
      : given.runs_how;
  const surface = given.surface ?? held?.surface ?? '';
  const text_tier = orHeld(
    given.text_tier,
    (held?.text_tier ?? null) as NonNullable<Given['text_tier']> | null,
  );
  const isElsewhere = [given.route, given.surface, given.text_tier, given.venue_id].some(
    (one) => one !== undefined,
  );
  const standing_kind =
    given.standing_kind !== undefined
      ? given.standing_kind
      : held !== null && !isElsewhere
        ? (held.standing_kind as StandingKind | null)
        : standingKindOf({ route, surface, text_tier }, venue?.directory_kind ?? null);
  if (given.standing_kind && route !== 'api' && route !== 'browser') {
    throw refuse.invalid(
      'standing_kind',
      'A standing approval covers what leaves by the API or the browser.',
    );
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
    evidence: given.evidence ?? held?.evidence ?? [],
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
    // `alone`: it may go alone once a standing approval covers it. Which one does is read when it is shown.
    runs_how:
      route === 'by_hand' || asked === 'by_hand'
        ? 'by_hand'
        : route === null
          ? null
          : standing_kind === null || asked === 'yes_each'
            ? 'yes_each'
            : 'alone',
    standing_kind,
    cost_cents,
    is_within_budget: await fitsBudgets(ctx.trx, {
      productId,
      campaignId: campaign_id,
      costMicros: (cost_cents ?? 0) * microsPerCent,
    }),
    needs_new_connection: given.needs_new_connection ?? held?.needs_new_connection ?? false,
    gates,
    ...gateStateOf(gates, await todayOf(ctx)),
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
