/**
 * The plan of a sequence: who gets which email on which day, what a person approves of it, and what keeps it from
 * being released. Chapter 14 sections 6.3 and 6.4, chapter 23 section 17. The preview and the start both make it
 * here, so what is previewed is what is asked for.
 */
import type { MainData, Wire } from '@superseo/api-contract/ops';
import { sendingHoursSchema, type sequencePayloadSchema } from '@superseo/api-contract/ops/main/outreach';
import { planLimit } from '@superseo/db';
import { SubjectMissing } from '@superseo/guardrails';
import { defaultHours, type PlannedSend, planSends, zoneOf } from '@superseo/guardrails/sending';
import { sql } from 'kysely';
import type { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import { sendingStates } from '../release/fit.ts';
import { payloadHash } from '../release/payload.ts';
import { openStates, unsentStates } from './people.ts';
import { contactsOf, mayWriteTo, orWhyNot } from './reach.ts';
import { qualifyingFacts, type SequenceRow } from './sequence.ts';
import { coveringNow } from './standing.ts';

const dayMs = 24 * 3_600_000;
/** A lead fact is read again when it is older. Chapter 14 section 5.2, rule 6. */
const factDaysMost = 90;
/** From the last planned email to the end of the release. Chapter 14 section 6.3. */
const daysAfterLast = 7;

export type SequencePayload = z.output<typeof sequencePayloadSchema>;
export type PayloadMessage = SequencePayload['messages'][number];

/** What stops the emails, in words: the rules of chapter 14 section 6.1, which are the same for every sequence. */
export const stopRules: readonly string[] = [
  'A reply ends it for that person. An automatic reply holds them until they are back',
  'A bounce or an unsubscribe ends it for that person, and the do-not-contact list holds for everybody',
  'A reply from a colleague ends it for everybody at the same company',
  'Three unsubscribes, one complaint or a mailbox that stops sending pause the whole sequence',
];

const readMessages = (ctx: ReadContext, sequenceId: string) =>
  ctx.trx
    .selectFrom('sequence_messages as m')
    .innerJoin('sequence_enrollments as e', (join) =>
      join.onRef('e.org_id', '=', 'm.org_id').onRef('e.id', '=', 'm.enrollment_id'),
    )
    .innerJoin('lead_people as p', (join) =>
      join.onRef('p.org_id', '=', 'e.org_id').onRef('p.id', '=', 'e.lead_person_id'),
    )
    .innerJoin('leads as l', (join) =>
      join.onRef('l.org_id', '=', 'e.org_id').onRef('l.id', '=', 'e.lead_id'),
    )
    .leftJoin('lead_facts as f', (join) =>
      join.onRef('f.org_id', '=', 'm.org_id').onRef('f.id', '=', 'm.lead_fact_id'),
    )
    .select([
      'm.id',
      'm.enrollment_id',
      'm.position',
      'm.subject',
      'm.body',
      'm.variable_line',
      'm.state',
      'm.scheduled_at',
      'm.next_try_at',
      'm.opt_out_token_id',
      'e.state as person_state',
      'p.id as person_id',
      'p.name',
      'p.email',
      'p.timezone',
      'p.known_contact_at',
      'l.id as lead_id',
      'l.name as lead_name',
      'f.id as fact_id',
      'f.claim',
      'f.source_url',
      'f.read_at',
      'f.removed_at as fact_removed_at',
      'f.changed_at as fact_changed_at',
    ])
    .where('m.org_id', '=', ctx.orgId)
    .where('m.sequence_id', '=', sequenceId)
    .where('m.state', 'in', unsentStates)
    .where('e.state', 'in', openStates)
    .orderBy('e.created_at')
    .orderBy('e.id')
    .orderBy('m.position')
    .execute();
export type PlannedMessage = Awaited<ReturnType<typeof readMessages>>[number];

/** An even spread that is the same for one sequence whenever it is planned, so that a preview can be repeated. */
function unevenFrom(id: string): () => number {
  let state = Number.parseInt(id.replaceAll('-', '').slice(0, 8), 16) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** What the other sequences of a mailbox sent and have planned, for each day of the organization. */
async function plannedByOthers(ctx: ReadContext, mailboxId: string, sequenceId: string, zone: string) {
  const { rows } = await sql<{ day: string; count: string }>`
    select to_char(coalesce(m.sent_at, m.scheduled_at) at time zone ${zone}, 'YYYY-MM-DD') as day,
      count(*) as count
    from sequence_messages m join sequences s on s.org_id = m.org_id and s.id = m.sequence_id
    where m.org_id = ${ctx.orgId} and s.mailbox_id = ${mailboxId} and s.id <> ${sequenceId}
      and (m.sent_at > ${ctx.now}::timestamptz - interval '2 days'
        or (s.state = 'running' and m.state in ('planned', 'retrying') and m.scheduled_at is not null))
    group by 1`.execute(ctx.trx);
  return new Map(rows.map(({ day, count }) => [day, Number(count)]));
}

async function sentBefore(ctx: ReadContext, sequenceId: string): Promise<PlannedSend[]> {
  const rows = await ctx.trx
    .selectFrom('sequence_messages')
    .select(['enrollment_id', 'position', 'sent_at'])
    .where('org_id', '=', ctx.orgId)
    .where('sequence_id', '=', sequenceId)
    .where('sent_at', 'is not', null)
    .execute();
  return rows.flatMap(({ enrollment_id, position, sent_at }) =>
    sent_at === null ? [] : [{ person: enrollment_id, position, at: sent_at }],
  );
}

export interface Mailbox {
  readonly id: string;
  readonly address: string;
  readonly sender_name: string;
  readonly state: string;
  readonly cap_today: number;
  readonly checked_at: Date | null;
}

export interface Placed {
  readonly sends: readonly PlannedSend[];
  /** The people for whom an email found no day. */
  readonly not_placed: number;
}

export type Loaded = Awaited<ReturnType<typeof loadPlan>>;

/** Everything that a plan is made from. */
export async function loadPlan(ctx: ReadContext, row: SequenceRow) {
  const { time_zone } = await ctx.trx
    .selectFrom('organizations')
    .select('time_zone')
    .where('id', '=', ctx.orgId)
    .executeTakeFirstOrThrow();
  const held =
    row.mailbox_id === null
      ? null
      : await ctx.trx
          .selectFrom('mailboxes')
          .select(['id', 'address', 'sender_name', 'state', 'cap_today', 'checked_at', 'sending_hours'])
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', row.mailbox_id)
          .executeTakeFirstOrThrow();
  const ofPlan = await planLimit(ctx.trx, ctx.orgId, 'emails_a_day');
  const mailbox =
    held === null ? null : { ...held, cap_today: Math.min(held.cap_today, ofPlan ?? held.cap_today) };
  const steps = await ctx.trx
    .selectFrom('sequence_steps')
    .select(['position', 'subject', 'body', 'wait_days'])
    .where('org_id', '=', ctx.orgId)
    .where('sequence_id', '=', row.id)
    .orderBy('position')
    .execute();
  const messages = await readMessages(ctx, row.id);
  return {
    row,
    zone: zoneOf(null, time_zone),
    mailbox,
    hours: sendingHoursSchema
      .catch({ ...defaultHours, days: [...defaultHours.days] })
      .parse(row.sending_hours ?? mailbox?.sending_hours),
    steps,
    messages,
    /** The facts by which the leads qualified, the first one first. */
    qualified_by: await qualifyingFacts(ctx, [...new Set(messages.map(({ lead_id }) => lead_id))]),
    sent: await sentBefore(ctx, row.id),
    others:
      mailbox === null ? new Map() : await plannedByOthers(ctx, mailbox.id, row.id, zoneOf(null, time_zone)),
  };
}

/** Lays what is left of the sequence on the days from `from` on, under the cap of the mailbox. */
export function place(loaded: Loaded, from: Date, notAfter: Date | null): Placed {
  const { row, zone, mailbox, hours, steps, messages, sent, others } = loaded;
  if (mailbox === null) return { sends: [], not_placed: 0 };
  const people = [
    ...new Map(
      messages.map(({ enrollment_id, timezone }) => [
        enrollment_id,
        { id: enrollment_id, zone: zoneOf(timezone, zone) },
      ]),
    ).values(),
  ];
  return planSends({
    now: row.not_before !== null && row.not_before > from ? row.not_before : from,
    people,
    waits: steps.map(({ wait_days }) => wait_days),
    mailbox_zone: zone,
    hours,
    cap: (day) => mailbox.cap_today - (others.get(day) ?? 0),
    new_people_per_day: row.cap_per_day,
    random: unevenFrom(row.id),
    sent,
    not_after: notAfter,
  });
}

/** The end of a sequence that names none: a week after its last email, at the end of that day. */
function endAfter(last: Date): Date {
  const end = last.getTime() + daysAfterLast * dayMs;
  return new Date(Math.ceil(end / dayMs) * dayMs);
}

export const lastOf = ({ sends }: Placed): Date | null =>
  sends.length === 0 ? null : new Date(Math.max(...sends.map(({ at }) => at.getTime())));
export const firstOf = ({ sends }: Placed): Date | null =>
  sends.length === 0 ? null : new Date(Math.min(...sends.map(({ at }) => at.getTime())));

export const messagePayload = (message: PlannedMessage): PayloadMessage => ({
  enrollment_id: message.enrollment_id,
  position: message.position,
  to: (message.email ?? '').toLowerCase(),
  subject: message.subject,
  body: message.body,
});

/** What a person approves. It names no hour of a send, because the days move with the cap and the replies. */
export function payloadOf(loaded: Loaded, notAfter: Date): SequencePayload | null {
  const { row, mailbox, hours, steps, messages, qualified_by } = loaded;
  if (mailbox === null || messages.length === 0) return null;
  const first = new Map<string, PlannedMessage>();
  for (const message of messages) {
    if (!first.has(message.enrollment_id)) first.set(message.enrollment_id, message);
  }
  // Without a sentence of their own, the public reason is the fact by which their lead qualified.
  const reasonFor = (one: PlannedMessage) => {
    if (one.fact_id !== null && one.claim !== null && one.source_url !== null) {
      return { id: one.fact_id, claim: one.claim, source_url: one.source_url };
    }
    const fact = qualified_by.find(({ lead_id }) => lead_id === one.lead_id);
    return fact === undefined ? null : { id: fact.id, claim: fact.claim, source_url: fact.source_url };
  };
  return {
    sequence_id: row.id,
    product_id: row.product_id,
    lead_kind: row.lead_kind as SequencePayload['lead_kind'],
    mailbox: { id: mailbox.id, address: mailbox.address, sender_name: mailbox.sender_name },
    steps,
    people: [...first.values()].map((one) => ({
      person_id: one.person_id,
      name: one.name,
      lead: { id: one.lead_id, name: one.lead_name },
      address: (one.email ?? '').toLowerCase(),
      personal_line: one.variable_line,
      fact: reasonFor(one),
    })),
    cap_per_day: row.cap_per_day,
    not_before: row.not_before?.toISOString() ?? null,
    not_after: notAfter.toISOString(),
    sending_hours: hours,
    stop_rules: [...stopRules],
    opt_out_line: row.opt_out_line,
    messages: messages.map(messagePayload),
  };
}

/** The request for a sequence that waits, whether a person knows of it or only the second reader does. */
export const pendingFor = (ctx: ReadContext, sequenceId: string) =>
  ctx.trx
    .selectFrom('approvals')
    .select(['id', 'payload', 'payload_hash', 'draft_version_id'])
    .where('org_id', '=', ctx.orgId)
    .where('record_kind', '=', 'sequence')
    .where('record_id', '=', sequenceId)
    .where('state', '=', 'pending')
    .orderBy('created_at', 'desc')
    .limit(1)
    .executeTakeFirst();

/** The end that a request which waits names, so that asking on another day asks for the same thing. */
async function endAsked(ctx: ReadContext, row: SequenceRow): Promise<Date | null> {
  const end = ((await pendingFor(ctx, row.id))?.payload as { not_after?: unknown } | undefined)?.not_after;
  return typeof end === 'string' && new Date(end) > ctx.now ? new Date(end) : null;
}

export interface Plan {
  readonly loaded: Loaded;
  readonly placed: Placed;
  readonly not_after: Date | null;
  readonly payload: SequencePayload | null;
  readonly hash: string | null;
  /** The end of the standing approval that could release it, where that comes before its usual end. */
  readonly standing_ends_at: Date | null;
}

export async function planOf(ctx: ReadContext, row: SequenceRow): Promise<Plan> {
  const loaded = await loadPlan(ctx, row);
  // A wave ends no later than what may release it (chapter 14 section 6.7). An end that somebody chose stands.
  const standing = row.not_after === null ? await coveringNow(ctx, row) : null;
  const waits = row.not_after === null ? await endAsked(ctx, row) : null;
  const asked = waits !== null && standing !== null && waits > standing.ends_at ? null : waits;
  let standing_ends_at: Date | null = null;
  let not_after = row.not_after ?? asked;
  let placed = place(loaded, ctx.now, not_after);
  if (not_after === null || (asked !== null && placed.not_placed > 0)) {
    placed = place(loaded, ctx.now, null);
    const last = lastOf(placed);
    not_after = last === null ? null : endAfter(last);
    if (not_after !== null && standing !== null && not_after > standing.ends_at) {
      not_after = standing_ends_at = standing.ends_at;
      placed = place(loaded, ctx.now, not_after);
    }
  }
  const payload = not_after === null ? null : payloadOf(loaded, not_after);
  return {
    loaded,
    placed,
    not_after,
    payload,
    hash: payload === null ? null : payloadHash(payload),
    standing_ends_at,
  };
}

type Preview = Wire<MainData<'outreach.sequence_preview'>>;
type Checked = Awaited<ReturnType<ReadContext['guardrails']['checkSequence']>>;

/** The checks of code on every message. Null: the rulebook has no place for mail yet, so none can run. */
export async function checksOfPlan(ctx: ReadContext, sequenceId: string): Promise<Checked | null> {
  try {
    return await ctx.guardrails.checkSequence(ctx.port, { sequence_id: sequenceId });
  } catch (error) {
    if (error instanceof SubjectMissing) return null;
    throw error;
  }
}

/** One thing that keeps a sequence from being released, with how the refusal is told. */
/** Its product is archived, or the campaign it belongs to does not run. Null: it may go out. */
export async function stoppedAbove(
  ctx: ReadContext,
  row: Pick<SequenceRow, 'product_id' | 'campaign_id'>,
): Promise<Problem | null> {
  const product = await ctx.trx
    .selectFrom('products')
    .select('state')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', row.product_id)
    .executeTakeFirst();
  if (product?.state === 'archived') return { text: 'Its product is archived.', state: 'archived' };
  if (row.campaign_id === null) return null;
  const campaign = await ctx.trx
    .selectFrom('campaigns')
    .select(['name', 'state'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', row.campaign_id)
    .executeTakeFirst();
  if (campaign === undefined || !['paused', 'finished', 'discarded'].includes(campaign.state)) return null;
  return {
    text: `Its campaign "${campaign.name}" is ${campaign.state}.`,
    state: `in a ${campaign.state} campaign`,
    ...(campaign.state === 'paused' ? { operation: 'campaign.resume' } : {}),
  };
}

export interface Problem {
  readonly text: string;
  readonly check?: string;
  readonly state?: string;
  readonly operation?: string;
}

const daysSince = (now: Date, at: Date): number => Math.floor((now.getTime() - at.getTime()) / dayMs);

/**
 * Who of its people may not be written to now, by the same rules as when they came in. Between that day and the
 * release somebody is closed, opts out or gets another email. Chapter 14 sections 5.2, 5.3 and 7.
 */
export async function peopleProblems(ctx: ReadContext, { row, messages }: Loaded): Promise<Problem[]> {
  const found: Problem[] = [];
  const operation = 'outreach.sequence_remove';
  const ids = [...new Set(messages.map(({ person_id }) => person_id))];
  const people = new Map((await contactsOf(ctx, ids)).map((one) => [one.id, one]));
  for (const id of ids) {
    const person = people.get(id);
    if (person === undefined) continue;
    const who = person.name === '' ? 'Somebody in it' : person.name;
    if (person.lead_kind !== row.lead_kind) {
      const text = `${who} is of the kind ${person.lead_kind} now, and it is written for the kind ${row.lead_kind}. Take them out and ask again.`;
      found.push({ text, state: 'for others', operation });
      continue;
    }
    if (person.stage !== 'qualified' && person.stage !== 'in_sequence') {
      const text = `${person.lead_name} is at the stage "${person.stage.replaceAll('_', ' ')}", and a sequence writes to leads that are qualified. Take ${who} out and ask again.`;
      found.push({ text, state: 'not for everybody in it', operation });
      continue;
    }
    const may = await orWhyNot(() => mayWriteTo(ctx, person, { sequence_id: row.id }));
    if ('ok' in may) continue;
    found.push({
      text: `${may.why} Take them out and ask again.`,
      operation,
      ...(may.check === undefined ? { state: 'not for everybody in it' } : { check: may.check }),
    });
  }
  return found;
}

/** Every fact that the sequence rests on: there, as its page says it, and read in the last 90 days. */
export function factProblems(ctx: ReadContext, { messages, qualified_by }: Loaded): Problem[] {
  const found: Problem[] = [];
  const check = 'fact_sheet';
  const told = new Set<string>();
  const old = (what: string, read_at: Date, id: string) => {
    const days = daysSince(ctx.now, read_at);
    if (days <= factDaysMost || told.has(id)) return;
    told.add(id);
    found.push({
      text: `${what} was read ${days} days ago. It has to be read again.`,
      check,
      operation: 'lead.refresh',
    });
  };
  for (const { variable_line, name, fact_id, read_at, fact_removed_at, fact_changed_at } of messages) {
    if (variable_line === null) continue;
    const operation = 'outreach.sequence_enroll';
    if (fact_id === null || read_at === null) {
      found.push({
        text: `The sentence for ${name} names no public fact. Write it again with the fact it rests on.`,
        check,
        operation,
      });
    } else if (fact_removed_at !== null || fact_changed_at !== null) {
      const what = fact_removed_at === null ? 'is not what its page says any more' : 'was taken away';
      found.push({
        text: `The fact behind the sentence for ${name} ${what}. Write another sentence.`,
        check,
        operation,
      });
    } else old(`The fact behind the sentence for ${name}`, read_at, fact_id);
  }
  for (const { id, claim, lead_name, read_at } of qualified_by) {
    old(`The fact "${claim}", by which ${lead_name} qualified,`, read_at, id);
  }
  const people = new Map(messages.map((message) => [message.person_id, message]));
  for (const { name, lead_id, known_contact_at } of people.values()) {
    const own = messages.some((one) => one.lead_id === lead_id && one.fact_id !== null);
    if (own || known_contact_at !== null || qualified_by.some((fact) => fact.lead_id === lead_id)) continue;
    found.push({
      text: `No public fact says why ${name} was chosen. Have the lead read again, or take them out.`,
      check,
      operation: 'lead.refresh',
    });
  }
  return found;
}

/** Every email carries the link of its own recipient. Chapter 14 section 7. */
const optOutProblems = ({ mailbox, messages }: Loaded): Problem[] =>
  mailbox === null || messages.every(({ opt_out_token_id }) => opt_out_token_id !== null)
    ? []
    : [
        {
          text: 'An email has no link with which its recipient can opt out. Save the text once more.',
          check: 'rulebook',
          operation: 'outreach.sequence_update',
        },
      ];

/** The first few of the people for whom an email found no day, by name. */
function whoIsLeft({ steps, messages }: Loaded, { sends }: Placed): string {
  const last = Math.max(...steps.map(({ position }) => position));
  const whole = new Set(sends.filter(({ position }) => position === last).map(({ person }) => person));
  const names = [...new Map(messages.map((one) => [one.enrollment_id, one.name || one.lead_name]))].flatMap(
    ([id, name]) => (whole.has(id) ? [] : [name]),
  );
  return names.length > 5 ? `${names.slice(0, 5).join(', ')} and ${names.length - 5} more` : names.join(', ');
}

/** Everything that the start refuses, the gravest first. Chapter 21 section 12 row 2. */
export async function problemsOf(ctx: ReadContext, plan: Plan, checks: Checked | null): Promise<Problem[]> {
  const { loaded, placed, not_after } = plan;
  const { mailbox, steps, messages } = loaded;
  const found: Problem[] = [];
  const say = (text: string, more: Omit<Problem, 'text'> = {}) => found.push({ text, ...more });
  const above = await stoppedAbove(ctx, loaded.row);
  if (above !== null) found.push(above);
  if (mailbox === null) {
    say('Choose the mailbox that it is sent from.', {
      state: 'without a mailbox',
      operation: 'outreach.sequence_update',
    });
  } else if (!sendingStates.includes(mailbox.state)) {
    say(`${mailbox.address} is not sending. Look at its checks on Mailboxes.`, {
      state: mailbox.state.replaceAll('_', ' '),
      operation: 'outreach.mailbox_get',
    });
  }
  if (steps.length === 0) {
    say('Write its first email.', { state: 'without a text', operation: 'outreach.sequence_update' });
  } else if (messages.length === 0) {
    say('Add the people it is for.', { state: 'empty', operation: 'outreach.sequence_enroll' });
  }
  if (messages.length === 0) return found;

  found.push(...(await peopleProblems(ctx, loaded)), ...factProblems(ctx, loaded));
  found.push(...optOutProblems(loaded));
  if (checks === null) {
    say('The rulebook has no place for email, so its checks cannot run.', { check: 'rulebook' });
  } else {
    for (const text of checks.refused) say(text, { check: 'pacing', operation: 'outreach.sequence_update' });
    const names = new Map(messages.map(({ id, name, position }) => [id, `Email ${position} to ${name}`]));
    const all = [
      ...checks.messages.map(({ message_id, results }) => ({
        where: names.get(message_id) ?? 'An email',
        results,
      })),
      { where: 'The personal sentences', results: [checks.lines] },
    ];
    for (const { where, results } of all) {
      for (const { check, state, flags, not_run_reason } of results) {
        if (state === 'fail') {
          say(`${where}: ${flags[0]?.text ?? `the check ${check} failed`}`, {
            check,
            operation: 'outreach.sequence_update',
          });
        } else if (state === 'not_run') {
          say(`${where}: the check ${check} could not run. ${not_run_reason ?? ''}`.trim(), { check });
        }
      }
    }
  }
  if (not_after !== null && not_after <= ctx.now) {
    say('Its last day has passed. Choose a later one.', {
      state: 'past its end',
      operation: 'outreach.sequence_update',
    });
  } else if (mailbox !== null && placed.not_placed > 0) {
    const end = plan.standing_ends_at;
    const before =
      end === null
        ? 'the end'
        : `${end.toISOString().slice(0, 10)}, when the standing approval for first emails ends`;
    say(
      `The plan does not fit the dates: the emails to ${placed.not_placed} ${placed.not_placed === 1 ? 'person find' : 'people find'} no day before ${before}. That is ${whoIsLeft(loaded, placed)}. Choose ${end === null ? 'a later end' : 'an end of its own, which a person approves'}, or fewer people.`,
      { state: 'too long for its dates', operation: 'outreach.sequence_update' },
    );
  }
  return found;
}

/** Counts, and never a promise: chapter 14 section 6.3. */
export async function expectOf(ctx: ReadContext, people: number): Promise<Preview['expect']> {
  const { rows } = await sql<{ sequences: string; people: string; replied: string; interested: string }>`
    with done as (
      select s.id from sequences s
      where s.org_id = ${ctx.orgId} and s.state = 'finished'
        and (${ctx.productId}::uuid is null or s.product_id = ${ctx.productId})
    )
    select (select count(*) from done) as sequences,
      count(*) filter (where e.step_sent > 0) as people,
      count(*) filter (where e.state = 'replied') as replied,
      count(*) filter (where exists (select from mail_messages m
        where m.org_id = e.org_id and m.thread_id = e.thread_id and m.reply_kind = 'interested')) as interested
    from sequence_enrollments e where e.org_id = ${ctx.orgId} and e.sequence_id in (select id from done)`.execute(
    ctx.trx,
  );
  const [own] = rows;
  const [sequences, written, replied, interested] = [
    own?.sequences,
    own?.people,
    own?.replied,
    own?.interested,
  ].map((value) => Number(value ?? 0)) as [number, number, number, number];
  if (sequences >= 3 && written > 0) {
    const of = (count: number) => (people * count) / written;
    return {
      replies: { least: Math.floor(of(replied)), most: Math.ceil(of(replied)) },
      interested: Math.round(of(interested)),
      based_on: 'own',
      sequences,
    };
  }
  // 5 to 15 replies for 100 people written to, and about one in five of them a yes.
  const [least, most] = [Math.floor(people * 0.05), Math.ceil(people * 0.15)];
  return {
    replies: { least, most },
    interested: Math.round(((least + most) / 2) * 0.2),
    based_on: 'vendor',
    sequences,
  };
}
