/**
 * Condition 1 of the release step: whether an item is inside the scope of a standing approval, field by
 * field, and what is never inside one. Chapter 28 sections 2.2 and 2.3. No model decides any of it.
 */
import { emailPacing } from '@superseo/api-contract/manifest/guardrails';
import { standingKind } from '@superseo/api-contract/manifest/standing-kinds';
import { canBeReleased, isMainOperation, mainOperation } from '@superseo/api-contract/registry';
import type { Trx } from '@superseo/db';
import type { AboutItem, ItemFacts, Person } from './facts.ts';
import { timesOf } from './payload.ts';
import { postsAs, tierOn } from './place.ts';
import { type KindAndScope, readScope, type StandingScope, sameWords } from './scope.ts';

const day = 86_400_000;

export interface StandingScopeRow {
  readonly product_id: string | null;
  readonly kind: string;
  readonly venue_id: string | null;
  readonly account_id: string | null;
  readonly mailbox_id: string | null;
  readonly route: string;
  readonly scope: unknown;
  readonly starts_at: Date | null;
  readonly ends_at: Date;
}

/** The five `person` lines that can answer `released`. Every other one waits, whatever its item says it is. */
export const mayBeReleased = (operation: string): boolean =>
  isMainOperation(operation) && canBeReleased(mainOperation(operation));

/** What always needs a yes for the item, whatever standing approval exists. Null: a scope may cover it. */
export function neverInside(item: AboutItem, facts: ItemFacts): string | null {
  if (item.standing_kind === null) return 'It is of a kind that always needs a yes for the item';
  if (facts.review?.hostile === true) return 'It answers a hostile review';
  if (facts.reply?.complaint === true) return 'It answers a complaint';
  if (facts.reply?.hostile === true) return 'It answers a hostile message';
  if (facts.conversation === 'hostile') return 'It answers a hostile message';
  if (facts.conversation === 'moderator_note') return "It answers a moderator's note";
  if (facts.account?.never_used === true) return 'It is the first use of this account';
  return null;
}

const sameText = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

function matches(person: Person, scope: StandingScope<'email_first'>, now: Date): boolean {
  const { audience_id, roles } = scope.audience_rule;
  const quietUntil =
    (person.last_written_at?.getTime() ?? Number.NEGATIVE_INFINITY) +
    emailPacing.days_before_writing_again * day;
  return (
    !person.removed &&
    person.email !== null &&
    person.email_check === 'ok' &&
    person.lead_kind === scope.lead_kind &&
    person.audience_id === audience_id &&
    person.campaign_id === scope.campaign &&
    // A lead that was only found was not held against the rule yet.
    (person.stage === 'qualified' || person.stage === 'in_sequence') &&
    (roles.length === 0 || roles.some((role) => person.role !== null && sameText(role, person.role))) &&
    quietUntil <= now.getTime()
  );
}

/** The audience still says what the person read when they gave the standing approval. */
async function ruleStands(
  trx: Trx,
  orgId: string,
  rule: StandingScope<'email_first'>['audience_rule'],
): Promise<boolean> {
  const audience = await trx
    .selectFrom('audiences')
    .select(['traits', 'roles', 'disqualifiers'])
    .where('org_id', '=', orgId)
    .where('id', '=', rule.audience_id)
    .executeTakeFirst();
  if (audience === undefined) return false;
  return (
    sameWords(audience.traits, rule.traits) &&
    sameWords(audience.roles, rule.roles) &&
    sameWords(audience.disqualifiers, rule.disqualifiers)
  );
}

async function inAnotherSequence(
  trx: Trx,
  orgId: string,
  people: readonly Person[],
  sequenceId: string | null,
): Promise<boolean> {
  const personIds = people.map((person) => person.id);
  const emails = [
    ...new Set(
      people.flatMap((person) => (person.email === null ? [] : [person.email.trim().toLowerCase()])),
    ),
  ];
  const other = await trx
    .selectFrom('sequence_enrollments as enrolled')
    .innerJoin('sequences as sequence', (join) =>
      join.onRef('sequence.id', '=', 'enrolled.sequence_id').onRef('sequence.org_id', '=', 'enrolled.org_id'),
    )
    .leftJoin('lead_people as lp', (join) =>
      join.onRef('lp.id', '=', 'enrolled.lead_person_id').onRef('lp.org_id', '=', 'enrolled.org_id'),
    )
    .select('enrolled.id')
    .where('enrolled.org_id', '=', orgId)
    .where((eb) =>
      eb.or([
        eb('enrolled.lead_person_id', 'in', personIds),
        ...(emails.length === 0 ? [] : [eb(eb.fn('lower', [eb.fn('btrim', ['lp.email'])]), 'in', emails)]),
      ]),
    )
    .where('enrolled.state', 'in', ['scheduled', 'waiting', 'held'])
    .where('sequence.state', 'in', ['waiting_for_approval', 'running', 'paused_itself', 'paused'])
    .$if(sequenceId !== null, (query) => query.where('enrolled.sequence_id', '!=', sequenceId))
    .executeTakeFirst();
  return other !== undefined;
}

