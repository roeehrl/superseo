/** Threads as the screen Chats and a coding agent read them. Chapter 05 section 5, chapter 18b section 2.6. */
import { pausedBy } from '@superseo/agents';
import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/chat';
import { isMainOperation, mainOperation } from '@superseo/api-contract/registry';
import { sql } from 'kysely';
import { actorsOf } from '../../../actors.ts';
import type { ReadContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import {
  closedBy,
  findThread,
  isMine,
  readThreads,
  showThreads,
  type ThreadRecord,
} from '../../../domain/conversations/index.ts';
import { readRuns, readSteps, showRuns, takeOutsideOfText } from '../../../domain/runs/index.ts';
import { readCursor, toPage } from '../../../page.ts';

/** A pattern that finds the words as they are written. */
const containing = (words: string): string => `%${words.replace(/[\\%_]/g, '\\$&')}%`;

const effectOf = (operation: string | null) =>
  operation !== null && isMainOperation(operation) ? mainOperation(operation).effect : null;

/** What an agent quoted from outside reaches the reader as that, and a mark stands in its place. */
function ours(ctx: ReadContext, text: string): string {
  const { value, outside } = takeOutsideOfText(text);
  for (const quoted of outside) ctx.outside(quoted);
  return value;
}

/**
 * The runs that answer in the thread, with what each did and what it changed. A replay and a fork carry the thread of
 * their source and write nothing into it: they are on the page of the run.
 */
async function readAnswers(ctx: ReadContext, threadId: string) {
  const runs = await showRuns(
    ctx,
    await readRuns(
      ctx,
      sql`r.trigger_detail->>'thread_id' = ${threadId} and r.source_kind is distinct from 'replay'
        and r.source_kind is distinct from 'fork'`,
      sql`order by r.created_at, r.id`,
    ),
  );
  const ids = runs.map(({ id }) => id);
  const steps = await readSteps(ctx, ids);
  const { rows: changes } = await sql<{
    top: string;
    operation: string;
    record_kind: string;
    record_id: string;
    record_name: string | null;
    at: Date;
  }>`
    with recursive line as (
      select id, id as top from runs where org_id = ${ctx.orgId} and id = any(${ids}::uuid[])
      union
      select r.id, line.top from runs r join line on r.parent_run_id = line.id where r.org_id = ${ctx.orgId}
    )
    select distinct on (line.top, l.record_kind, l.record_id, l.operation)
      line.top, l.operation, l.record_kind, l.record_id, l.record_name, l.at
    from audit_log l join line on line.id = l.run_id
    where l.org_id = ${ctx.orgId} and l.effect <> 'READ' and l.outcome in ('ok', 'released')
      and l.record_id is not null and l.record_kind not in ('chat_thread', 'run')
    order by line.top, l.record_kind, l.record_id, l.operation, l.at desc`.execute(ctx.trx);
  return runs.map((run) => ({
    id: run.id,
    state: run.state,
    state_reason: run.state_reason,
    queued_for: run.queued_for,
    paused_by: run.paused_by,
    wait: run.wait,
    now: run.now,
    subagents: run.subagents,
    cost_with_subagents_micros: run.cost_with_subagents_micros,
    created_at: run.created_at,
    finished_at: run.finished_at,
    active_ms: run.active_ms,
    did: (steps.get(run.id) ?? [])
      .filter(({ kind }) => kind === 'tool_call' || kind === 'handoff')
      .map((step) => ({
        seq: step.seq,
        operation: step.operation ?? step.name,
        effect: effectOf(step.operation),
        state: step.state,
        line: step.summary as string | null,
        child_run_id: step.child_run_id,
      })),
    changed: changes
      .filter(({ top }) => top === run.id)
      .sort((one, other) => one.at.getTime() - other.at.getTime())
      .map(({ operation, record_kind, record_id, record_name, at }) => ({
        operation,
        record: { kind: record_kind, id: record_id, name: record_name },
        at: at.toISOString(),
      })),
  }));
}

/** What an answer is written with: the product's profile, its confirmed facts and its never-say list. */
async function readLoaded(ctx: ReadContext, thread: ThreadRecord) {
  const { rows } = await sql<{ profile_version: number | null; facts: string; never_say: string }>`
    select
      (select max(version) from product_profile where org_id = ${ctx.orgId} and state = 'confirmed'
        and product_id = ${thread.product_id}) as profile_version,
      (select count(*) from facts where org_id = ${ctx.orgId} and state = 'confirmed'
        and (product_id = ${thread.product_id} or product_id is null)
        and (valid_until is null or valid_until > ${ctx.now})) as facts,
      (select count(*) from never_say where org_id = ${ctx.orgId} and state = 'confirmed'
        and (product_id = ${thread.product_id} or product_id is null)) as never_say`.execute(ctx.trx);
  const [row] = rows;
  return {
    product:
      thread.product_id === null
        ? null
        : {
            id: thread.product_id,
            key: thread.product_key ?? '',
            name: thread.product_name ?? '',
            profile_version: row?.profile_version ?? null,
          },
    facts: Number(row?.facts ?? 0),
    never_say: Number(row?.never_say ?? 0),
  };
}

export default mainPart(contracts, {
  'chat.thread_list': {
    async run(ctx, input) {
      if (input.product_id !== undefined) {
        const product = await ctx.trx
          .selectFrom('products')
          .select('id')
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', input.product_id)
          .executeTakeFirst();
        if (product === undefined) throw refuse.notFound('product');
      }
      const after = readCursor(input.cursor);
      const mine = ctx.who.identity_id;
      const words = input.search === undefined ? null : containing(input.search);
      const rules = [
        input.archived ? sql`t.archived_at is not null` : sql`t.archived_at is null`,
        input.agent_id === undefined ? null : sql`t.agent_id = ${input.agent_id}`,
        input.agent_type === undefined ? null : sql`t.agent_type = ${input.agent_type}`,
        input.product_id === undefined
          ? null
          : sql`(t.product_id = ${input.product_id}
              or (t.anchor_kind = 'product' and t.anchor_id = ${input.product_id}))`,
        input.whose === 'mine' ? sql`t.owner_identity_id = ${mine}::uuid` : null,
        input.whose === 'shared' ? sql`t.is_shared` : null,
        input.opened_by === undefined ? null : sql`t.opened_by_agent = ${input.opened_by === 'agent'}`,
        words === null
          ? null
          : sql`(t.title ilike ${words} or exists (select 1 from chat_messages m
              where m.org_id = t.org_id and m.thread_id = t.id and m.body ilike ${words}))`,
        after === undefined ? null : sql`(t.last_at, t.id) < (${after[0]}::timestamptz, ${after[1]}::uuid)`,
      ].filter((rule) => rule !== null);
      const found = await readThreads(ctx, sql.join(rules, sql` and `), input.limit + 1);
      const shown = new Map((await showThreads(ctx, found)).map((row) => [row.id, row]));
      return toPage(
        found,
        input.limit,
        (row) => [row.last_at, row.id],
        (row) => {
          const item = shown.get(row.id);
          if (item === undefined) throw new Error('A thread that was read has no row to show');
          return item;
        },
      );
    },
  },

  'chat.thread_get': {
    async run(ctx, { thread_id: threadId }) {
      const thread = await findThread(ctx, threadId);
      const [row] = await showThreads(ctx, [thread]);
      if (row === undefined) throw refuse.notFound('chat');
      const messages = await ctx.trx
        .selectFrom('chat_messages')
        .select(['id', 'author', 'sent_by', 'sent_via_login_id', 'run_id', 'body', 'refs', 'created_at'])
        .where('org_id', '=', ctx.orgId)
        .where('thread_id', '=', threadId)
        .orderBy('created_at')
        .orderBy('id')
        .execute();
      const sender = (message: (typeof messages)[number]) => ({
        by: message.sent_by,
        via: message.sent_via_login_id,
      });
      const named = await actorsOf(ctx, messages.map(sender));
      const runs = await readAnswers(ctx, threadId);
      const notes = await sql<{ note_id: string; version: number; body: string; created_at: Date }>`
        select * from (
          select distinct on (note_id) note_id, version, body, created_at, removed_at, source_thread_id
          from agent_notes where org_id = ${ctx.orgId} order by note_id, version desc
        ) n where n.source_thread_id = ${threadId} and n.removed_at is null
        order by n.created_at, n.note_id`.execute(ctx.trx);
      const paused = await pausedBy(
        ctx.trx,
        { orgId: ctx.orgId, productId: thread.product_id, agentId: thread.agent_id },
        ctx.hard.agents,
      );
      const reads = new Map<string, number>();
      for (const { did } of runs) {
        for (const { operation, effect } of did) {
          if (effect === 'READ') reads.set(operation, (reads.get(operation) ?? 0) + 1);
        }
      }
      return {
        ...row,
        may_write: isMine(ctx, thread) && closedBy(thread) === null,
        paused_by: paused?.by ?? null,
        messages: messages.map((message) => ({
          id: message.id,
          author: message.author as 'person' | 'agent' | 'system',
          by: message.author === 'person' ? named(sender(message)) : null,
          run_id: message.run_id,
          body: message.author === 'person' ? message.body : ours(ctx, message.body),
          refs: message.refs as Record<string, unknown>[],
          created_at: message.created_at.toISOString(),
        })),
        runs,
        cost_micros: runs.reduce((sum, run) => sum + run.cost_with_subagents_micros, 0),
        loaded: {
          ...(await readLoaded(ctx, thread)),
          reads: [...reads]
            .map(([operation, times]) => ({ operation, times }))
            .sort((one, other) => other.times - one.times || one.operation.localeCompare(other.operation)),
        },
        notes: notes.rows.map(({ note_id, version, body, created_at }) => ({
          note_id,
          version,
          body: ours(ctx, body),
          created_at: created_at.toISOString(),
        })),
      };
    },
  },
});
