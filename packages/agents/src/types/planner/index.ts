/** Proposes plan items. Chapter 22 section 7. */
import { standingKindSchema } from '@superseo/api-contract/manifest/standing-kinds';
import { itemEvidenceSchema, leftOutTacticSchema } from '@superseo/api-contract/ops/main/plan';
import { idSchema } from '@superseo/api-contract/primitives';
import { z } from 'zod';
import { defineAgentType, resultOf } from '../../define.ts';
import { knowledgeFor } from '../../knowledge.ts';
import { normalizePageKey } from '../auditor/checks.ts';
import { routeGuidance } from '../route-guidance.ts';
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
  /** Page URLs or records this item changes, for 28-day spacing on one page or listing (08 §2 step 5). */
  evidence: z.array(itemEvidenceSchema).default([]),
  /** Whether the item is recurring weekly effort (set by code from the cited tactic phase). */
  is_weekly: z.boolean().optional(),
});
type Item = z.infer<typeof itemSchema>;

const activeItemsLimit = 15;

const planSchema = z.strictObject({
  /** Future-gated rows are listed alongside active rows and do not count against the 15-item active cap. */
  items: z.array(itemSchema).max(50),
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
  readonly tactics: ReadonlyMap<string, Row>;
  readonly satisfiedTactics: ReadonlySet<string>;
  readonly disputed: { readonly id: string; readonly row: Row | null } | null;
}

/** Playbook keys unambiguously satisfied when all listed Auditor checks passed. */
export const auditorChecksForPlaybook: Readonly<Record<string, readonly string[]>> = {
  'base.site': ['robots', 'sitemap', 'indexable', 'canonical', 'titles', 'server_rendered'],
  'base.crawlers': [
    'robots:googlebot',
    'robots:bingbot',
    'robots:oai-searchbot',
    'robots:perplexitybot',
    'robots:claude-searchbot',
    'robots:chatgpt-user',
  ],
  'oss.face': [
    'readme_first_screen',
    'readme_demo',
    'topics',
    'description',
    'social_preview',
    'licence',
    'community_files',
    'changelog',
  ],
  'oss.releases': ['release_cadence'],
  'oss.issues': ['first_issues'],
  'oss.packages': ['install_paths'],
  'oss.agent_ready': [
    'docs_no_script',
    'docs_markdown',
    'llms_txt',
    'readme_first_screen',
    'install_no_prompt',
    'cli_for_agents',
    'package_metadata',
    'changelog',
    'facts_in_text',
  ],
  'oss.agent_dirs': ['listed_registries', 'listed_curated'],
};

/** Whether a playbook tactic is already satisfied directly or via mapped Auditor check keys. */
export function isPlaybookSatisfied(playbookKey: string, passedChecks: ReadonlySet<string>): boolean {
  if (passedChecks.has(playbookKey)) return true;
  const required = auditorChecksForPlaybook[playbookKey];
  return required !== undefined && required.length > 0 && required.every((check) => passedChecks.has(check));
}

const words = (text: string | null) => (text ?? '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Where one route on one surface serves two kinds of text, the item says which: nothing else tells them apart. */
const saysWhich: Readonly<Record<string, readonly string[]>> = {
  communities: ['post_api', 'reply_api'],
  stores: ['listing_change', 'review_reply'],
  outreach: ['email_first', 'email_answer'],
};

/** Playbook tactics excluded from standing approval coverage even when their route is `api`. */
const noStandingTactics = new Set([
  'store.test',
  'store.pages',
  'store.nomination',
  'store.editors',
  'desk.editors',
  'oss.newsletters',
  'oss.article',
  'b2b.security_package',
]);

/** Surface priority order per product type from 08-playbooks.md (lower index = kept longer). */
const surfaceOrderByType: Readonly<Record<string, readonly string[]>> = {
  store_app: ['stores', 'communities', 'search', 'outreach', 'answers'],
  browser_extension: ['stores', 'communities', 'search', 'answers', 'outreach'],
  desktop_plugin: ['search', 'stores', 'communities', 'outreach', 'answers'],
  open_source: ['oss', 'communities', 'answers', 'search', 'outreach'],
  appliance: ['outreach', 'search', 'communities', 'answers'],
  business_platform: ['search', 'answers', 'outreach', 'communities'],
};

/** Evidence strength priority for overflow dropping (lower rank = dropped first). */
const evidenceRank: Readonly<Record<string, number>> = {
  practice: 0,
  practitioner: 0,
  vendor_published: 1,
  own_results: 2,
  measured: 3,
  documented: 4,
};

/** Rows that need the person's own time, rather than running alone or under a standing approval (08 §2 step 6). */
const isPersonEffort = (item: Item): boolean =>
  item.route !== null &&
  (item.route === 'by_hand' ||
    item.text_tier === 'brief_only' ||
    (item.text_tier === 'assisted_draft' && !(item.route === 'browser' && item.standing_kind !== null)) ||
    (item.route !== 'pull_request' && item.standing_kind === null && item.effort_minutes > 0));

const citedTacticsOf = (item: Item, known: Known): Row[] =>
  item.knowledge_item_ids.map((id) => known.tactics.get(id)).filter((row): row is Row => row !== undefined);

const isExcludedFromStanding = (item: Item, known: Known): boolean =>
  citedTacticsOf(item, known).some((row) => {
    const key = textOf(rowOf(row, 'playbook'), 'key');
    return key !== null && noStandingTactics.has(key);
  });

/**
 * Only `weekly` tactics consume `weekly_minutes`; `before_launch` and `launch` items are one-time effort.
 * Items that cite no tactic with a known phase default to weekly so uncited manual work stays budgeted.
 */
const isWeeklyItem = (item: Item, known: Known): boolean => {
  const phases = citedTacticsOf(item, known)
    .map((row) => textOf(rowOf(row, 'playbook'), 'phase'))
    .filter((phase): phase is string => phase !== null);
  return phases.length === 0 ? true : phases.includes('weekly');
};

const evidenceRankOf = (item: Item, known: Known): number => {
  const ranks = citedTacticsOf(item, known)
    .map((row) => evidenceRank[textOf(row, 'evidence_strength') ?? ''])
    .filter((rank): rank is number => rank !== undefined);
  return ranks.length === 0 ? 1 : Math.max(...ranks);
};

const surfaceRankOf = (item: Item, productType: string | null): number => {
  if (item.surface === 'measure' || item.surface === 'knowledge') return -1;
  const order = productType === null ? undefined : surfaceOrderByType[productType];
  if (order === undefined) return 0;
  const index = order.indexOf(item.surface);
  return index === -1 ? order.length : index;
};

const spacedRecordKinds = new Set(['site_page', 'store_listing', 'venue_listing']);

/** Stable subject identifiers of the page or listing an item changes, matching propose-item.ts. */
function subjectKeysOf(item: Item): Set<string> {
  const keys = new Set<string>();
  for (const entry of item.evidence ?? []) {
    if (entry.record !== null && spacedRecordKinds.has(entry.record.kind)) {
      keys.add(`${entry.record.kind}:${entry.record.id}`);
    }
    if (
      typeof entry.url === 'string' &&
      (item.surface === 'search' || item.surface === 'answers' || item.surface === 'stores')
    ) {
      keys.add(`url:${normalizePageKey(entry.url)}`);
    }
  }
  if (item.surface === 'stores' && item.standing_kind === 'listing_change' && item.venue_id !== null) {
    keys.add(`store_venue:${item.venue_id}`);
  }
  return keys;
}

/** True when a row is gated to a date strictly after `today` and should not count against the 15-item active cap. */
const isFutureGated = (item: Item, today: string | null): boolean => {
  if (today === null) return false;
  return item.gates.some(({ opens }) => {
    const match = /^(\d{4}-\d{2}-\d{2})/.exec(opens.trim());
    const gateDate = match?.[1];
    return gateDate !== undefined && z.iso.date().safeParse(gateDate).success && gateDate > today;
  });
};

const isCollectionOrTagging = (row: Row): boolean => {
  const playbook = rowOf(row, 'playbook');
  const key = textOf(playbook, 'key') ?? '';
  const surface = textOf(row, 'surface') ?? '';
  return (
    surface === 'measure' ||
    key.endsWith('.collect') ||
    key === 'base.collect' ||
    /\b(?:collect|tag|tagging|attribution|tracking)\b/i.test(textOf(row, 'title') ?? '')
  );
};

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
    const tierOk =
      tier === null ||
      item.text_tier === tier ||
      (venue.posts_as_you === true && item.text_tier === 'draft_ok');
    if (!tierOk) problems.push(`the text tier of ${venue.name} is ${tier}`);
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
  const requiresStandingKind =
    item.route === 'api' && item.text_tier === 'draft_ok' && !isExcludedFromStanding(item, known);
  const kinds = requiresStandingKind ? saysWhich[item.surface] : undefined;
  if (kinds !== undefined && !kinds.includes(item.standing_kind ?? ''))
    problems.push(`its standing_kind is ${kinds.join(' or ')}`);
  const waits = item.after.filter((title) => byHand.has(words(title)));
  if (waits.length > 0) problems.push(`it waits for work by hand: ${waits.join(', ')}`);
  const retired = item.knowledge_item_ids.filter((id) => known.retired.has(id));
  if (retired.length > 0) problems.push(`it rests on retired knowledge: ${retired.join(', ')}`);
  const vetoed = item.knowledge_item_ids.filter((id) => known.vetoed.has(id));
  if (vetoed.length > 0) problems.push(`it rests on vetoed knowledge: ${vetoed.join(', ')}`);
  if (
    item.item_id === null &&
    item.knowledge_item_ids.length > 0 &&
    item.knowledge_item_ids.every((id) => known.satisfiedTactics.has(id))
  ) {
    problems.push('it already exists (passed in audit)');
  }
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

function compactValue(value: unknown): unknown {
  if (value === null || value === undefined || value === '') return undefined;
  if (Array.isArray(value)) {
    const kept = value.map(compactValue).filter((item) => item !== undefined);
    return kept.length === 0 ? undefined : kept;
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const compacted = compactValue(v);
      if (compacted !== undefined) out[k] = compacted;
    }
    return Object.keys(out).length === 0 ? undefined : out;
  }
  return value;
}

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

/** Whether the product appears to have a site source when its profile is not yet confirmed (08 §2). */
function hasSiteSource(product: Row | null, profile: Row | null): boolean {
  const profileRow = rowOf(profile, 'profile');
  const traits = new Set([...stringsOf(product, 'traits'), ...stringsOf(profileRow, 'traits')]);
  if (traits.has('has_site')) return true;
  const surfaces = new Set([...stringsOf(product, 'surfaces'), ...stringsOf(profileRow, 'surfaces')]);
  return surfaces.has('site') || surfaces.has('search');
}

/** Whether a live tactic applies to this product by live playbook catalog, product types, `also_for`, `needs`, and `not_for`. */
function tacticApplies(
  item: Row,
  listedFits: unknown,
  type: string | null,
  traits: ReadonlySet<string> | null,
  options: { readonly profileConfirmed: boolean; readonly hasSite: boolean } = {
    profileConfirmed: true,
    hasSite: false,
  },
): boolean {
  const playbook = rowOf(item, 'playbook');
  const key = textOf(playbook, 'key') ?? '';
  const productTypes = stringsOf(item, 'product_types');
  const alsoFor = stringsOf(playbook, 'also_for');
  const needs = stringsOf(playbook, 'needs');
  const notFor = [...stringsOf(playbook, 'not_for'), ...stringsOf(item, 'not_for')];
  const heldBy = rowsOf(playbook, 'held_by');
  // Unconfirmed profiles select only base.* rows (when the product has a site), never type-specific rows (08 §2).
  if (!options.profileConfirmed) {
    if (!key.startsWith('base.')) return false;
    if (needs.includes('has_site') && !options.hasSite) return false;
    const otherNeeds = needs.filter((trait) => trait !== 'has_site');
    return (
      otherNeeds.every((trait) => traits?.has(trait) === true) &&
      notFor.every((trait) => traits?.has(trait) !== true)
    );
  }
  const notExcluded = traits === null || notFor.every((trait) => !traits.has(trait));
  if (!notExcluded) return false;
  if (type === null) return productTypes.length === 0 && needs.length === 0;
  if (traits === null && listedFits === true) return true;
  const inCatalog = heldBy.some((entry) => textOf(entry, 'product_type') === type);
  const byType = productTypes.length === 0 || productTypes.includes(type) || inCatalog;
  const byAlsoFor = traits !== null && alsoFor.some((trait) => traits.has(trait));
  const needsMet = traits === null ? needs.length === 0 : needs.every((trait) => traits.has(trait));
  return (byType || byAlsoFor) && needsMet;
}

/** Evaluates numeric age gates, ISO date gates, and trait/audit gates from structured inputs (08 §2 steps 2-3). */
function evaluateTacticGates(
  item: Row,
  context: {
    readonly today: string | null;
    readonly productAgeDays: number | null;
    readonly passedChecks: ReadonlySet<string>;
    readonly traits: ReadonlySet<string> | null;
    readonly accountCount: number;
  },
): string[] {
  const notes: string[] = [];
  const playbook = rowOf(item, 'playbook');
  const needs = stringsOf(playbook, 'needs');
  if (needs.length > 0 && context.traits !== null) {
    const met = needs.filter((trait) => context.traits?.has(trait));
    notes.push(`traits verified: ${met.join(', ') || 'none'}`);
  }
  const key = textOf(playbook, 'key');
  if (key !== null && isPlaybookSatisfied(key, context.passedChecks)) {
    notes.push('already passed in audit');
  }
  for (const gate of stringsOf(item, 'gates')) {
    const dateMatch = /\b(\d{4}-\d{2}-\d{2})\b/.exec(gate);
    if (dateMatch?.[1] !== undefined && z.iso.date().safeParse(dateMatch[1]).success) {
      if (context.today === null) notes.push(`date gate ${dateMatch[1]} (today unknown)`);
      else if (dateMatch[1] > context.today) notes.push(`blocked until ${dateMatch[1]}`);
      else notes.push(`date gate ${dateMatch[1]} open`);
    }
    const ageMatch = /\b(\d+)\s+days?\s+(?:of\s+)?age\b/i.exec(gate);
    if (ageMatch?.[1] !== undefined && context.productAgeDays !== null) {
      const needed = Number(ageMatch[1]);
      notes.push(
        context.productAgeDays >= needed
          ? `age gate met (${context.productAgeDays} >= ${needed} days)`
          : `blocked by age (${context.productAgeDays} < ${needed} days)`,
      );
    }
    if (/\baccount\b/i.test(gate) && context.accountCount === 0) {
      notes.push('no connected account yet');
    }
  }
  return notes;
}

/** Formats one applicable live tactic with the playbook fields the Planner needs (08 §2 step 1). */
function formatTactic(item: Row, gateNotes: readonly string[] = []): string {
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
  const evidenceStrength = textOf(item, 'evidence_strength');
  const lastVerifiedAt = textOf(item, 'last_verified_at');
  const sourceDates = rowsOf(item, 'sources')
    .map((source) => textOf(source, 'source_date') ?? textOf(source, 'read_on'))
    .filter((date): date is string => date !== null);
  return [
    `## ${textOf(item, 'title') ?? ''}`,
    `Id: ${textOf(item, 'id') ?? ''}`,
    `Key: ${key ?? 'none'}`,
    `Version: ${numberOf(item, 'version') ?? 1}`,
    `Phase: ${phase ?? 'none'}`,
    `Needs: ${needs.length === 0 ? 'none' : needs.join(', ')}`,
    `Gates: ${gates.length === 0 ? 'none' : gates.join('; ')}`,
    ...(gateNotes.length === 0 ? [] : [`Gate evaluation: ${gateNotes.join('; ')}`]),
    `Lead time: ${leadTime === null ? 'none' : `${leadTime} days`}`,
    `Route: ${route ?? 'none'}. Text tier: ${textTier ?? 'none'}`,
    `Effort: ${effort === null ? 'none' : `${effort} minutes`}`,
    ...(mechanism === null ? [] : [`Mechanism: ${mechanism}`]),
    ...(mechanismCheck === null ? [] : [`Mechanism check: ${mechanismCheck}`]),
    ...(statement === null ? [] : [statement]),
    ...(worksWhen === null ? [] : [`Works when: ${worksWhen}`]),
    ...(failsWhen === null ? [] : [`Fails when: ${failsWhen}`]),
    ...(evidenceStrength === null ? [] : [`Evidence strength: ${evidenceStrength}`]),
    ...(lastVerifiedAt === null ? [] : [`Last verified: ${lastVerifiedAt}`]),
    ...(sourceDates.length === 0 ? [] : [`Source dates: ${sourceDates.join(', ')}`]),
    ...(confidence === null ? [] : [`Confidence: ${confidence}`]),
    ...(item.stale === true
      ? [
          `Not verified lately (last verified: ${lastVerifiedAt ?? 'unknown'}): say so with the date where you rest on it.`,
        ]
      : []),
  ].join('\n');
}

export default defineAgentType({
  key: 'planner',
  base: {
    items: [
      'Propose 5 to 15 items for a first plan. For a disputed item or a revision propose only what changes.',
      'Each item says what to do, for which audience, where, by which route and text tier, why, on which knowledge, what you turned down, how long it takes, what it costs, and how we will know that it worked.',
      'Take the route and the text tier from the rulebook. Never plan prose for a place that is brief_only.',
      'Maximize platform autonomy: whenever a place offers an automated route (api, browser, or pull_request, including route "browser" when posts_as_you is true), choose that automated route with is_optional: false instead of by_hand. Reserve by_hand strictly for places whose only available route is by_hand (such as venues that forbid automated submissions or require a human-written Show HN post).',
      'Check Connected integrations and permissions before proposing setup work or setting needs_new_connection: never propose connecting a provider that is already healthy, and set needs_new_connection: true only when a required provider is not yet connected.',
      'Write every gate, opens, and left_out field in clear, everyday English (for example "Approve the drafted AI test questions" or "Merge the pull request on GitHub"), never internal jargon such as "releases the prompts and confirms the budget", raw playbook keys (like oss.show_hn or base.collect), question UUIDs, claim numbers, or raw status tokens (like held_by or too_young).',
      'For work in communities by the API with text_tier draft_ok say in standing_kind whether it is a post (post_api) or a reply (reply_api), for work in stores by the API whether it is a change of the listing (listing_change) or an answer to a review (review_reply), and for outreach by the API with text_tier draft_ok whether it is a first email (email_first) or an answer (email_answer). Leave standing_kind null for assisted_draft, brief_only, or tactics excluded from standing approvals (such as store.test, store.pages, store.nomination, editor or newsletter outreach, and oss.article).',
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
    /** Audit check keys that already passed so existing work is marked done in code (08 §2 step 2). */
    passed_checks: z.array(z.string()).default([]),
    /** Organization today (YYYY-MM-DD) for deterministic date-gate checks (08 §2 step 3). */
    today: z.iso.date().optional(),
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
  async gather({ findings, passed_checks, today, disputed }, { productId }, kit) {
    const of = { product_id: productId };
    const product = await read(kit, 'product.get', of);
    const profile = await read(kit, 'product.profile_get', of);
    const sources = await readAll(kit, 'source.list', of);
    const connections = await readAll(kit, 'connection.list', {});
    const budget = await read(kit, 'budget.get', {});
    const audiences = await readWhole(kit, 'audience.list', of);
    const listed = await readAll(kit, 'venue.list', of);
    const accounts = await readWhole(kit, 'account.list', of);
    const plan = await read(kit, 'plan.get', of);
    const campaigns = await readWhole(kit, 'campaign.list', of);
    const lessons = await readWhole(kit, 'lesson.list', { ...of, state: 'applied' });
    const healthyConnections = connections.filter((row) => row.state === 'healthy');
    const healthyProviders = new Set(healthyConnections.map((row) => String(row.provider)));
    const answerEnginesReady = ['chatgpt', 'claude', 'gemini'].filter((key) => healthyProviders.has(key));
    const collectRequired = ['google_search_console', 'google_analytics', 'bing_webmaster'] as const;
    const collectConnected = collectRequired.filter((key) => healthyProviders.has(key));
    const collectMissing = collectRequired.filter((key) => !healthyProviders.has(key));
    const hasRepositorySource = sources.some((row) => row.kind === 'repository');
    const changes = await read(kit, 'knowledge.search', {
      ...of,
      kind: 'dated_change',
      effective_within_days: 30,
      limit: 50,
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
      tactics: new Map(),
      satisfiedTactics: new Set(),
      disputed:
        disputed === undefined
          ? null
          : {
              id: disputed.item_id,
              row: rowsOf(plan?.data).find(({ id }) => id === disputed.item_id) ?? null,
            },
    };
    const tacticMap = new Map<string, Row>();
    const type = textOf(product?.data, 'type');
    const weeklyMinutes = numberOf(product?.data, 'weekly_minutes') ?? defaultWeeklyMinutes;
    const todayDate = today ?? null;
    const createdAt = textOf(product?.data, 'created_at');
    const productAgeDays =
      todayDate !== null && createdAt !== null && Number.isFinite(Date.parse(createdAt))
        ? Math.max(
            0,
            Math.floor((Date.parse(`${todayDate}T00:00:00.000Z`) - Date.parse(createdAt)) / 86_400_000),
          )
        : null;
    const passedChecks = new Set(passed_checks);
    const profileRow = rowOf(profile?.data, 'profile');
    const profileConfirmed = type !== null && (profileRow === null || profileRow.state === 'confirmed');
    const hasSite = hasSiteSource(product?.data ?? null, profile?.data ?? null);
    const traits = traitsOfProduct(product?.data ?? null, profile?.data ?? null);
    // Select every live applicable tactic by code with no nearness limit; fetch full playbook fields from `knowledge.get`.
    const tactics: Row[] = [];
    const satisfiedTactics = new Set<string>();
    const alreadyDone: { readonly key: string; readonly title: string }[] = [];
    for (const row of liveTactics) {
      const id = textOf(row, 'id');
      if (
        id === null ||
        row.state === 'retired' ||
        known.retired.has(id) ||
        known.vetoed.has(id) ||
        hasVeto(row) ||
        (profileConfirmed && row.fits_your_products === false)
      ) {
        continue;
      }
      const detail = await read(kit, 'knowledge.get', { knowledge_item_id: id });
      if (detail === null || detail.data.state === 'retired' || hasVeto(detail.data)) continue;
      if (
        !tacticApplies(detail.data, row.fits_your_products, type, traits, {
          profileConfirmed,
          hasSite,
        })
      ) {
        continue;
      }
      tacticMap.set(id, detail.data);
      const playbookKey = textOf(rowOf(detail.data, 'playbook'), 'key');
      const alreadyConnected =
        (playbookKey === 'base.collect' && collectMissing.length === 0) ||
        (playbookKey === 'oss.collect' && healthyProviders.has('github') && hasRepositorySource);
      if (playbookKey !== null && (isPlaybookSatisfied(playbookKey, passedChecks) || alreadyConnected)) {
        satisfiedTactics.add(id);
        alreadyDone.push({ key: playbookKey, title: textOf(detail.data, 'title') ?? playbookKey });
        continue;
      }
      tactics.push(detail.data);
    }
    const extraGateNotes = (row: Row): string[] => {
      const notes = evaluateTacticGates(row, gateContext);
      const playbookKey = textOf(rowOf(row, 'playbook'), 'key');
      if (playbookKey === 'base.collect' && collectConnected.length > 0 && collectMissing.length > 0) {
        notes.push(
          `already connected: ${collectConnected.join(', ')}; still missing: ${collectMissing.join(', ')}`,
        );
      }
      if (playbookKey === 'base.panel' && answerEnginesReady.length > 0) {
        notes.push(
          `connected answer engines ready (${answerEnginesReady.join(', ')}); budget configured; set needs_new_connection=false; phrase gate in plain English: 'Approve the drafted AI test questions'`,
        );
      }
      return notes;
    };
    const knownWithTactics: Known = { ...known, tactics: tacticMap, satisfiedTactics };
    const gateContext = {
      today: todayDate,
      productAgeDays,
      passedChecks,
      traits,
      accountCount: accounts.data.items.length,
    };
    tactics.sort((a, b) => {
      // 08 §2 step 4: collection/tagging first, then longest lead_time_days descending, then weekly rows last.
      const byCollect = Number(isCollectionOrTagging(b)) - Number(isCollectionOrTagging(a));
      if (byCollect !== 0) return byCollect;
      const isWeekly = (row: Row) => (textOf(rowOf(row, 'playbook'), 'phase') === 'weekly' ? 1 : 0);
      const byWeekly = isWeekly(a) - isWeekly(b);
      if (byWeekly !== 0) return byWeekly;
      const lead = (row: Row) => numberOf(row, 'lead_time_days') ?? -1;
      const byLead = lead(b) - lead(a);
      if (byLead !== 0) return byLead;
      const orderOf = (row: Row) => phaseOrder[textOf(rowOf(row, 'playbook'), 'phase') ?? ''] ?? 3;
      const byPhase = orderOf(a) - orderOf(b);
      if (byPhase !== 0) return byPhase;
      const label = (row: Row) =>
        textOf(rowOf(row, 'playbook'), 'key') ?? textOf(row, 'title') ?? textOf(row, 'id') ?? '';
      return label(a).localeCompare(label(b)) || (textOf(a, 'id') ?? '').localeCompare(textOf(b, 'id') ?? '');
    });
    return {
      reference: [
        routeGuidance,
        ...referenceOf('The product', product),
        {
          title: 'Weekly person-effort limit',
          text: `The person has ${weeklyMinutes} minutes a week for items that need them (by-hand work, briefs, assisted rewrites). Unattended work does not count against this limit.`,
        },
        ...referenceOf('The profile', profile),
        ...(sources.length === 0
          ? []
          : [
              {
                title: 'Linked product sources',
                text: sources
                  .map((source) =>
                    [
                      `- ${textOf(source, 'kind') ?? 'source'}`,
                      textOf(source, 'url'),
                      textOf(source, 'repository'),
                    ]
                      .filter((part): part is string => part !== null && part !== '')
                      .join(' · '),
                  )
                  .join('\n'),
              },
            ]),
        ...(healthyConnections.length === 0
          ? []
          : [
              {
                title: 'Connected integrations and permissions',
                text: healthyConnections
                  .map((conn) => {
                    const label = textOf(conn, 'label');
                    const access = rowOf(conn, 'access');
                    const canWrite = access?.can_write === true;
                    const scopes = stringsOf(access, 'scopes');
                    return [
                      `- ${String(conn.provider)}`,
                      label !== null ? `(${label})` : null,
                      canWrite ? 'can_write=true' : 'can_write=false',
                      scopes.length > 0 ? `scopes: ${scopes.join(', ')}` : null,
                    ]
                      .filter((part): part is string => part !== null && part !== '')
                      .join(' · ');
                  })
                  .join('\n'),
              },
            ]),
        ...referenceOf('Configured budgets', budget),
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
            listed.map((row) =>
              compactValue(Object.fromEntries(venueFields.map((name) => [name, row[name]]))),
            ),
          ),
        },
        ...referenceOf('The accounts and their standing', accounts),
        ...referenceOf('The plan as it stands', plan),
        ...referenceOf('The campaigns', campaigns),
        ...referenceOf("The organization's lessons", lessons),
        ...referenceOf('Dated changes', changes),
        ...(passed_checks.length === 0 && alreadyDone.length === 0
          ? []
          : [
              {
                title: 'Checks already passed in audits',
                text: [
                  ...passed_checks.map((check) => `- ${check}`),
                  ...alreadyDone.map(({ key, title }) => `- Done in audit: ${key} (${title})`),
                ].join('\n'),
              },
            ]),
        ...(tactics.length === 0
          ? []
          : [
              {
                title: 'Live tactics that apply to this product',
                text: tactics.map((row) => formatTactic(row, extraGateNotes(row))).join('\n\n'),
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
        // Include both existing by_hand items from plan.get and newly proposed by_hand items (22 §7).
        const byHand = new Set([
          ...rowsOf(plan?.data)
            .filter((row) => row.route === 'by_hand' || rowOf(row, 'runs')?.how === 'by_hand')
            .map((row) => words(textOf(row, 'title'))),
          ...planned.items.filter(({ route }) => route === 'by_hand').map(({ title }) => words(title)),
        ]);
        const seenSubjects = new Map<string, string>();
        const duplicateProblems = new Map<number, string>();
        for (const [index, item] of planned.items.entries()) {
          const subjects = subjectKeysOf(item);
          const conflict = [...subjects].find((subject) => seenSubjects.has(subject));
          if (conflict !== undefined) {
            duplicateProblems.set(
              index,
              `it targets the same page or listing (${conflict}) as "${seenSubjects.get(conflict)}" in this batch`,
            );
            continue;
          }
          for (const subject of subjects) seenSubjects.set(subject, item.title);
        }
        const judged = planned.items.map((item, index) => {
          const dup = duplicateProblems.get(index);
          const problems = problemsOf(item, byHand, knownWithTactics);
          return { item, problems: dup === undefined ? problems : [...problems, dup] };
        });
        const valid = judged.filter(({ problems }) => problems.length === 0).map(({ item }) => item);
        const wrong = judged.filter(({ problems }) => problems.length > 0);
        const overflow: { item: Item; reason: string }[] = [];
        const droppedSet = new Set<number>();
        const weeklyPersonIndices: number[] = [];
        let weeklyMinutesUsed = 0;
        for (const [index, item] of valid.entries()) {
          if (isPersonEffort(item) && isWeeklyItem(item, knownWithTactics)) {
            weeklyPersonIndices.push(index);
            weeklyMinutesUsed += item.effort_minutes;
          }
        }
        // 08 §11: drop weekly person-effort items bottom-up by surface order, with practice evidence before documented.
        const dropOrder = [...weeklyPersonIndices].sort((a, b) => {
          const itemA = valid[a];
          const itemB = valid[b];
          if (itemA === undefined || itemB === undefined) return 0;
          const bySurface = surfaceRankOf(itemB, type) - surfaceRankOf(itemA, type);
          if (bySurface !== 0) return bySurface;
          const byEvidence =
            evidenceRankOf(itemA, knownWithTactics) - evidenceRankOf(itemB, knownWithTactics);
          if (byEvidence !== 0) return byEvidence;
          return b - a;
        });
        for (const index of dropOrder) {
          if (weeklyMinutesUsed <= weeklyMinutes) break;
          const item = valid[index];
          if (item === undefined) continue;
          droppedSet.add(index);
          weeklyMinutesUsed -= item.effort_minutes;
          overflow.push({
            item,
            reason: `it exceeds the weekly person-effort budget of ${weeklyMinutes} minutes (this takes ${item.effort_minutes})`,
          });
        }
        const kept: Item[] = [];
        let activeCount = 0;
        for (const [index, item] of valid.entries()) {
          if (droppedSet.has(index)) continue;
          const countsTowardActiveCap = !isFutureGated(item, todayDate) && item.route !== null;
          if (countsTowardActiveCap && activeCount >= activeItemsLimit) {
            overflow.push({
              item,
              reason: `it exceeds the ${activeItemsLimit}-item cap for active plan items`,
            });
            continue;
          }
          kept.push(item);
          if (countsTowardActiveCap) activeCount += 1;
        }
        return {
          problems: [
            ...wrong.map(({ item, problems }) => `"${item.title}": ${problems.join('; ')}.`),
            ...overflow.map(({ item, reason }) => `"${item.title}": ${reason}.`),
          ],
          value: {
            ...planned,
            items: kept.map((item) => ({
              ...item,
              is_weekly: item.is_weekly ?? isWeeklyItem(item, knownWithTactics),
            })),
            left_out: [
              ...planned.left_out,
              ...alreadyDone.map(({ key, title }) => ({
                what: title.slice(0, 300),
                why: `Already passed in audit (${key}); marked done.`.slice(0, 1000),
              })),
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
  phases: () => [{ task: 'planner.plan', tools: 'none', result: 'plan', mayShadow: true }],
  results: {
    plan: resultOf({
      schema: planSchema,
      // 15 items, each with its whole decision record.
      tokens: 16_000,
      async record({ items, withdrawn, left_out }, { productId, runId }, kit) {
        let leftOutSent = false;
        for (const [index, one] of items.entries()) {
          const { item_id, after, is_optional, open_question, standing_kind, ...item } = one;
          const includeLeftOut = !leftOutSent;
          const given = {
            ...item,
            run_id: runId,
            facts_needed: open_question === null ? [] : [{ question: open_question }],
            runs_how: is_optional
              ? 'by_hand'
              : standing_kind === null && item.route !== null && item.route !== 'pull_request'
                ? 'yes_each'
                : null,
            after,
            // Left out it is read from the route, the surface and the place.
            ...(standing_kind === null ? {} : { standing_kind }),
            // The list of the version, so it is said once.
            ...(includeLeftOut ? { left_out } : {}),
          };
          const mayRefuse = items.length > 1 && (leftOutSent || index < items.length - 1);
          const answer =
            item_id === null
              ? await kit.call('plan.item_propose', { product_id: productId, ...given }, { mayRefuse })
              : await kit.call('plan.item_revise', { item_id, ...given }, { mayRefuse });
          if (answer.status === 'ok') leftOutSent = true;
        }
        for (const { item_id, reason } of withdrawn)
          await kit.call('plan.item_withdraw', { item_id, reason });
      },
    }),
  },
});

/** Audit checks that already passed, excluding any check that also failed or warned in the same round. */
export function passedChecksOf(results: readonly unknown[]): string[] {
  const passed = new Set<string>();
  const failed = new Set<string>();
  for (const result of results.filter(isRow)) {
    for (const row of rowsOf(result, 'findings')) {
      const check = textOf(row, 'check');
      if (check === null) continue;
      const template = textOf(row, 'template');
      const keys = template?.startsWith('robots:') ? [check, template] : [check];
      if (row.result === 'pass') {
        for (const key of keys) passed.add(key);
      } else if (row.result === 'fail' || row.result === 'warn') {
        for (const key of keys) failed.add(key);
      }
    }
  }
  return [...passed].filter((check) => !failed.has(check));
}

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
