/** The autonomy table and the breakpoints of an organization. Both can only add a wait. Chapter 23 section 15. */
import type { AutonomyRowKey, BreakpointKey } from '@superseo/api-contract/manifest/guardrails';
import { autonomySettingSchema, breakpointSettingSchema } from '@superseo/api-contract/ops';
import type { ActsOn } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import type { AboutItem } from './facts.ts';

export interface Tightened {
  readonly autonomy: Readonly<Record<string, unknown>>;
  readonly breakpoints: Readonly<Record<string, unknown>>;
}

export async function readTightened(trx: Trx, orgId: string): Promise<Tightened> {
  const row = await trx
    .selectFrom('org_settings')
    .select(['autonomy', 'breakpoints'])
    .where('org_id', '=', orgId)
    .executeTakeFirstOrThrow();
  return {
    autonomy: row.autonomy as Tightened['autonomy'],
    breakpoints: row.breakpoints as Tightened['breakpoints'],
  };
}

export interface Act {
  readonly operation: string;
  readonly input: Readonly<Record<string, unknown>>;
  readonly acts_on: ActsOn;
  /** What a `person` line would release. */
  readonly item: AboutItem | null;
}

const learns = new Set(['learner', 'auditor']);

/**
 * The row of the table that a call belongs to. A release is not one of them: who may approve it is the
 * approver rule, and no value of the table releases anything.
 */
export function autonomyRowOf({ operation, input, item, acts_on }: Act): AutonomyRowKey | null {
  if (item !== null) return null;
  switch (operation) {
    case 'product.learn':
    case 'source.audit_start':
      return 'research_and_drafts';
    case 'run.start':
      return learns.has(String(input.agent_type ?? input.agent ?? '')) ? 'research_and_drafts' : null;
    case 'venue.opportunity_queue':
      return 'queue_found_conversation';
    case 'task.create':
      return input.opportunity_id == null ? null : 'queue_found_conversation';
    case 'source.pull_request_open':
      return 'own_pull_request';
    case 'browser.act':
      return 'browser_write_open';
    case 'browser.session_open':
      return (acts_on.account_id ?? null) === null ? null : 'signed_in_read';
    case 'metric.collect_paid':
    case 'sample.run':
      return 'paid_collection';
    default:
      return null;
  }
}

/** Whether a tightened row makes the call wait. A value that cannot be read waits. */
export function rowWaits(row: AutonomyRowKey, set: Tightened['autonomy'], actsOn: ActsOn): boolean {
  if (!Object.hasOwn(set, row)) return false;
  const read = autonomySettingSchema.safeParse(set[row]);
  if (!read.success) return row !== 'apply_lesson';
  const { over_micros, account_ids } = read.data;
  if (row === 'paid_collection' && over_micros !== undefined) {
    // A cost that nobody can say is not known to be under the amount.
    return actsOn.cost_micros === undefined || actsOn.cost_micros > over_micros;
  }
  if (row === 'signed_in_read' && account_ids !== undefined) {
    return actsOn.account_id == null || account_ids.includes(actsOn.account_id);
  }
  return true;
}

const contacts = new Set(['outreach.sequence_start', 'outreach.note_send']);

async function hasNewPerson(trx: Trx, orgId: string, act: Act): Promise<boolean> {
  const { item, acts_on } = act;
  const personIds = [...new Set(acts_on.person_ids ?? [])];
  // Only a release writes to anybody. A line that saves a text or a setting contacts nobody, whomever it is about.
  const contacting =
    contacts.has(act.operation) ||
    item?.standing_kind === 'email_first' ||
    (item !== null && personIds.length > 0);
  if (!contacting) return false;
  const people = trx
    .selectFrom('lead_people as person')
    .select('person.id')
    .where('person.org_id', '=', orgId)
    .where('person.removed_at', 'is', null)
    .where('person.last_written_at', 'is', null)
    .where('person.known_contact_at', 'is', null);
  if (personIds.length > 0) {
    const known = await trx
      .selectFrom('lead_people')
      .select('id')
      .where('org_id', '=', orgId)
      .where('id', 'in', personIds)
      .execute();
    if (known.length < personIds.length) return true;
    return (await people.where('person.id', 'in', personIds).executeTakeFirst()) !== undefined;
  }
  const record = item?.record ?? acts_on.record ?? null;
  if (record?.kind === 'sequence') {
    const row = await people
      .innerJoin('sequence_enrollments as enrolled', (join) =>
        join
          .onRef('enrolled.lead_person_id', '=', 'person.id')
          .onRef('enrolled.org_id', '=', 'person.org_id'),
      )
      .where('enrolled.sequence_id', '=', record.id)
      .executeTakeFirst();
    return row !== undefined;
  }
  if (item?.draft_version_id != null) {
    const row = await people
      .innerJoin('drafts as draft', (join) =>
        join.onRef('draft.lead_person_id', '=', 'person.id').onRef('draft.org_id', '=', 'person.org_id'),
      )
      .innerJoin('draft_versions as version', (join) =>
        join.onRef('version.draft_id', '=', 'draft.id').onRef('version.org_id', '=', 'draft.org_id'),
      )
      .where('version.id', '=', item.draft_version_id)
      .executeTakeFirst();
    return row !== undefined;
  }
  if (record?.kind === 'lead_person') {
    return (await people.where('person.id', '=', record.id).executeTakeFirst()) !== undefined;
  }
  // It writes to somebody, and nothing says to whom.
  return true;
}

