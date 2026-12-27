/** Two records of one lead become one, and both histories stay. Chapter 14 section 14, chapter 20 `lead.merge`. */
import type { LeadPeople, Leads } from '@superseo/db';
import { sql, type Updateable } from 'kysely';
import type { WriteContext } from '../../context.ts';
import { keepTextsOfFewer, openStates, withdrawEmpty } from '../outreach/index.ts';
import { deskOf, follow } from '../release/desk.ts';
import { cancelAbout } from '../release/requests.ts';
import { type LeadRow, type PersonRow, writeLine } from './shared.ts';
import { showLead } from './show.ts';
import { stageOfBoth } from './stage.ts';
import { closeThreads, type StoppedLead, stopLead } from './stop.ts';

const plain = (text: string | null): string => text?.trim().toLowerCase() ?? '';

/** One person in both records: the same address, or the same name where one of the two has no address. */
function isOnePerson(one: PersonRow, other: PersonRow): boolean {
  if (one.email !== null && other.email !== null) return plain(one.email) === plain(other.email);
  return plain(one.name) !== '' && plain(one.name) === plain(other.name);
}

const presentPeople = (ctx: WriteContext, leadId: string) =>
  ctx.trx
    .selectFrom('lead_people')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('lead_id', '=', leadId)
    .where('removed_at', 'is', null)
    .orderBy('is_primary', 'desc')
    .orderBy('created_at')
    .orderBy('id')
    .forUpdate()
    .execute();

/** Those among them who are in a sequence: their address is what a person said yes to. */
async function inSequence(ctx: WriteContext, ids: readonly string[]): Promise<ReadonlySet<string>> {
  if (ids.length === 0) return new Set();
  const rows = await ctx.trx
    .selectFrom('sequence_enrollments')
    .select('lead_person_id')
    .where('org_id', '=', ctx.orgId)
    .where('lead_person_id', 'in', [...ids])
    .where('state', 'in', openStates)
    .execute();
  return new Set(rows.map(({ lead_person_id }) => lead_person_id));
}

const later = (one: Date | null, other: Date | null): Date | null =>
  one === null || (other !== null && other > one) ? other : one;

/** What the one who stays takes from the other: only what nobody had said of them yet. */
function filledFrom(stays: PersonRow, goes: PersonRow): Updateable<LeadPeople> {
  return {
    name: stays.name === '' ? goes.name : stays.name,
    role: stays.role ?? goes.role,
    timezone: stays.timezone ?? goes.timezone,
    language: stays.language ?? goes.language,
    known_contact_at: stays.known_contact_at ?? goes.known_contact_at,
    known_contact_by: stays.known_contact_at === null ? goes.known_contact_by : stays.known_contact_by,
    // Nobody is written to within 90 days of the last mail, whichever record it was sent from.
    last_written_at: later(stays.last_written_at, goes.last_written_at),
    ...(stays.email_source_url === null && plain(stays.email) === plain(goes.email)
      ? { email_source_url: goes.email_source_url, email_read_at: goes.email_read_at }
      : {}),
  };
}

const update = (ctx: WriteContext, id: string, set: Updateable<LeadPeople>) =>
  ctx.trx.updateTable('lead_people').set(set).where('org_id', '=', ctx.orgId).where('id', '=', id).execute();

/**
 * The people of both. One who stood in both is one person, and keeps the row that is in a sequence, or else the one
 * with an address. The other row stays as a person who was taken out, with what was sent to it.
 */
async function joinPeople(ctx: WriteContext, kept: LeadRow, other: LeadRow) {
  const own = await presentPeople(ctx, kept.id);
  const theirs = await presentPeople(ctx, other.id);
  const busy = await inSequence(
    ctx,
    [...own, ...theirs].map(({ id }) => id),
  );
  const weight = (one: PersonRow) => (busy.has(one.id) ? 2 : 0) + (one.email === null ? 0 : 1);
  const free = new Set(own.map(({ id }) => id));
  const first = own.find(({ is_primary }) => is_primary) ?? theirs.find(({ is_primary }) => is_primary);
  let firstId = first?.id ?? null;
  let joined = 0;
  // The rows move with nobody first, so that no moment has two.
  await ctx.trx
    .updateTable('lead_people')
    .set({ is_primary: false })
    .where('org_id', '=', ctx.orgId)
    .where('lead_id', 'in', [kept.id, other.id])
    .where('is_primary', '=', true)
    .execute();
  for (const one of theirs) {
    const same = own.find((held) => free.has(held.id) && isOnePerson(held, one));
    if (same === undefined) continue;
    free.delete(same.id);
    const [stays, goes] = weight(one) > weight(same) ? [one, same] : [same, one];
    await update(ctx, goes.id, { removed_at: ctx.now, removed_by: ctx.who.membership_id });
    await update(ctx, stays.id, filledFrom(stays, goes));
    // An answer goes to somebody who is there.
    await ctx.trx
      .updateTable('mail_threads')
      .set({ lead_person_id: stays.id })
      .where('org_id', '=', ctx.orgId)
      .where('lead_person_id', '=', goes.id)
      .execute();
    if (goes.id === firstId) firstId = stays.id;
    joined += 1;
  }
  return { theirs: theirs.length, joined, firstId };
}