async function firstEmailInside(
  trx: Trx,
  orgId: string,
  row: StandingScopeRow,
  scope: StandingScope<'email_first'>,
  item: AboutItem,
  facts: ItemFacts,
  now: Date,
): Promise<boolean> {
  const { people, sequence } = facts;
  if (people.length === 0 || people.length > emailPacing.sequence_people_most) return false;
  if (item.campaign_id !== scope.campaign) return false;
  if (sequence !== null) {
    if (sequence.lead_kind !== scope.lead_kind || sequence.campaign_id !== scope.campaign) return false;
    if (sequence.steps > emailPacing.sequence_steps_most) return false;
    const last = timesOf(item.payload).ends_at ?? sequence.not_after;
    if (last === null || last > row.ends_at) return false;
  }
  const perLead = new Map<string, number>();
  for (const person of people) {
    const count = (perLead.get(person.lead_id) ?? 0) + 1;
    if (count > emailPacing.people_per_lead_most || !matches(person, scope, now)) return false;
    perLead.set(person.lead_id, count);
  }
  return (
    (await ruleStands(trx, orgId, scope.audience_rule)) &&
    !(await inAnotherSequence(trx, orgId, people, sequence?.id ?? null))
  );
}

/** The listing text is the one that a person approved, as an item of its own. */
async function approvedAsItem(trx: Trx, orgId: string, versionId: string): Promise<boolean> {
  const row = await trx
    .selectFrom('approvals')
    .select('id')
    .where('org_id', '=', orgId)
    .where('draft_version_id', '=', versionId)
    .where('kind', 'in', ['item', 'breakpoint'])
    .where('decided_by', 'is not', null)
    .where('state', 'in', ['approved', 'used'])
    .executeTakeFirst();
  return row !== undefined;
}

type ListingScope = StandingScope<'listing_change'>['listing'];
const sameListing = (scope: ListingScope, held: ListingScope): boolean =>
  scope.store === held.store && scope.product_source_id === held.product_source_id;

async function textInside(
  trx: Trx,
  orgId: string,
  row: StandingScopeRow,
  read: KindAndScope,
  item: AboutItem,
  facts: ItemFacts,
  now: Date,
): Promise<boolean> {
  switch (read.kind) {
    case 'post_api':
    case 'reply_api':
    case 'browser_post':
      return (
        item.text_kind !== null &&
        read.scope.text_kinds.includes(item.text_kind) &&
        item.campaign_id === read.scope.campaign &&
        (read.kind !== 'browser_post' ||
          postsAs(facts.place, item.account_id, facts.version?.answers_url == null ? 'post' : 'reply'))
      );
    case 'review_reply': {
      const { review } = facts;
      const kinds: readonly string[] = read.scope.review_kinds;
      return (
        review !== null &&
        review.hostile === false &&
        review.kind !== null &&
        kinds.includes(review.kind) &&
        review.stars >= read.scope.star_range.from &&
        review.stars <= read.scope.star_range.to &&
        sameListing(read.scope.listing, review)
      );
    }
    case 'email_first':
      return firstEmailInside(trx, orgId, row, read.scope, item, facts, now);
    case 'email_answer': {
      const { reply } = facts;
      const details: readonly string[] = read.scope.reply_details;
      const kind = reply?.detail === 'asks_question' ? 'interested' : 'not_now';
      return (
        reply?.sure === true &&
        reply.detail !== null &&
        details.includes(reply.detail) &&
        reply.kind === kind &&
        item.campaign_id === read.scope.campaign
      );
    }
    case 'listing_change':
      return (
        facts.listing !== null &&
        sameListing(read.scope.listing, facts.listing) &&
        facts.listing.locale === read.scope.locale &&
        facts.fields.length > 0 &&
        facts.fields.every((field) => read.scope.fields.includes(field))
      );
    case 'directory_form':
      return (
        facts.place?.directory_kind === read.scope.directory_kind &&
        item.draft_version_id === read.scope.listing_text &&
        (await approvedAsItem(trx, orgId, read.scope.listing_text))
      );
  }
}

/** Whether the item is inside the scope today. `now` is held against the dates. */
export async function isInside(
  trx: Trx,
  orgId: string,
  row: StandingScopeRow,
  item: AboutItem,
  facts: ItemFacts,
  now: Date,
): Promise<boolean> {
  if (item.standing_kind === null || item.standing_kind !== row.kind) return false;
  const entry = standingKind(item.standing_kind);
  if (
    item.product_id === null ||
    row.product_id !== item.product_id ||
    (entry.names_venue && row.venue_id !== item.venue_id) ||
    row.account_id !== item.account_id ||
    row.mailbox_id !== item.mailbox_id ||
    row.route !== item.route ||
    row.starts_at === null ||
    row.starts_at > now ||
    row.ends_at <= now
  ) {
    return false;
  }
  // Nothing leaves under a standing approval of any kind while its rulebook entry is unverified (16 §12).
  if (facts.place?.verify_state === 'unverified') return false;
  // As with a mail and a review: a reply that nobody sorted may be a hostile one.
  if (facts.conversation === 'unsorted') return false;
  if (facts.task_kind !== null && !entry.task_kinds.includes(facts.task_kind)) return false;
  if (entry.place_tier !== null) {
    const { place } = facts;
    if (place === null) return false;
    const where = facts.in_own_channel ? 'own_channel' : 'elsewhere';
    if (tierOn(place, item.account_id, where) !== entry.place_tier) return false;
  }
  return textInside(trx, orgId, row, readScope(row.kind, row.scope), item, facts, now);
}
