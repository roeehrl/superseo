/**
 * What a rulebook entry says, in the words of the contract. Chapter 27 section 6, chapter 13 section 3. The two
 * servers show the same entry, so both read it here.
 */
import type { TextTier } from '@superseo/api-contract/manifest/guardrails';
import type { RulebookEntryState } from '@superseo/api-contract/manifest/machines/rulebook_entry';
import { refuse } from '@superseo/api-contract/ops';
import type {
  accountGatesSchema,
  selfPromotionSchema,
  venueChangeSchema,
  venueRefSchema,
  venueRoutesSchema,
  venueRuleSchema,
  venueRulesSchema,
  verificationSchema,
} from '@superseo/api-contract/ops/main/venue';
import type { Venues, VenueVerifications } from '@superseo/db';
import {
  accountGatesShape,
  browserRuleShape,
  disclosureShape,
  type Pacing,
  pacingShape,
  venueFieldsShape,
  venueRuleShape,
} from '@superseo/guardrails/shapes';
import type { Selectable } from 'kysely';
import { z } from 'zod';
import type { ReadContext } from '../../context.ts';

export type Entry = Selectable<Venues>;
export type Verification = Selectable<VenueVerifications>;
export type Routes = z.infer<typeof venueRoutesSchema>;

export const day = 86_400_000;
/** The changes that Rulebook shows (18b section 2.7). */
export const changedWithinDays = 28;
/** An entry that stays due for so long becomes unverified (16 section 12). */
export const overdueAfterDays = 14;

export async function findEntry(ctx: ReadContext, id: string): Promise<Entry> {
  const entry = await ctx.trx.selectFrom('venues').selectAll().where('id', '=', id).executeTakeFirst();
  if (entry === undefined) throw refuse.notFound('venue');
  return entry;
}

export const refOf = ({
  id,
  name,
  network,
  community,
}: Pick<Entry, 'id' | 'name' | 'network' | 'community'>): z.infer<typeof venueRefSchema> => ({
  id,
  name,
  network,
  community,
});

export const routesOf = (entry: Pick<Entry, 'listen_route' | 'post_route' | 'reply_route'>): Routes => ({
  listen_route: entry.listen_route as Routes['listen_route'],
  post_route: entry.post_route as Routes['post_route'],
  reply_route: entry.reply_route as Routes['reply_route'],
});

export const tierOfEntry = (entry: Pick<Entry, 'text_tier'>): TextTier => entry.text_tier as TextTier;
export const selfPromotionOf = (entry: Pick<Entry, 'self_promotion'>) =>
  entry.self_promotion as z.infer<typeof selfPromotionSchema> | null;

/** The limits that the entry states. */
export const writtenPacingOf = (value: unknown): Pacing => pacingShape.parse(value ?? {});

export const gatesOf = (entry: Pick<Entry, 'account_gates'>): z.infer<typeof accountGatesSchema> =>
  accountGatesShape.parse(entry.account_gates);

export const ruleListOf = (entry: Pick<Entry, 'rules'>): z.infer<typeof venueRuleSchema>[] =>
  z
    .array(venueRuleShape)
    .parse(entry.rules)
    .map((rule) =>
      typeof rule === 'string'
        ? { text: rule, source_url: null }
        : { text: rule.text, source_url: rule.source_url ?? null },
    );

const observationsShape = z.array(z.looseObject({ kind: z.string(), on: z.string() }));

type InheritedRules = Pick<
  Entry,
  'automation_rule' | 'automation_rule_read_on' | 'account_risk' | 'disclosure_maker' | 'disclosure_ai'
>;

