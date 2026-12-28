/** Mail threads as the Inbox and LeadDetail draw them. Chapter 14 section 8.4, chapter 21 section 11. */
import { refuse, type Wire } from '@superseo/api-contract/ops';
import type {
  mailMessageSchema,
  mailThreadFullSchema,
  mailThreadSchema,
} from '@superseo/api-contract/ops/main/thread';
import type { MailMessages, MailThreads } from '@superseo/db';
import { type Selectable, sql } from 'kysely';
import type { z } from 'zod';
import { actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { namedBy } from '../../pipeline/who.ts';
import { headersOf } from './headers.ts';
import { isAddressListed, isDomainListed } from './shared.ts';

export type ThreadRow = Selectable<MailThreads>;
export type MessageRow = Selectable<MailMessages>;
export type ShownThread = Wire<z.output<typeof mailThreadSchema>>;
export type FullThread = Wire<z.output<typeof mailThreadFullSchema>>;
type ShownMessage = Wire<z.output<typeof mailMessageSchema>>;

/** The most characters of one message that an answer holds. */
const longestMail = 50_000;
/** What a list shows of a reply that nobody sorted yet. */
const firstWords = 300;

/** Where the text of a message stands beside the data. Whoever reads the answer finds it by the message's id. */
export const mailSource = (messageId: string): string => `mail ${messageId}`;

/** The thread with its product, for a caller who may see it. A change locks it. */
export async function findThread(
  ctx: ReadContext,
  id: string,
  lock = false,
): Promise<{ readonly row: ThreadRow; readonly product_id: string }> {
  let query = ctx.trx
    .selectFrom('mail_threads as t')
    .innerJoin('leads as l', (join) =>
      join.onRef('l.org_id', '=', 't.org_id').onRef('l.id', '=', 't.lead_id'),
    )
    .selectAll('t')
    .select('l.product_id')
    .where('t.org_id', '=', ctx.orgId)
    .where('t.id', '=', id);
  if (lock) query = query.forUpdate('t');
  const found = await query.executeTakeFirst();
  if (found === undefined) throw refuse.notFound('thread');
  const { product_id, ...row } = found;
  ctx.inScope(product_id);
  return { row, product_id };
}

/** The text of a message out of its file. Null: it is not kept any more. */
async function readBody(
  ctx: ReadContext,
  storageKey: string | null,
  most: number,
): Promise<{ readonly text: string; readonly is_cut: boolean } | null> {
  const stored = storageKey === null ? null : await ctx.files.get(storageKey);
  if (stored === null) return null;
  // A character takes at most four bytes, and nothing past the cut is needed.
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of stored.body) {
    parts.push(part);
    size += part.byteLength;
    if (size > (most + 1) * 4) break;
  }
  const text = new TextDecoder().decode(Buffer.concat(parts));
  return { text: text.slice(0, most), is_cut: text.length > most };
}

interface Around {
  readonly id: string;
  readonly product_id: string;
  readonly campaign_id: string | null;
  readonly lead_name: string;
  readonly lead_stage: string;
  readonly snoozed_until: Date | null;
  readonly person_name: string | null;
  readonly person_role: string | null;
  readonly address: string;
  readonly sequence_name: string | null;
  readonly do_not_contact: boolean;
  readonly place: string | null;
  readonly held_until: Date | null;
  readonly answered_at: Date | null;
  readonly answered_under: string | null;
  readonly messages: number;
  readonly to_step: number | null;
  readonly body_key: string | null;
  readonly draft_state: string | null;
  readonly version_id: string | null;
  readonly version: number | null;
  readonly version_body: string | null;
  readonly check_state: string | null;
  readonly written_at: Date | null;
  readonly cost_micros: string | null;
  readonly checks_passed: number;
  readonly checks_of: number;
  readonly request_id: string | null;
  readonly request_state: string | null;
  readonly waits_because: string | null;
  readonly standing_approval_id: string | null;
  readonly leaves_at: Date | null;
}

