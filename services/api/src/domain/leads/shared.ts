/** What reading and changing a lead, its people and its threads have in common. Chapter 14 sections 3 and 5. */
import { type Actor, refuse } from '@superseo/api-contract/ops';
import type { LeadSource } from '@superseo/api-contract/ops/main/lead';
import type { LeadEvents, LeadPeople, Leads } from '@superseo/db';
import { type Insertable, type RawBuilder, type Selectable, sql } from 'kysely';
import type { ActorRef } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { type Act, byWhom } from '../release/desk.ts';

export type LeadRow = Selectable<Leads>;
export type PersonRow = Selectable<LeadPeople>;
export type Named = (ref: ActorRef) => Actor | null;

/** The words of the operations and those of `leads.source`. */
const storedSource: Readonly<Record<LeadSource, string>> = {
  found: 'run',
  person: 'person',
  import: 'import',
  conversation: 'conversation',
  referred: 'referral',
};
export const toStoredSource = (source: LeadSource): string => storedSource[source];
export function fromStoredSource(stored: string): LeadSource {
  const found = Object.entries(storedSource).find(([, word]) => word === stored);
  if (found === undefined) throw new Error(`leads.source has the unknown word ${stored}`);
  return found[0] as LeadSource;
}

/** The lead, for a caller who may see its product. A change locks it. */
export async function findLead(ctx: ReadContext, id: string, lock = false): Promise<LeadRow> {
  let query = ctx.trx.selectFrom('leads').selectAll().where('org_id', '=', ctx.orgId).where('id', '=', id);
  if (lock) query = query.forUpdate();
  const row = await query.executeTakeFirst();
  if (row === undefined) throw refuse.notFound('lead');
  ctx.inScope(row.product_id);
  return row;
}

/** What the audit log calls a change of a lead: never a person, whose names stay behind the wall of their table. */
export const aboutLead = (lead: Pick<LeadRow, 'id' | 'name' | 'product_id'>) => ({
  kind: 'lead',
  id: lead.id,
  name: lead.name,
  product_id: lead.product_id,
});

/** One person with their lead, both locked for a change. Somebody who was taken out is not found. */
export async function findPerson(
  ctx: ReadContext,
  id: string,
): Promise<{ readonly person: PersonRow; readonly lead: LeadRow }> {
  const named = await ctx.trx
    .selectFrom('lead_people')
    .select('lead_id')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .where('removed_at', 'is', null)
    .executeTakeFirst();
  if (named === undefined) throw refuse.notFound('person');
  // The lead goes first, so that two changes of its people wait for each other.
  const lead = await findLead(ctx, named.lead_id, true);
  const person = await ctx.trx
    .selectFrom('lead_people')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .where('removed_at', 'is', null)
    .forUpdate()
    .executeTakeFirst();
  if (person === undefined) throw refuse.notFound('person');
  return { person, lead };
}

/** Whether an entry of the do-not-contact list holds for an address: its own, or one of its domain. */
export const isAddressListed = (email: RawBuilder<unknown>, orgId: string) => sql<boolean>`exists (
  select from suppression x where x.org_id = ${orgId} and x.lifted_at is null and (
    (x.kind = 'address' and x.value = ${email}) or (x.kind = 'domain'
      and right('.' || lower(split_part(${email}::text, '@', 2)), length(x.value::text) + 1)
        = '.' || lower(x.value::text))))`;
/** The same for a domain alone. */
export const isDomainListed = (domain: RawBuilder<unknown>, orgId: string) => sql<boolean>`exists (
  select from suppression x where x.org_id = ${orgId} and x.lifted_at is null and x.kind = 'domain'
    and right('.' || lower(${domain}::text), length(x.value::text) + 1) = '.' || lower(x.value::text))`;

type Line = Omit<Insertable<LeadEvents>, 'org_id' | 'lead_id' | 'actor_kind' | 'details'> & {
  readonly details?: Readonly<Record<string, unknown>>;
};

/** One line on the timeline of a lead, by its id. It holds ids, dates and counts, and never a text of a mail. */
export async function writeLine(
  desk: Act,
  leadId: string,
  { details, ...line }: Line,
  recipient = false,
): Promise<string> {
  const { by, via, run } = byWhom(desk);
  const { id } = await desk.trx
    .insertInto('lead_events')
    .values({
      happened_at: desk.now,
      ...(recipient ? {} : { done_by: by, done_via_login_id: via }),
      run_id: run,
      ...line,
      org_id: desk.orgId,
      lead_id: leadId,
      actor_kind: recipient ? 'recipient' : by !== null ? 'person' : run !== null ? 'agent' : 'job',
      details: JSON.stringify(details ?? {}),
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return id;
}