const tables = ['lead_people', 'lead_facts', 'lead_events', 'mail_threads', 'sequence_enrollments'] as const;

/** Every row of the other record goes over as it is. Answers how many of each. */
async function moveRows(ctx: WriteContext, keptId: string, otherId: string) {
  const moved = new Map<string, number>();
  for (const table of tables) {
    const { numAffectedRows } = await sql`
      update ${sql.table(table)} set lead_id = ${keptId}
      where org_id = ${ctx.orgId} and lead_id = ${otherId}`.execute(ctx.trx);
    moved.set(table, Number(numAffectedRows ?? 0n));
  }
  await ctx.trx
    .updateTable('leads')
    .set({ referred_from_lead_id: keptId })
    .where('org_id', '=', ctx.orgId)
    .where('referred_from_lead_id', '=', otherId)
    .where('id', '<>', keptId)
    .execute();
  await ctx.trx
    .updateTable('tasks')
    .set({ record_id: keptId })
    .where('org_id', '=', ctx.orgId)
    .where('record_kind', '=', 'lead')
    .where('record_id', '=', otherId)
    .execute();
  return moved;
}

/** The sequences whose request names the other record. What a person would say yes to is written anew. */
async function askedWith(ctx: WriteContext, leadId: string): Promise<string[]> {
  const rows = await ctx.trx
    .selectFrom('sequence_enrollments as e')
    .innerJoin('sequences as s', (join) =>
      join.onRef('s.org_id', '=', 'e.org_id').onRef('s.id', '=', 'e.sequence_id'),
    )
    .select('s.id')
    .distinct()
    .where('e.org_id', '=', ctx.orgId)
    .where('e.lead_id', '=', leadId)
    .where('e.state', 'in', openStates)
    .where('s.state', '=', 'waiting_for_approval')
    .execute();
  return rows.map(({ id }) => id);
}

export interface Merged {
  readonly moved: {
    readonly people: number;
    readonly facts: number;
    readonly threads: number;
    readonly events: number;
  };
  readonly people_joined: number;
  readonly stopped: StoppedLead;
}

/** Past these nobody at the lead gets the next step of a sequence. */
const pastSequences: ReadonlySet<string> = new Set(['replied', 'in_conversation', 'won', 'closed']);