const placeActs = new Set(['task.create', 'venue.opportunity_queue']);

async function isNewVenue(trx: Trx, orgId: string, act: Act): Promise<boolean> {
  const { item, acts_on } = act;
  if (item === null ? !placeActs.has(act.operation) : item.mailbox_id !== null) return false;
  const venueId = item?.venue_id ?? acts_on.venue_id ?? null;
  if (venueId === null) return false;
  const placed = await trx
    .selectFrom('placements')
    .select('id')
    .where('org_id', '=', orgId)
    .where('venue_id', '=', venueId)
    .executeTakeFirst();
  return placed === undefined;
}

/** Beside a release, what uses an account or plans its use. To pause it, rename it or approve its scope is neither. */
const accountActs = new Set([...placeActs, 'browser.session_open', 'browser.act']);

async function isNewAccount(trx: Trx, orgId: string, act: Act): Promise<boolean> {
  if (act.item === null && !accountActs.has(act.operation)) return false;
  const accountId = act.item?.account_id ?? act.acts_on.account_id ?? null;
  if (accountId === null) return false;
  const account = await trx
    .selectFrom('accounts')
    .select('first_used_at')
    .where('org_id', '=', orgId)
    .where('id', '=', accountId)
    .executeTakeFirst();
  return account !== undefined && account.first_used_at === null;
}

/**
 * The session was opened to carry out an item that was released, and it does that and nothing beside it: whoever
 * gave the yes, or the release step under a standing approval, has looked at these breakpoints for the item already.
 */
async function carriesOutReleased(
  trx: Trx,
  orgId: string,
  { operation, input, item }: Act,
): Promise<boolean> {
  if (operation !== 'browser.act' || item !== null || typeof input.session_id !== 'string') return false;
  const carried = await trx
    .selectFrom('browser_sessions as session')
    .innerJoin('approvals as approval', (join) =>
      join.onRef('approval.org_id', '=', 'session.org_id').onRef('approval.id', '=', 'session.approval_id'),
    )
    .select('approval.id')
    .where('session.org_id', '=', orgId)
    .where('session.id', '=', input.session_id)
    .where('approval.state', 'in', ['approved', 'used'])
    .executeTakeFirst();
  return carried !== undefined;
}

const paid = new Set(['metric.collect_paid', 'sample.run']);

/** The first breakpoint that is on and that the call matches. */
export async function breakpointFor(
  trx: Trx,
  orgId: string,
  set: Tightened['breakpoints'],
  act: Act,
): Promise<BreakpointKey | null> {
  const { operation, acts_on, item } = act;
  const matches: Readonly<Record<BreakpointKey, () => boolean | Promise<boolean>>> = {
    new_person: () => hasNewPerson(trx, orgId, act),
    new_venue: () => isNewVenue(trx, orgId, act),
    new_account: () => isNewAccount(trx, orgId, act),
    pull_request: () => operation === 'source.pull_request_open' || item?.route === 'pull_request',
    browser_write: () => operation === 'browser.act' || item?.route === 'browser',
    paid_collection: () => paid.has(operation),
    spend_over() {
      if (acts_on.cost_micros === undefined) return false;
      const read = breakpointSettingSchema.safeParse(set.spend_over);
      const over = read.success ? read.data.amount_micros : undefined;
      return over === undefined || acts_on.cost_micros > over;
    },
  };
  if (Object.keys(set).length > 0 && (await carriesOutReleased(trx, orgId, act))) return null;
  for (const [key, match] of Object.entries(matches) as [BreakpointKey, () => boolean | Promise<boolean>][]) {
    if (Object.hasOwn(set, key) && (await match())) return key;
  }
  return null;
}