async function readAround(ctx: ReadContext, ids: readonly string[]) {
  const given = sql`${[...ids]}::uuid[]`;
  const { rows } = await sql<Around>`
    select t.id, l.product_id, coalesce(s.campaign_id, l.campaign_id) as campaign_id, l.name as lead_name,
      l.stage as lead_stage, l.snoozed_until, p.name as person_name, p.role as person_role, b.address,
      s.name as sequence_name,
      (p.email is not null and ${isAddressListed(sql`p.email`, ctx.orgId)})
        or (l.domain is not null and ${isDomainListed(sql`l.domain`, ctx.orgId)}) as do_not_contact,
      e.state as place, e.held_until, u.used_at as answered_at, u.standing_approval_id as answered_under,
      (select count(*)::int from mail_messages n where n.org_id = t.org_id and n.thread_id = t.id) as messages,
      (select x.position from mail_messages n
          join sequence_messages x on x.org_id = n.org_id and x.id = n.sequence_message_id
        where n.org_id = t.org_id and n.thread_id = t.id and n.happened_at <= m.happened_at
        order by n.happened_at desc, x.position desc limit 1) as to_step,
      f.r2_key as body_key, d.state as draft_state, v.id as version_id, v.version, v.body as version_body,
      v.check_state, v.created_at as written_at,
      (select r.spent_micros from runs r where r.org_id = t.org_id and r.id = v.run_id
        and v.author_kind = 'platform_agent') as cost_micros,
      (select count(*)::int from guardrail_checks c where c.org_id = t.org_id and c.draft_version_id = v.id
        and c.result in ('pass', 'overridden')) as checks_passed,
      (select count(*)::int from guardrail_checks c where c.org_id = t.org_id and c.draft_version_id = v.id)
        as checks_of,
      a.id as request_id, a.state as request_state, a.waits_because, a.standing_approval_id, a.leaves_at
    from mail_threads t
      join leads l on l.org_id = t.org_id and l.id = t.lead_id
      join mailboxes b on b.org_id = t.org_id and b.id = t.mailbox_id
      left join lead_people p on p.org_id = t.org_id and p.id = t.lead_person_id
      left join sequences s on s.org_id = t.org_id and s.id = t.sequence_id
      left join lateral (select * from sequence_enrollments q where q.org_id = t.org_id
          and (q.thread_id = t.id or (q.sequence_id = t.sequence_id and q.lead_person_id = t.lead_person_id))
        order by q.created_at desc, q.id limit 1) e on true
      left join lateral (select n.happened_at, n.body_file_id from mail_messages n
        where n.org_id = t.org_id and n.thread_id = t.id and n.direction = 'inbound'
        order by n.happened_at desc, n.id desc limit 1) m on true
      left join files f on f.org_id = t.org_id and f.id = m.body_file_id and f.state = 'ready'
      left join drafts d on d.org_id = t.org_id and d.id = t.draft_id and d.state <> 'discarded'
      left join lateral (select * from draft_versions w where w.org_id = t.org_id and w.draft_id = d.id
        order by w.version desc limit 1) v on true
      left join lateral (select * from approvals r where r.org_id = t.org_id and d.id is not null
          and (r.id = t.approval_id or (r.record_kind = 'mail_thread' and r.record_id = t.id)
            or r.draft_version_id = v.id)
        order by r.created_at desc, r.id desc limit 1) a on true
      left join lateral (select r.used_at, r.standing_approval_id from approvals r where r.org_id = t.org_id
          and r.state = 'used' and (r.id = t.approval_id
            or (r.record_kind = 'mail_thread' and r.record_id = t.id))
        order by r.used_at desc nulls last limit 1) u on true
    where t.org_id = ${ctx.orgId} and t.id = any(${given})`.execute(ctx.trx);
  return new Map(rows.map((row) => [row.id, row]));
}

/** The newest message from them, of each thread. */
async function repliesOf(ctx: ReadContext, ids: readonly string[]): Promise<ReadonlyMap<string, MessageRow>> {
  const rows = await ctx.trx
    .selectFrom('mail_messages')
    .distinctOn('thread_id')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('thread_id', 'in', [...ids])
    .where('direction', '=', 'inbound')
    .orderBy('thread_id')
    .orderBy('happened_at', 'desc')
    .orderBy('id', 'desc')
    .execute();
  return new Map(rows.map((row) => [row.thread_id, row]));
}

const sorterOf = (row: MessageRow) => ({
  by: row.sorted_by_member_id,
  via: row.sorted_via_login_id,
  run: row.sorted_run_id,
});
type Named = Awaited<ReturnType<typeof actorsOf>>;