/** What `kept` does not say is taken from `other`, and it stands where the further one of the two stood. */
export async function mergeLeads(ctx: WriteContext, kept: LeadRow, other: LeadRow): Promise<Merged> {
  const desk = deskOf(ctx);
  const why = 'Two records of one lead were joined';
  for (const id of await askedWith(ctx, other.id)) {
    await cancelAbout(desk, { record: { kind: 'sequence', id } }, { reason: why });
  }
  const isListed = async (id: string) => (await showLead(ctx, id)).do_not_contact;
  const wasListed = (await isListed(kept.id)) || (await isListed(other.id));
  const people = await joinPeople(ctx, kept, other);
  // A note that waits for its yes names the record that goes.
  const { rows: notes } = await sql<{ id: string }>`
    select id from lead_people where org_id = ${ctx.orgId} and lead_id = ${other.id}`.execute(ctx.trx);
  for (const { id } of notes)
    await cancelAbout(desk, { record: { kind: 'lead_person', id } }, { reason: why });
  const { rows: threads } = await sql<{ id: string }>`
    select id from mail_threads where org_id = ${ctx.orgId} and lead_id = ${other.id}
      and state = 'answer_waiting'`.execute(ctx.trx);
  for (const { id } of threads) {
    await cancelAbout(desk, { record: { kind: 'mail_thread', id } }, { reason: why });
    await follow(desk, 'mail_threads', id, { from: ['answer_waiting'], to: 'needs_answer' });
  }

  const moved = await moveRows(ctx, kept.id, other.id);
  if (people.firstId !== null) await update(ctx, people.firstId, { is_primary: true });

  const { stage, closedBy } = stageOfBoth(kept, other);
  const takes = <Key extends keyof LeadRow>(key: Key) => kept[key] ?? other[key];
  const sameKind = kept.kind === other.kind;
  const set: Updateable<Leads> = {
    domain: takes('domain'),
    country: takes('country'),
    ...(kept.city === null ? { city: other.city, city_source_url: other.city_source_url } : {}),
    ...(kept.people_count === null
      ? { people_count: other.people_count, people_count_source_url: other.people_count_source_url }
      : {}),
    campaign_id: takes('campaign_id'),
    audience_id: takes('audience_id'),
    source_url: takes('source_url'),
    owner_member_id: takes('owner_member_id'),
    fit_summary: takes('fit_summary'),
    fit_score: takes('fit_score'),
    snoozed_until: stage === 'closed' ? null : later(kept.snoozed_until, other.snoozed_until),
    referred_from_lead_id:
      kept.referred_from_lead_id === other.id
        ? null
        : (kept.referred_from_lead_id ??
          (other.referred_from_lead_id === kept.id ? null : other.referred_from_lead_id)),
    ...(kept.next_step === null ? { next_step: other.next_step, next_step_due: other.next_step_due } : {}),
    ...(sameKind ? { editor_type: takes('editor_type') } : {}),
    ...(sameKind && kept.conversation_step === null && stage === 'in_conversation'
      ? { conversation_step: other.conversation_step }
      : {}),
    ...(kept.reference_permission === 'none'
      ? {
          reference_permission: other.reference_permission,
          reference_permission_at: other.reference_permission_at,
        }
      : {}),
  };
  await ctx.trx.deleteFrom('leads').where('org_id', '=', ctx.orgId).where('id', '=', other.id).execute();
  await ctx.trx
    .updateTable('leads')
    .set(set)
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', kept.id)
    .execute();
  const why_closed =
    closedBy === null
      ? null
      : { closed_reason: closedBy.closed_reason, closed_note: closedBy.closed_note, conversation_step: null };
  if (stage !== kept.stage) {
    await follow(desk, 'leads', kept.id, {
      from: [kept.stage],
      to: stage,
      ...(why_closed === null
        ? {}
        : { set: why_closed, event: 'lead.closed', params: { reason: why_closed.closed_reason } }),
    });
  } else if (why_closed !== null && closedBy !== kept) {
    await ctx.trx
      .updateTable('leads')
      .set(why_closed)
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', kept.id)
      .execute();
  }
  // What ended for one of the two has ended for both: a reply, a no, or the do-not-contact list.
  const listed = wasListed || (await isListed(kept.id));
  const stopped =
    listed || pastSequences.has(stage)
      ? await stopLead(ctx, kept.id, { as: listed ? 'suppressed' : 'stage_set', reason: why })
      : { people_stopped: 0, messages_cancelled: 0 };
  if (stage === 'closed' && (kept.stage !== 'closed' || other.stage !== 'closed')) {
    await closeThreads(ctx, kept.id, { reason: why, leavesHandled: false });
  }
  await writeLine(desk, kept.id, {
    kind: 'merged',
    note: `Joined with the record ${other.name}`,
    ...(stage === kept.stage ? {} : { from_stage: kept.stage, to_stage: stage }),
    details: { merged_lead_id: other.id },
  });

  const { rows: drafts } = await sql<{ id: string }>`
    select distinct s.id from sequences s join sequence_enrollments e on e.org_id = s.org_id and e.sequence_id = s.id
    where s.org_id = ${ctx.orgId} and e.lead_id = ${kept.id} and s.state = 'draft' order by s.id`.execute(
    ctx.trx,
  );
  await withdrawEmpty(
    desk,
    drafts.map(({ id }) => id),
    why,
  );
  await keepTextsOfFewer(
    ctx,
    drafts.map(({ id }) => id),
  );
  return {
    moved: {
      people: people.theirs - people.joined,
      facts: moved.get('lead_facts') ?? 0,
      threads: moved.get('mail_threads') ?? 0,
      events: moved.get('lead_events') ?? 0,
    },
    people_joined: people.joined,
    stopped,
  };
}
