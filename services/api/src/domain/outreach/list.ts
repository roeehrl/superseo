/** The do-not-contact list: chapter 14 section 7. One list for every product, campaign and mailbox. */
import { refuse, type Wire } from '@superseo/api-contract/ops';
import type {
  suppressionEntrySchema,
  suppressionKindSchema,
  suppressionSourceSchema,
} from '@superseo/api-contract/ops/main/suppression';
import type { LeadEvents, Suppression, Trx } from '@superseo/db';
import { type Insertable, type Selectable, sql } from 'kysely';
import type { z } from 'zod';
import type { ActorRef, actorsOf } from '../../actors.ts';
import { isAutomatic } from '../leads/headers.ts';
import { type Act, byWhom } from '../release/desk.ts';
import { cancelAbout } from '../release/requests.ts';
import { openStates, type Stopped, type StoppedReason, stopPeople } from './people.ts';

export type EntryKind = z.infer<typeof suppressionKindSchema>;
export type EntrySource = z.infer<typeof suppressionSourceSchema>;
export type EntryRow = Selectable<Suppression>;
type Named = Awaited<ReturnType<typeof actorsOf>>;

const addressShape = /^[^\s@<>"',;:]+@[^\s@<>"',;:]+$/;
const domainShape =
  /^(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?\.)+[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])$/u;

