/** Proposes plan items. Chapter 22 section 7. */
import { standingKindSchema } from '@superseo/api-contract/manifest/standing-kinds';
import { leftOutTacticSchema } from '@superseo/api-contract/ops/main/plan';
import { idSchema } from '@superseo/api-contract/primitives';
import { z } from 'zod';
import { defineAgentType, resultOf } from '../../define.ts';
import { knowledgeFor } from '../../knowledge.ts';
import {
  isRow,
  numberOf,
  type Row,
  read,
  readAll,
  readWhole,
  referenceOf,
  routeSchema,
  rowOf,
  rowsOf,
  surfaceSchema,
  textOf,
  textTierSchema,
} from '../shared.ts';

const itemSchema = z.strictObject({
  /** The disputed item that this one changes. Null for a new one. */
  item_id: idSchema.nullable(),
  title: z.string().min(1),
  detail: z.string().min(1),
  surface: surfaceSchema,
  audience_id: idSchema.nullable(),
  venue_id: idSchema.nullable(),
  route: routeSchema.nullable(),
  text_tier: textTierSchema.nullable(),
  /**
   * What leaves: a post or a reply, a change of a listing or an answer to a review. Null where the route and the place
   * leave one kind alone.
   */
  standing_kind: standingKindSchema.nullable(),
  reasoning: z.string().min(1),
  knowledge_item_ids: z.array(idSchema),
  lesson_ids: z.array(idSchema),
  rejected_alternatives: z.array(z.strictObject({ what: z.string(), why: z.string() })),
  confidence: z.enum(['low', 'medium', 'high']),
  gates: z.array(z.strictObject({ gate: z.string(), opens: z.string() })),
  lead_time_days: z.int().nonnegative(),
  effort_minutes: z.int().nonnegative(),
  how_we_will_know: z.string().min(1),
  cost_cents: z.int().nonnegative(),
  needs_new_connection: z.boolean(),
  /** Work that a person does by hand is offered, and nothing waits for it. */
  is_optional: z.boolean(),
  /** Titles of items of this plan that have to be done before it. */
  after: z.array(z.string()),
  /** The open question that it rests on, where it rests on one. */
  open_question: z.string().nullable(),
});
type Item = z.infer<typeof itemSchema>;

const planSchema = z.strictObject({
  items: z.array(itemSchema).max(15),
  withdrawn: z.array(z.strictObject({ item_id: idSchema, reason: z.string().min(1) })),
  /** Tactics that were considered and not proposed. An item that code turned down twice is added here. */
  left_out: z.array(leftOutTacticSchema).max(100),
  /** What a Researcher should find out, where the knowledge was too thin. */
  research_needed: z.array(z.string()),
});

interface Known {
  readonly venues: ReadonlyMap<string, Row>;
  readonly audiences: ReadonlySet<string>;
  readonly retired: ReadonlySet<string>;
  readonly vetoed: ReadonlySet<string>;
  readonly disputed: { readonly id: string; readonly row: Row | null } | null;
}