const sortedOf = (row: MessageRow, named: Named) => ({
  reply_kind: row.reply_kind as ShownMessage['reply_kind'],
  reply_detail: row.reply_detail as ShownMessage['reply_detail'],
  confidence: row.sort_confidence === null ? null : Number(row.sort_confidence),
  sorted_by: row.sorted_by as ShownMessage['sorted_by'],
  sorted: row.sorted_at === null ? null : { by: named(sorterOf(row)), at: row.sorted_at },
  is_complaint: row.is_complaint,
  is_hostile: row.is_hostile,
  return_date: row.return_date,
  later_date: row.later_date,
  named_colleague: row.named_colleague,
});

interface Read {
  readonly shown: ShownThread;
  readonly around: Around;
  readonly reply: MessageRow | undefined;
}

async function readThreads(ctx: ReadContext, rows: readonly ThreadRow[]): Promise<Read[]> {
  if (rows.length === 0) return [];
  const ids = rows.map(({ id }) => id);
  const around = await readAround(ctx, ids);
  const replies = await repliesOf(ctx, ids);
  const closer = (row: ThreadRow) => ({ by: row.closed_by, via: row.closed_via_login_id });
  const named = await actorsOf(ctx, [...rows.map(closer), ...[...replies.values()].map(sorterOf)]);
  return rows.map((row) => {
    const held = around.get(row.id);
    if (held === undefined) throw new Error(`The thread ${row.id} went away while it was read`);
    const reply = replies.get(row.id);
    const shown: ShownThread = {
      id: row.id,
      product_id: held.product_id,
      campaign_id: held.campaign_id,
      lead_id: row.lead_id,
      lead: {
        id: row.lead_id,
        name: held.lead_name,
        stage: held.lead_stage as ShownThread['lead']['stage'],
        snoozed_until: held.snoozed_until,
      },
      person:
        row.lead_person_id === null
          ? null
          : { id: row.lead_person_id, name: held.person_name ?? '', role: held.person_role },
      mailbox: { id: row.mailbox_id, address: held.address },
      sequence: row.sequence_id === null ? null : { id: row.sequence_id, name: held.sequence_name ?? '' },
      subject: row.subject,
      state: row.state as ShownThread['state'],
      state_since: row.state_changed_at,
      reply:
        reply === undefined
          ? null
          : {
              message_id: reply.id,
              at: reply.happened_at,
              to_step: held.to_step,
              ...sortedOf(reply, named),
            },
      messages_count: held.messages,
      answer:
        row.draft_id === null || held.draft_state === null
          ? null
          : {
              draft_id: row.draft_id,
              version_id: held.version_id,
              version: held.version,
              state: held.draft_state as NonNullable<ShownThread['answer']>['state'],
              words: (held.version_body ?? '').split(/\s+/).filter((word) => word !== '').length,
              written_at: held.written_at,
              cost_micros: held.cost_micros === null ? null : Number(held.cost_micros),
              check_state: held.check_state as NonNullable<ShownThread['answer']>['check_state'],
              checks: { passed: held.checks_passed, of: held.checks_of },
              request:
                held.request_id === null
                  ? null
                  : {
                      id: held.request_id,
                      state: held.request_state as NonNullable<
                        NonNullable<ShownThread['answer']>['request']
                      >['state'],
                      waits_because: held.waits_because,
                      standing_approval_id: held.standing_approval_id,
                      leaves_at: held.leaves_at,
                    },
            },
      done: {
        do_not_contact: held.do_not_contact,
        place: held.place as ShownThread['done']['place'],
        held_until: held.place === 'held' ? held.held_until : null,
        answered_at: held.answered_at,
        answered_under: held.answered_under,
      },
      last_message_at: row.last_message_at,
      answered_by_hand_at: row.answered_by_hand_at,
      closed: row.closed_at === null ? null : { by: named(closer(row)), at: row.closed_at },
    };
    return { shown, around: held, reply };
  });
}

export async function showThread(ctx: ReadContext, id: string): Promise<ShownThread> {
  const { row } = await findThread(ctx, id);
  const [read] = await readThreads(ctx, [row]);
  if (read === undefined) throw refuse.notFound('thread');
  return read.shown;
}

/**
 * The rows of a list, in the order given. The words on which the kind of a reply rests, or its first ones while
 * nobody sorted it, go out beside them as text from outside. An agent that gets them is on record for each.
 */