/** "Ann <Ann@Studio.example>" is `ann@studio.example`, and "https://www.studio.example/" is `studio.example`. */
export function plainValue(kind: EntryKind, value: string, field = 'value'): string {
  const inside = /<([^<>]*)>\s*$/.exec(value)?.[1] ?? value;
  const text = inside.trim().toLowerCase();
  if (kind === 'address') {
    const address = text.replace(/^mailto:/, '');
    if (addressShape.test(address) && domainShape.test(address.slice(address.indexOf('@') + 1)))
      return address;
    throw refuse.invalid(field, 'Give one email address, such as ann@studio.example.');
  }
  const domain = text
    .replace(/^https?:\/\//, '')
    .replace(/^@/, '')
    .replace(/[/?#].*$/, '')
    .replace(/^www\./, '')
    .replace(/\.$/, '');
  if (domainShape.test(domain)) return domain;
  throw refuse.invalid(field, 'Give one domain, such as studio.example.');
}

/** Whether a text is an address or a domain alone, in its plain form. */
export function readTarget(text: string, field: string): { kind: EntryKind; value: string } {
  const kind = /[^@\s]@/.test(text) ? 'address' : 'domain';
  return { kind, value: plainValue(kind, text, field) };
}

/** `mail.studio.example` is held by an entry of itself, of `studio.example`, and of `example`. */
const domainsOver = (domain: string): string[] =>
  domain.split('.').map((_, index, parts) => parts.slice(index).join('.'));

/** The entries that hold for an address or for a domain alone: its own, and those of its domain. */
export async function entriesFor(
  trx: Trx,
  orgId: string,
  target: { readonly kind: EntryKind; readonly value: string },
): Promise<EntryRow[]> {
  const domain = target.value.slice(target.value.indexOf('@') + 1);
  return trx
    .selectFrom('suppression')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('lifted_at', 'is', null)
    .where((eb) =>
      eb.or([
        eb.and([eb('kind', '=', 'domain'), eb('value', 'in', domainsOver(domain))]),
        ...(target.kind === 'address'
          ? [eb.and([eb('kind', '=', 'address'), eb('value', '=', target.value)])]
          : []),
      ]),
    )
    .orderBy('kind')
    .orderBy('value')
    .execute();
}

export const entryRefs = (row: EntryRow): ActorRef => ({ by: row.added_by, via: row.added_via_login_id });

export const showEntry = (row: EntryRow, named: Named): Wire<z.output<typeof suppressionEntrySchema>> => ({
  id: row.id,
  kind: row.kind as EntryKind,
  value: row.value,
  reason: row.reason,
  source: row.source as EntrySource,
  maybe_automatic: row.maybe_automatic,
  added: { by: named(entryRefs(row)), at: row.added_at },
});

/** What the audit log calls an entry. An address stays behind the wall of `lead_people`, so only its domain. */
export const entryName = ({ kind, value }: { kind: string; value: string }): string =>
  kind === 'domain' ? value : `An address at ${value.slice(value.indexOf('@') + 1)}`;

/** How a person who is in a sequence is said to have been stopped, by what put them on the list. */
const stoppedBy: Readonly<Record<EntrySource, StoppedReason>> = {
  opt_out_link: 'unsubscribe',
  reply: 'unsubscribe',
  hard_bounce: 'bounce',
  complaint: 'suppressed',
  address_changed: 'suppressed',
  person: 'suppressed',
};
/** Who made the entry, on the timeline of a lead: the recipient's own act, or a rule that read their mail. */
export const byRecipient: ReadonlySet<EntrySource> = new Set(['opt_out_link', 'reply', 'complaint']);

export interface NewEntry {
  readonly kind: EntryKind;
  /** As `plainValue` gives it. */
  readonly value: string;
  readonly reason: string;
  readonly source: EntrySource;
  readonly maybe_automatic?: boolean;
  readonly opt_out_token_id?: string | null;
}

export interface Listed {
  readonly entry: EntryRow;
  readonly was_there: boolean;
  /** It is new, or it was there and the recipient's own act stands behind it from now on. */
  readonly changed: boolean;
  readonly stopped: Stopped;
  readonly leads: readonly { readonly id: string; readonly name: string; readonly product_id: string }[];
}

/** Whether a domain, or the domain of an address, is `value` or lies under it. */
const atDomain = (column: string, value: string) =>
  sql<boolean>`right('.' || ${sql.ref(column)}::text, ${value.length + 1}) = ${`.${value}`}`;
const domainOfEmail = (column: string) => sql`lower(split_part(${sql.ref(column)}::text, '@', 2))`;

/** The people whom an entry holds for, removed ones as well: they may still be in a sequence. */
const peopleUnder = (trx: Trx, orgId: string, { kind, value }: Pick<NewEntry, 'kind' | 'value'>) =>
  trx
    .selectFrom('lead_people as p')
    .where('p.org_id', '=', orgId)
    .where(
      kind === 'address'
        ? sql<boolean>`p.email = ${value}::citext`
        : sql<boolean>`right('.' || ${domainOfEmail('p.email')}, ${value.length + 1}) = ${`.${value}`}`,
    );

/** The leads whom an entry holds for: by one of their people, or by their own domain. */
export const leadsUnder = (trx: Trx, orgId: string, given: Pick<NewEntry, 'kind' | 'value'>) =>
  trx
    .selectFrom('leads as l')
    .select(['l.id', 'l.name', 'l.product_id'])
    .where('l.org_id', '=', orgId)
    .where((eb) =>
      eb.or([
        eb('l.id', 'in', peopleUnder(trx, orgId, given).select('p.lead_id')),
        ...(given.kind === 'domain'
          ? [eb.and([eb('l.domain', 'is not', null), atDomain('l.domain', given.value)])]
          : []),
      ]),
    )
    .orderBy('l.name')
    .orderBy('l.id')
    .execute();

/** Whether a genuine human reply at the entry arrived after it was made: auto-replies, bounces, and unsorted mail do not count. */
export async function wroteSince(trx: Trx, orgId: string, entry: EntryRow): Promise<boolean> {
  const rows = await trx
    .selectFrom('mail_messages')
    .select(['id', 'headers', 'from_address'])
    .where('org_id', '=', orgId)
    .where('direction', '=', 'inbound')
    .where('happened_at', '>', entry.added_at)
    .where((eb) =>
      eb.or([eb('reply_kind', 'is', null), eb('reply_kind', 'not in', ['out_of_office', 'bounce'])]),
    )
    .where(
      entry.kind === 'address'
        ? sql<boolean>`lower(from_address::text) = lower(${entry.value}::text)`
        : sql<boolean>`right('.' || lower(split_part(from_address::text, '@', 2)), ${entry.value.length + 1})
            = ${`.${entry.value.toLowerCase()}`}`,
    )
    .execute();
  return rows.some((row) => !isAutomatic(row));
}

/**
 * The recipient's own word is stronger than an entry that somebody else made before, and than their own older one
 * after which they wrote again: only what they did last says whether an admin may lift it (chapter 14 section 7).
 */
async function strengthen(desk: Act, held: EntryRow, given: NewEntry): Promise<EntryRow | null> {
  const { trx, orgId, now } = desk;
  if (!byRecipient.has(given.source)) return null;
  if (byRecipient.has(held.source as EntrySource) && !(await wroteSince(trx, orgId, held))) return null;
  const { by, via } = byWhom(desk);
  return trx
    .updateTable('suppression')
    .set({
      source: given.source,
      reason: given.reason,
      maybe_automatic: given.maybe_automatic ?? false,
      opt_out_token_id: given.opt_out_token_id ?? null,
      added_at: now,
      added_by: by,
      added_via_login_id: via,
    })
    .where('org_id', '=', orgId)
    .where('id', '=', held.id)
    .returningAll()
    .executeTakeFirstOrThrow();
}

/** A note to one of them that waits for its yes, or was approved and has not left, has no recipient any more. */
async function withdrawNotes(desk: Act, given: Pick<NewEntry, 'kind' | 'value'>): Promise<void> {
  const notes = await peopleUnder(desk.trx, desk.orgId, given)
    .innerJoin('approvals as a', (join) =>
      join.onRef('a.org_id', '=', 'p.org_id').onRef('a.record_id', '=', 'p.id'),
    )
    .select('p.id')
    .distinct()
    .where('a.record_kind', '=', 'lead_person')
    .where('a.operation', '=', 'outreach.note_send')
    .where('a.state', 'in', ['pending', 'approved'])
    .execute();
  for (const { id } of notes) {
    await cancelAbout(desk, { record: { kind: 'lead_person', id } }, { reason: lastOneOut });
  }
}

const lastOneOut = 'Its only recipient is on the do-not-contact list';

/** The request for a sequence with nobody left in it is withdrawn. Chapter 21 section 8. */
export async function withdrawEmpty(
  desk: Act,
  sequenceIds: readonly string[],
  reason: string,
): Promise<void> {
  if (sequenceIds.length === 0) return;
  const empty = await desk.trx
    .selectFrom('sequences as s')
    .select('s.id')
    .where('s.org_id', '=', desk.orgId)
    .where('s.id', 'in', [...sequenceIds])
    .where('s.state', 'in', ['draft', 'waiting_for_approval'])
    .where((eb) =>
      eb.not(
        eb.exists(
          eb
            .selectFrom('sequence_enrollments as e')
            .select('e.id')
            .whereRef('e.org_id', '=', 's.org_id')
            .whereRef('e.sequence_id', '=', 's.id')
            .where('e.state', 'in', openStates),
        ),
      ),
    )
    .execute();
  for (const { id } of empty) await cancelAbout(desk, { record: { kind: 'sequence', id } }, { reason });
}

/**
 * Puts an address or a domain on the list, and applies it at once: everybody whom it holds for is stopped in
 * every sequence of the organization, and what had not left is cancelled. It is all one transaction, and it may
 * run twice. A handler, the page behind the opt-out link and the job that reads the mail all call it.
 */
export async function putOnList(desk: Act, given: NewEntry): Promise<Listed> {
  const { trx, orgId, now } = desk;
  const { by, via, run } = byWhom(desk);
  const made = await trx
    .insertInto('suppression')
    .values({
      id: desk.call.ids.next(),
      org_id: orgId,
      kind: given.kind,
      value: given.value,
      reason: given.reason,
      source: given.source,
      maybe_automatic: given.maybe_automatic ?? false,
      opt_out_token_id: given.opt_out_token_id ?? null,
      added_at: now,
      added_by: by,
      added_via_login_id: via,
    })
    .onConflict((conflict) =>
      conflict.columns(['org_id', 'kind', 'value']).where('lifted_at', 'is', null).doNothing(),
    )
    .returningAll()
    .executeTakeFirst();
  const held =
    made ??
    (await trx
      .selectFrom('suppression')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('kind', '=', given.kind)
      .where('value', '=', given.value)
      .where('lifted_at', 'is', null)
      .forUpdate()
      .executeTakeFirstOrThrow());
  const stronger = made === undefined ? await strengthen(desk, held, given) : null;
  const entry = stronger ?? held;
  const changed = made !== undefined || stronger !== null;

  const inSequences = await peopleUnder(trx, orgId, given)
    .innerJoin('sequence_enrollments as e', (join) =>
      join.onRef('e.org_id', '=', 'p.org_id').onRef('e.lead_person_id', '=', 'p.id'),
    )
    .select('e.id')
    .where('e.state', 'in', openStates)
    .orderBy('e.id')
    .execute();
  const stopped = await stopPeople(
    desk,
    inSequences.map(({ id }) => id),
    stoppedBy[given.source],
    'On the do-not-contact list',
  );
  await withdrawNotes(desk, given);
  await withdrawEmpty(desk, stopped.sequence_ids, lastOneOut);

  const leads = await leadsUnder(trx, orgId, given);
  if (changed) {
    for (const lead of leads) {
      const line: Insertable<LeadEvents> = {
        org_id: orgId,
        lead_id: lead.id,
        kind: 'suppressed',
        happened_at: now,
        actor_kind: byRecipient.has(given.source)
          ? 'recipient'
          : by !== null
            ? 'person'
            : run !== null
              ? 'agent'
              : 'job',
        done_by: by,
        done_via_login_id: via,
        run_id: run,
        details: JSON.stringify({ suppression_id: entry.id, kind: given.kind, source: given.source }),
      };
      await trx.insertInto('lead_events').values(line).execute();
      await desk.call.emit({
        name: 'lead.suppressed',
        record: { kind: 'lead', id: lead.id },
        product_id: lead.product_id,
        params: { suppression_id: entry.id, source: given.source },
      });
    }
  }
  return { entry, was_there: made === undefined, changed, stopped, leads };
}