const words = (text: string | null) => (text ?? '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Where one route on one surface serves two kinds of text, the item says which: nothing else tells them apart. */
const saysWhich: Readonly<Record<string, readonly string[]>> = {
  communities: ['post_api', 'reply_api'],
  stores: ['listing_change', 'review_reply'],
};

/** Rows that need the person's own time, rather than running alone or under a standing approval (08 §2 step 6). */
const isPersonEffort = (item: Item): boolean =>
  item.route === 'by_hand' ||
  item.text_tier === 'brief_only' ||
  item.text_tier === 'assisted_draft' ||
  (item.route !== 'pull_request' && item.standing_kind === null && item.effort_minutes > 0);

const defaultWeeklyMinutes = 40;

/** The rules of the rulebook and of the plan that need no judgement. */
function problemsOf(item: Item, byHand: ReadonlySet<string>, known: Known): string[] {
  const problems: string[] = [];
  const venue = item.venue_id === null ? null : known.venues.get(item.venue_id);
  if (venue === undefined) problems.push('it names a place that is not in the rulebook');
  if (item.audience_id !== null && !known.audiences.has(item.audience_id))
    problems.push('it names an audience that the product does not have');
  if (venue != null) {
    const tier = textOf(venue, 'text_tier');
    if (tier !== null && item.text_tier !== tier) problems.push(`the text tier of ${venue.name} is ${tier}`);
    // The switch "Let the platform post here as me" turns a by-hand place into a browser route (D60).
    const routes = [
      textOf(venue, 'post_route'),
      textOf(venue, 'reply_route'),
      venue.posts_as_you === true ? 'browser' : null,
    ].filter((route) => route !== null);
    // Whatever the platform may do in a place, a person may do too.
    if (item.route !== 'by_hand' && routes.length > 0 && !routes.includes(item.route ?? '')) {
      problems.push(`the route of ${venue.name} is ${[...new Set(routes)].join(' or ')}`);
    }
  }
  if (item.route === 'by_hand' && !item.is_optional)
    problems.push('work by hand is optional, and it is not marked so');
  const kinds = item.route === 'api' ? saysWhich[item.surface] : undefined;
  if (kinds !== undefined && !kinds.includes(item.standing_kind ?? ''))
    problems.push(`its standing_kind is ${kinds.join(' or ')}`);
  const waits = item.after.filter((title) => byHand.has(words(title)));
  if (waits.length > 0) problems.push(`it waits for work by hand: ${waits.join(', ')}`);
  const retired = item.knowledge_item_ids.filter((id) => known.retired.has(id));
  if (retired.length > 0) problems.push(`it rests on retired knowledge: ${retired.join(', ')}`);
  const vetoed = item.knowledge_item_ids.filter((id) => known.vetoed.has(id));
  if (vetoed.length > 0) problems.push(`it rests on vetoed knowledge: ${vetoed.join(', ')}`);
  if (item.knowledge_item_ids.length + item.lesson_ids.length === 0 && item.confidence !== 'low') {
    problems.push('it rests on no item of knowledge, so its confidence is low');
  }
  if (known.disputed !== null) {
    const { id, row } = known.disputed;
    const isSame =
      words(item.title) === words(textOf(row, 'title')) &&
      words(item.detail) === words(textOf(row, 'detail'));
    if (item.item_id === id && isSame) problems.push('the person disputed it, and nothing changed');
  }
  return problems;
}

const venueFields = [
  'id',
  'name',
  'text_tier',
  'post_route',
  'reply_route',
  'posts_as_you',
  'pacing',
  'account_gates',
  'self_promotion',
  'rules',
];

const phaseOrder: Readonly<Record<string, number>> = { before_launch: 0, launch: 1, weekly: 2 };

const stringsOf = (row: Row | null | undefined, name: string): string[] => {
  const value = row?.[name];
  return Array.isArray(value)
    ? value.filter((one): one is string => typeof one === 'string' && one !== '')
    : [];
};

const hasVeto = (row: Row): boolean => rowsOf(row, 'say').some(({ kind }) => kind === 'veto');

/** Traits come from the confirmed profile (08 §1), falling back to `product.traits` only when no profile was read. */
function traitsOfProduct(product: Row | null, profile: Row | null): ReadonlySet<string> | null {
  const profileRow = rowOf(profile, 'profile');
  if (profileRow !== null) {
    return profileRow.state === 'confirmed' ? new Set(stringsOf(profileRow, 'traits')) : new Set();
  }
  return Array.isArray(product?.traits) ? new Set(stringsOf(product, 'traits')) : null;
}

/** Whether a live tactic applies to this product by live playbook catalog, product types, `also_for`, and `needs`. */
function tacticApplies(
  item: Row,
  listedFits: unknown,
  type: string | null,
  traits: ReadonlySet<string> | null,
): boolean {
  const playbook = rowOf(item, 'playbook');
  const productTypes = stringsOf(item, 'product_types');
  const alsoFor = stringsOf(playbook, 'also_for');
  const needs = stringsOf(playbook, 'needs');
  const heldBy = rowsOf(playbook, 'held_by');
  if (type === null) return productTypes.length === 0 && needs.length === 0;
  if (traits === null && listedFits === true) return true;
  const inCatalog = heldBy.some((entry) => textOf(entry, 'product_type') === type);
  const byType = productTypes.length === 0 || productTypes.includes(type) || inCatalog;
  const byAlsoFor = traits !== null && alsoFor.some((trait) => traits.has(trait));
  const needsMet = traits === null ? needs.length === 0 : needs.every((trait) => traits.has(trait));
  return (byType || byAlsoFor) && needsMet;
}

/** Formats one applicable live tactic with the playbook fields the Planner needs (08 §2 step 1). */
function formatTactic(item: Row): string {
  const playbook = rowOf(item, 'playbook');
  const key = textOf(playbook, 'key');
  const phase = textOf(playbook, 'phase');
  const needs = stringsOf(playbook, 'needs');
  const gates = stringsOf(item, 'gates');
  const leadTime = numberOf(item, 'lead_time_days');
  const route = textOf(playbook, 'route');
  const textTier = textOf(playbook, 'text_tier');
  const effort = numberOf(item, 'effort_minutes');
  const mechanism = textOf(item, 'mechanism');
  const mechanismCheck = textOf(item, 'mechanism_check');
  const statement = textOf(item, 'statement') ?? textOf(item, 'summary');
  const worksWhen = textOf(item, 'works_when');
  const failsWhen = textOf(item, 'fails_when');
  const confidence = textOf(item, 'confidence');
  return [
    `## ${textOf(item, 'title') ?? ''}`,
    `Id: ${textOf(item, 'id') ?? ''}`,
    `Key: ${key ?? 'none'}`,
    `Version: ${numberOf(item, 'version') ?? 1}`,
    `Phase: ${phase ?? 'none'}`,
    `Needs: ${needs.length === 0 ? 'none' : needs.join(', ')}`,
    `Gates: ${gates.length === 0 ? 'none' : gates.join('; ')}`,
    `Lead time: ${leadTime === null ? 'none' : `${leadTime} days`}`,
    `Route: ${route ?? 'none'}. Text tier: ${textTier ?? 'none'}`,
    `Effort: ${effort === null ? 'none' : `${effort} minutes`}`,
    ...(mechanism === null ? [] : [`Mechanism: ${mechanism}`]),
    ...(mechanismCheck === null ? [] : [`Mechanism check: ${mechanismCheck}`]),
    ...(statement === null ? [] : [statement]),
    ...(worksWhen === null ? [] : [`Works when: ${worksWhen}`]),
    ...(failsWhen === null ? [] : [`Fails when: ${failsWhen}`]),
    ...(confidence === null ? [] : [`Confidence: ${confidence}`]),
    ...(item.stale === true ? ['Not verified lately: say so where you rest on it.'] : []),
  ].join('\n');
}

export default defineAgentType({
  key: 'planner',
  base: {
    items: [
      'Propose 5 to 15 items for a first plan. For a disputed item or a revision propose only what changes.',
      'Each item says what to do, for which audience, where, by which route and text tier, why, on which knowledge, what you turned down, how long it takes, what it costs, and how we will know that it worked.',
      'Take the route and the text tier from the rulebook. Never plan prose for a place that is brief_only.',
      'For work in communities by the API say in standing_kind whether it is a post (post_api) or a reply (reply_api), and for work in stores by the API whether it is a change of the listing (listing_change) or an answer to a review (review_reply). Otherwise leave it null.',
      'Every gate counts: a list that asks for 30 days of age is no work for a project of 10 days. Give the date it opens and the lead time before it.',
      'Choose what fits the type of the product. A tactic for stores is nothing for a project without a listing.',
      'Work by hand is optional. Mark it so, and let no other item wait for it. The plan has to stand when none of it is done.',
      "Fit work that needs the person (by-hand work, briefs, assisted rewrites) inside the product's weekly_minutes (40 by default). Unattended work (pull requests and work a standing approval covers or could cover) fits the budget and pacing rather than the person's minutes. Put overflow person-effort items in left_out with the reason.",
      'Each reason rests on a knowledge item that says what the reason says. With too little knowledge propose fewer items with low confidence, and say in research_needed what to find out.',
      'Change or withdraw a disputed item. Never repeat it.',
      'Never propose bought links, incentives for reviews, the same post in several places, a retired tactic or one the organization turned down.',
      'Say where an item rests on a question that the person has not answered.',
    ],
    summary:
      'Proposes plan items that fit the product type, the rulebook, the gates and the budget, each with its reasoning and evidence.',
  },
  brief: z.strictObject({
    /** What the audits and the research found, without a word quoted from outside. */
    findings: z
      .array(z.strictObject({ what: z.string(), source: z.string(), weight: z.string() }))
      .default([]),
    /** An item that a person disputed. */
    disputed: z.strictObject({ item_id: idSchema, reason: z.string() }).optional(),
    /** A revision that a person accepted and that changes the plan. */
    revision: z.string().optional(),
  }),
  job: ({ disputed, revision }) => {
    if (disputed !== undefined) {
      return `The person disputed the plan item ${disputed.item_id}: "${disputed.reason}". Change it or withdraw it.`;
    }
    if (revision !== undefined) return `Change the plan as this accepted revision asks: ${revision}`;
    return "Propose the product's plan.";
  },
  async gather({ findings, disputed }, { productId }, kit) {
    const of = { product_id: productId };
    const product = await read(kit, 'product.get', of);
    const profile = await read(kit, 'product.profile_get', of);
    const audiences = await readWhole(kit, 'audience.list', of);
    const listed = await readAll(kit, 'venue.list', of);
    const accounts = await readWhole(kit, 'account.list', of);
    const plan = await read(kit, 'plan.get', of);
    const campaigns = await readWhole(kit, 'campaign.list', of);
    const lessons = await readWhole(kit, 'lesson.list', { ...of, state: 'applied' });
    const changes = await read(kit, 'knowledge.search', {
      ...of,
      query: 'Dated changes ahead',
      kind: 'dated_change',
    });
    // `knowledge.search` never returns retired or vetoed items, so read both from `knowledge.list`.
    const retired = await readAll(kit, 'knowledge.list', { ...of, states: ['retired'] });
    const mine = await readAll(kit, 'knowledge.list', { ...of, mine: true });
    const liveTactics = await readAll(kit, 'knowledge.list', {
      ...of,
      kind: 'tactic',
      states: ['live', 'due'],
    });
    const known: Known = {
      venues: new Map(listed.map((row) => [String(row.id), row])),
      audiences: new Set(audiences.data.items.map(({ id }) => String(id))),
      retired: new Set(retired.map(({ id }) => String(id))),
      vetoed: new Set(mine.filter(hasVeto).map(({ id }) => String(id))),
      disputed:
        disputed === undefined
          ? null
          : {
              id: disputed.item_id,
              row: rowsOf(plan?.data).find(({ id }) => id === disputed.item_id) ?? null,
            },
    };
    const type = textOf(product?.data, 'type');
    const weeklyMinutes = numberOf(product?.data, 'weekly_minutes') ?? defaultWeeklyMinutes;
    const traits = traitsOfProduct(product?.data ?? null, profile?.data ?? null);
    // Select every live applicable tactic by code with no nearness limit; fetch full playbook fields from `knowledge.get`.
    const tactics: Row[] = [];
    for (const row of liveTactics) {
      const id = textOf(row, 'id');
      if (
        id === null ||
        row.state === 'retired' ||
        known.retired.has(id) ||
        known.vetoed.has(id) ||
        hasVeto(row) ||
        row.fits_your_products === false
      ) {
        continue;
      }
      const detail = await read(kit, 'knowledge.get', { knowledge_item_id: id });
      if (detail === null || detail.data.state === 'retired' || hasVeto(detail.data)) continue;
      if (!tacticApplies(detail.data, row.fits_your_products, type, traits)) continue;
      tactics.push(detail.data);
    }
    tactics.sort((a, b) => {
      const orderOf = (row: Row) => phaseOrder[textOf(rowOf(row, 'playbook'), 'phase') ?? ''] ?? 3;
      const byPhase = orderOf(a) - orderOf(b);
      if (byPhase !== 0) return byPhase;
      const label = (row: Row) =>
        textOf(rowOf(row, 'playbook'), 'key') ?? textOf(row, 'title') ?? textOf(row, 'id') ?? '';
      return label(a).localeCompare(label(b)) || (textOf(a, 'id') ?? '').localeCompare(textOf(b, 'id') ?? '');
    });
    return {
      reference: [
        ...referenceOf('The product', product),
        {
          title: 'Weekly person-effort limit',
          text: `The person has ${weeklyMinutes} minutes a week for items that need them (by-hand work, briefs, assisted rewrites). Unattended work does not count against this limit.`,
        },
        ...referenceOf('The profile', profile),
        ...referenceOf('The audiences', audiences),
        ...(findings.length === 0
          ? []
          : [
              {
                title: 'What the audits and the research found',
                text: findings
                  .map(({ what, source, weight }) => `- (${weight}) ${what} [${source}]`)
                  .join('\n'),
              },
            ]),
        {
          title: 'The rulebook',
          text: JSON.stringify(
            listed.map((row) => Object.fromEntries(venueFields.map((name) => [name, row[name]]))),
          ),
        },
        ...referenceOf('The accounts and their standing', accounts),
        ...referenceOf('The plan as it stands', plan),
        ...referenceOf('The campaigns', campaigns),
        ...referenceOf("The organization's lessons", lessons),
        ...referenceOf('Dated changes', changes),
        ...(tactics.length === 0
          ? []
          : [
              {
                title: 'Live tactics that apply to this product',
                text: tactics.map(formatTactic).join('\n\n'),
                isKnowledge: true,
              },
            ]),
        ...(await knowledgeFor(kit, {
          ...of,
          query: `What works for ${type ?? 'this product'} and when`,
          limit: 30,
        })),
      ],
      check(_name, value) {
        const planned = planSchema.parse(value);
        const byHand = new Set(
          planned.items.filter(({ route }) => route === 'by_hand').map(({ title }) => words(title)),
        );
        const judged = planned.items.map((item) => ({ item, problems: problemsOf(item, byHand, known) }));
        const valid = judged.filter(({ problems }) => problems.length === 0).map(({ item }) => item);
        const wrong = judged.filter(({ problems }) => problems.length > 0);
        const kept: Item[] = [];
        const overflow: { item: Item; reason: string }[] = [];
        let usedMinutes = 0;
        for (const item of valid) {
          if (!isPersonEffort(item)) {
            kept.push(item);
            continue;
          }
          if (usedMinutes + item.effort_minutes <= weeklyMinutes) {
            usedMinutes += item.effort_minutes;
            kept.push(item);
            continue;
          }
          overflow.push({
            item,
            reason: `it exceeds the weekly person-effort budget of ${weeklyMinutes} minutes (${usedMinutes} already used; this takes ${item.effort_minutes})`,
          });
        }
        return {
          problems: [
            ...wrong.map(({ item, problems }) => `"${item.title}": ${problems.join('; ')}.`),
            ...overflow.map(({ item, reason }) => `"${item.title}": ${reason}.`),
          ],
          value: {
            ...planned,
            items: kept,
            left_out: [
              ...planned.left_out,
              ...wrong.map(({ item, problems }) => ({
                what: item.title.slice(0, 300),
                why: `It did not pass the checks: ${problems.join('; ')}.`.slice(0, 1000),
              })),
              ...overflow.map(({ item, reason }) => ({
                what: item.title.slice(0, 300),
                why: `Left out of the week: ${reason}.`.slice(0, 1000),
              })),
            ].slice(0, 100),
          },
        };
      },
    };
  },
  phases: () => [{ task: 'planner.plan', result: 'plan' }],
  results: {
    plan: resultOf({
      schema: planSchema,
      // 15 items, each with its whole decision record.
      tokens: 16_000,
      async record({ items, withdrawn, left_out }, { productId, runId }, kit) {
        for (const [index, one] of items.entries()) {
          const { item_id, after, is_optional, open_question, standing_kind, ...item } = one;
          const given = {
            ...item,
            run_id: runId,
            facts_needed: open_question === null ? [] : [{ question: open_question }],
            runs_how: is_optional ? 'by_hand' : null,
            after,
            // Left out it is read from the route, the surface and the place.
            ...(standing_kind === null ? {} : { standing_kind }),
            // The list of the version, so it is said once.
            ...(index === 0 ? { left_out } : {}),
          };
          if (item_id === null) await kit.call('plan.item_propose', { product_id: productId, ...given });
          else await kit.call('plan.item_revise', { item_id, ...given });
        }
        for (const { item_id, reason } of withdrawn)
          await kit.call('plan.item_withdraw', { item_id, reason });
      },
    }),
  },
});

/** What a Planner is told of finished audits and research: findings in the agents' words, never a quote. */
export function findingsOf(results: readonly unknown[]): { what: string; source: string; weight: string }[] {
  return results.filter(isRow).flatMap((result) => [
    ...rowsOf(result, 'findings').flatMap((row) => {
      const what = textOf(row, 'what') ?? textOf(row, 'finding');
      // A rule that holds leaves nothing to plan.
      if (what === null || row.result === 'pass' || row.result === 'not_applicable') return [];
      const source =
        textOf(rowOf(row, 'evidence'), 'address') ?? textOf(rowsOf(row, 'sources')[0], 'url') ?? 'no address';
      return [{ what, source, weight: textOf(row, 'severity') ?? textOf(row, 'evidence') ?? 'note' }];
    }),
    ...rowsOf(result, 'not_found').map((row) => ({
      what: `Not found: ${textOf(row, 'question') ?? ''}`,
      source: 'research',
      weight: 'note',
    })),
  ]);
}