export function rulesOf(entry: Entry, network?: InheritedRules | null): z.infer<typeof venueRulesSchema> {
  const removals = observationsShape
    .parse(entry.observations)
    .filter(({ kind }) => kind === 'removal')
    .map(({ on }) => on.slice(0, 10))
    .sort();
  return {
    tier_reason: entry.tier_reason,
    rules_source: entry.rules_source as 'own_page' | 'third_party' | null,
    works_there: entry.works_there,
    gets_removed: entry.gets_removed,
    disclosure_maker: disclosureShape
      .nullable()
      .parse(entry.disclosure_maker ?? network?.disclosure_maker ?? null),
    disclosure_ai: disclosureShape.nullable().parse(entry.disclosure_ai ?? network?.disclosure_ai ?? null),
    fields: venueFieldsShape.parse(entry.fields),
    browser_rule: browserRuleShape.parse(entry.browser_rule),
    tags: entry.tags,
    title_form: entry.title_form,
    links_max: entry.links_max,
    language: entry.language,
    stale_after_hours: entry.stale_after_hours,
    directory_kind: entry.directory_kind,
    sign_in_required: entry.sign_in_required,
    hosts: entry.hosts,
    automation_rule: entry.automation_rule ?? network?.automation_rule ?? null,
    automation_rule_read_on: entry.automation_rule_read_on ?? network?.automation_rule_read_on ?? null,
    account_risk: entry.account_risk ?? network?.account_risk ?? null,
    unexplained_removals: { count: removals.length, last_on: removals.at(-1) ?? null },
  };
}

export function verificationOf(entry: Entry): z.infer<typeof verificationSchema> {
  const { last_verified_at: last, verify_every_days: every, verify_state: state } = entry;
  return {
    state: state as RulebookEntryState,
    last_verified_at: last?.toISOString() ?? null,
    every_days: every,
    next_at:
      state === 'verified' && last !== null ? new Date(last.getTime() + every * day).toISOString() : null,
    due_at: entry.due_at?.toISOString() ?? null,
    provisional_since: entry.provisional_since?.toISOString() ?? null,
  };
}

/**
 * `venue_verifications.diff`: the fields of the entry that change, by the names of their columns, as they were
 * and as they become. A new place has only `after`. The values before are what a rejection puts back.
 */
export const venueDiffShape = z.strictObject({
  before: z.record(z.string(), z.unknown()),
  after: z.record(z.string(), z.unknown()),
});
export type VenueDiff = z.infer<typeof venueDiffShape>;

/** Whether two values of a column say the same, whatever the order of their fields. */
export const isSame = (a: unknown, b: unknown): boolean => {
  const sorted = (value: unknown): unknown =>
    typeof value === 'object' && value !== null
      ? Object.entries(value)
          .filter(([, held]) => held !== undefined)
          .sort(([x], [y]) => x.localeCompare(y))
          .map(([key, held]) => [key, sorted(held)])
      : value;
  return JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
};

export type ChangedField = z.infer<typeof venueChangeSchema>['fields'][number];

export function changedFields(diff: unknown): ChangedField[] {
  if (diff === null || diff === undefined) return [];
  const { before, after } = venueDiffShape.parse(diff);
  return Object.keys(after)
    .filter((field) => !isSame(before[field] ?? null, after[field] ?? null))
    .map((field) => ({ field, before: before[field] ?? null, after: after[field] ?? null }));
}

export type Change = z.infer<typeof venueChangeSchema>;
const changeWords = new Set<string>(['tightened', 'loosened', 'new_entry']);

function changeOf(row: Verification): Change[] {
  if (row.applied_at === null) return [];
  return [
    {
      id: row.id,
      at: row.applied_at.toISOString(),
      what: changeWords.has(row.result) ? (row.result as Change['what']) : 'edited',
      in_review: row.applied_provisionally && row.decision === null,
      fields: changedFields(row.diff),
    },
  ];
}

/** What was applied to these entries since a moment and still stands, the newest first, by the entry. */
export async function changesSince(
  ctx: ReadContext,
  venueIds: readonly string[],
  since: Date,
): Promise<ReadonlyMap<string, Change[]>> {
  const changes = new Map<string, Change[]>();
  if (venueIds.length === 0) return changes;
  const rows = await ctx.trx
    .selectFrom('venue_verifications')
    .selectAll()
    .where('venue_id', 'in', venueIds)
    .where('applied_at', '>=', since)
    .where((eb) => eb.or([eb('decision', 'is', null), eb('decision', '=', 'approved')]))
    .orderBy('applied_at', 'desc')
    .orderBy('id')
    .execute();
  for (const row of rows) {
    const id = row.venue_id ?? '';
    changes.set(id, [...(changes.get(id) ?? []), ...changeOf(row)]);
  }
  return changes;
}

/** The moment from which `changed` counts. */
export const changedFrom = (now: Date): Date => new Date(now.getTime() - changedWithinDays * day);
