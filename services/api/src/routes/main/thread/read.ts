/** The Inbox: every thread that somebody answered, and one of them whole. Chapter 14 section 8.4. */
import { mailThreadStateSchema } from '@superseo/api-contract/manifest/machines/mail_thread';
import contracts, { replyKindSchema } from '@superseo/api-contract/ops/main/thread';
import { type RawBuilder, sql } from 'kysely';
import { mainPart } from '../../../declare.ts';
import {
  findLead,
  findThread,
  logThreadsRead,
  type ShownThread,
  showThreads,
  showWholeThread,
  type ThreadRow,
} from '../../../domain/leads/index.ts';
import { findProduct } from '../../../domain/products/index.ts';
import { mustBeThere } from '../../../named.ts';
import { isAfter, readCursor, toPage } from '../../../page.ts';

/** What stands first in the Inbox. The cursor keeps one order, so each group lies a thousand years apart. */
const groups = sql`case t.state when 'needs_reading' then 3 when 'needs_answer' then 2
  when 'answer_waiting' then 1 else 0 end`;

const countAll = <Key extends string>(keys: readonly Key[], held: ReadonlyMap<string | null, number>) =>
  Object.fromEntries(keys.map((key) => [key, held.get(key) ?? 0])) as Record<Key, number>;

export const reading = mainPart(contracts, {
  'thread.list': {
    leaves_log: true,
    async run(ctx, input) {
      const productId = input.product_id ?? ctx.productId;
      if (productId !== null) await findProduct(ctx, productId);
      if (input.lead_id !== undefined) await findLead(ctx, input.lead_id);
      await mustBeThere(ctx, { mailbox_id: input.mailbox_id, sequence_id: input.sequence_id });
      const conditions: RawBuilder<unknown>[] = [sql`t.org_id = ${ctx.orgId}`];
      if (productId !== null) conditions.push(sql`l.product_id = ${productId}`);
      if (input.mailbox_id !== undefined) conditions.push(sql`t.mailbox_id = ${input.mailbox_id}`);
      if (input.sequence_id !== undefined) conditions.push(sql`t.sequence_id = ${input.sequence_id}`);
      if (input.lead_id !== undefined) conditions.push(sql`t.lead_id = ${input.lead_id}`);
      // A thread that nobody answered is on its lead, and not in the Inbox.
      else {
        conditions.push(sql`exists (select from mail_messages m
          where m.org_id = t.org_id and m.thread_id = t.id and m.direction = 'inbound')`);
      }
      const base = sql`from mail_threads t
        join leads l on l.org_id = t.org_id and l.id = t.lead_id
        left join lateral (
          select m.is_complaint, m.reply_detail, m.is_hostile
          from mail_messages m
          where m.org_id = t.org_id and m.thread_id = t.id and m.direction = 'inbound'
          order by m.happened_at desc, m.id desc limit 1
        ) latest on true
        where ${sql.join(conditions, sql` and `)}`;
      const complaintFlag = sql`(coalesce(latest.is_complaint, false) or latest.reply_detail = 'complaint')`;
      const hostileFlag = sql`coalesce(latest.is_hostile, false)`;
      const kinds = input.kinds === undefined ? sql`true` : sql`t.reply_kind = any(${input.kinds}::text[])`;
      const states = input.states === undefined ? sql`true` : sql`t.state = any(${input.states}::text[])`;
      const complaint =
        input.is_complaint === undefined ? sql`true` : sql`${complaintFlag} = ${input.is_complaint}`;
      const hostile = input.is_hostile === undefined ? sql`true` : sql`${hostileFlag} = ${input.is_hostile}`;
      const { rows } = await sql<ThreadRow & { place_at: Date }>`
        select * from (select t.*, date_trunc('milliseconds', coalesce(t.last_message_at, t.created_at))
            + ${groups} * interval '1000 years' as place_at ${base} and ${kinds} and ${states} and ${complaint} and ${hostile}) found
        where ${isAfter('found.place_at', 'found.id', readCursor(input.cursor))}
        order by found.place_at desc, found.id desc limit ${input.limit + 1}`.execute(ctx.trx);
      const counted = await sql<{
        state: string;
        reply_kind: string | null;
        threads: number;
        complaint: number;
        hostile: number;
      }>`
        select t.state, t.reply_kind, count(*)::int as threads,
          count(*) filter (where ${complaintFlag})::int as complaint,
          count(*) filter (where ${hostileFlag})::int as hostile
        ${base}
        group by t.state, t.reply_kind`.execute(ctx.trx);
      const total = (key: 'state' | 'reply_kind') => {
        const held = new Map<string | null, number>();
        for (const row of counted.rows) held.set(row[key], (held.get(row[key]) ?? 0) + row.threads);
        return held;
      };
      const byKind = total('reply_kind');
      const threads = await showThreads(ctx, rows.slice(0, input.limit));
      const shown = new Map(threads.map((thread, index) => [rows[index]?.id, thread]));
      return {
        ...toPage(
          rows,
          input.limit,
          (row) => [row.place_at, row.id],
          (row) => shown.get(row.id) as ShownThread,
        ),
        counts: {
          all: counted.rows.reduce((all, { threads }) => all + threads, 0),
          by_kind: countAll(replyKindSchema.options, byKind),
          not_sorted: byKind.get(null) ?? 0,
          by_state: countAll(mailThreadStateSchema.options, total('state')),
          complaint: counted.rows.reduce((all, row) => all + row.complaint, 0),
          hostile: counted.rows.reduce((all, row) => all + row.hostile, 0),
        },
      };
    },
  },

  'thread.get': {
    leaves_log: true,
    async run(ctx, input) {
      const { row } = await findThread(ctx, input.thread_id);
      const thread = await showWholeThread(ctx, row);
      await logThreadsRead(ctx, [thread]);
      return thread;
    },
  },
});