export async function showThreads(ctx: ReadContext, rows: readonly ThreadRow[]): Promise<ShownThread[]> {
  const read = await readThreads(ctx, rows);
  const told: ShownThread[] = [];
  for (const { shown, reply, around } of read) {
    if (reply === undefined) continue;
    const words = reply.sort_words?.trim() ?? '';
    const text = words !== '' ? words : (await readBody(ctx, around.body_key, firstWords))?.text;
    if (text !== undefined && text !== '') {
      ctx.outside({ from: 'reply', source: mailSource(reply.id), read_at: reply.happened_at, text });
      told.push(shown);
    }
  }
  await logThreadsRead(ctx, told);
  return read.map(({ shown }) => shown);
}

const readMessages = (ctx: ReadContext, threadId: string) =>
  ctx.trx
    .selectFrom('mail_messages as m')
    .leftJoin('files as f', (join) =>
      join
        .onRef('f.org_id', '=', 'm.org_id')
        .onRef('f.id', '=', 'm.body_file_id')
        .on('f.state', '=', 'ready'),
    )
    .leftJoin('sequence_messages as x', (join) =>
      join.onRef('x.org_id', '=', 'm.org_id').onRef('x.id', '=', 'm.sequence_message_id'),
    )
    .selectAll('m')
    .select(['f.r2_key as body_key', 'x.position', 'x.subject as sent_subject', 'x.body as sent_body'])
    .where('m.org_id', '=', ctx.orgId)
    .where('m.thread_id', '=', threadId)
    .orderBy('m.happened_at')
    .orderBy('m.id')
    .execute();

/**
 * The stage that the conversation speaks for: they wrote again after our answer and want to go on, so it is a
 * conversation (chapter 21 section 10). A person or the supervisor sets it.
 */
function proposedStage(
  shown: ShownThread,
  messages: readonly Pick<MessageRow, 'direction' | 'sequence_message_id' | 'happened_at'>[],
): FullThread['proposed_stage'] {
  const { reply } = shown;
  if (shown.lead.stage !== 'replied' || reply?.reply_kind !== 'interested') return null;
  const answered = messages.some(
    (one) =>
      one.direction === 'outbound' &&
      one.sequence_message_id === null &&
      one.happened_at < new Date(reply.at),
  );
  return answered ? 'in_conversation' : null;
}

/** The whole thread. What we wrote is in the data. What they wrote is text from outside, one block each. */
export async function showWholeThread(ctx: ReadContext, row: ThreadRow): Promise<FullThread> {
  const [read] = await readThreads(ctx, [row]);
  if (read === undefined) throw refuse.notFound('thread');
  const rows = await readMessages(ctx, row.id);
  const named = await actorsOf(ctx, rows.map(sorterOf));
  const messages: ShownMessage[] = [];
  for (const message of rows) {
    const isTheirs = message.direction === 'inbound';
    const body =
      (await readBody(ctx, message.body_key, longestMail)) ??
      (isTheirs || message.sent_body === null ? null : { text: message.sent_body, is_cut: false });
    if (isTheirs) {
      ctx.outside({
        from: 'reply',
        source: mailSource(message.id),
        read_at: message.happened_at,
        text: body?.text ?? '',
      });
    }
    messages.push({
      id: message.id,
      direction: message.direction as ShownMessage['direction'],
      from_address: message.from_address,
      happened_at: message.happened_at,
      headers: isTheirs ? headersOf(message.headers) : {},
      step: message.position,
      subject: message.sent_subject,
      text: isTheirs ? null : (body?.text ?? null),
      is_cut: body?.is_cut ?? false,
      is_gone: body === null,
      ...sortedOf(message, named),
    });
  }
  return {
    ...read.shown,
    messages,
    proposed_stage: proposedStage(read.shown, rows),
    answer_text: read.shown.answer === null ? null : read.around.version_body,
  };
}

/** Who read which conversation: an agent that reads a mail is on record. Chapter 23, chapter 27 section 24. */
export async function logThreadsRead(ctx: ReadContext, threads: readonly ShownThread[]): Promise<void> {
  if (threads.length === 0) return;
  if (ctx.caller.kind !== 'person_agent' && ctx.caller.kind !== 'platform_agent') return;
  await ctx.trx
    .insertInto('access_log')
    .values(
      threads.map((shown) => ({
        org_id: ctx.orgId,
        operation: ctx.operation,
        kind: 'mail_thread',
        record_kind: 'mail_thread',
        record_id: String(shown.id),
        subject: `The conversation with ${shown.lead.name}`,
        ...namedBy(ctx.caller),
      })),
    )
    .execute();
}
