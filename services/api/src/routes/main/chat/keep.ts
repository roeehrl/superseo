/** What the owner of a thread does with the whole of it: share, archive, delete. Chapter 05 section 5 (D48). */
import { stopRuns } from '@superseo/agents/runs';
import { runMachine } from '@superseo/api-contract/manifest/machines/run';
import contracts from '@superseo/api-contract/ops/main/chat';
import { sql } from 'kysely';
import type { ReadContext, WriteContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import {
  findOwnThread,
  holdOwnThread,
  recordNameOf,
  type ThreadRecord,
  threadAgentOf,
} from '../../../domain/conversations/index.ts';
import { runDeps } from '../../../domain/runs/index.ts';

const recorded = (ctx: WriteContext, thread: ThreadRecord): void =>
  ctx.record({
    kind: 'chat_thread',
    id: thread.id,
    name: recordNameOf(threadAgentOf(thread).name),
    product_id: thread.product_id,
  });

/** The messages carry the mark too, and take it over from their thread by the key between them. */
async function share(ctx: WriteContext, threadId: string, isShared: boolean): Promise<void> {
  const thread = await holdOwnThread(ctx, threadId);
  if (thread.is_shared === isShared) {
    ctx.unchanged();
    return;
  }
  await ctx.trx
    .updateTable('chat_threads')
    .set({ is_shared: isShared })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', threadId)
    .execute();
  recorded(ctx, thread);
}

async function countMessages(ctx: ReadContext, threadId: string): Promise<number> {
  const { rows } = await sql<{ n: string }>`
    select count(*) as n from chat_messages where org_id = ${ctx.orgId} and thread_id = ${threadId}`.execute(
    ctx.trx,
  );
  return Number(rows[0]?.n ?? 0);
}

const ended = runMachine.states.flatMap((state) => ('end' in state ? [state.key] : []));

/** The runs that still answer in the thread. */
async function answering(ctx: ReadContext, threadId: string): Promise<string[]> {
  const { rows } = await sql<{ id: string }>`
    select id from runs where org_id = ${ctx.orgId} and trigger_detail->>'thread_id' = ${threadId}
      and state <> all(${ended}::text[]) order by created_at, id`.execute(ctx.trx);
  return rows.map(({ id }) => id);
}

const some = (n: number, one: string, many: string): string => (n === 1 ? `1 ${one}` : `${n} ${many}`);

export default mainPart(contracts, {
  'chat.thread_share': {
    async run(ctx, { thread_id }) {
      await share(ctx, thread_id, true);
      return { thread_id, is_shared: true as const };
    },
  },

  'chat.thread_unshare': {
    async run(ctx, { thread_id }) {
      await share(ctx, thread_id, false);
      return { thread_id, is_shared: false as const };
    },
  },

  'chat.thread_archive': {
    async run(ctx, { thread_id: threadId }) {
      const thread = await holdOwnThread(ctx, threadId);
      if (thread.archived_at !== null) {
        ctx.unchanged();
        return { thread_id: threadId, archived_at: thread.archived_at.toISOString() };
      }
      // A run that still answers goes on: its answer is in the thread when somebody looks.
      await ctx.trx
        .updateTable('chat_threads')
        .set({ archived_at: ctx.now })
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', threadId)
        .execute();
      recorded(ctx, thread);
      return { thread_id: threadId, archived_at: ctx.now.toISOString() };
    },
  },

  'chat.thread_delete': {
    async would(ctx, { thread_id: threadId }) {
      const thread = await findOwnThread(ctx, threadId);
      const open = (await answering(ctx, threadId)).length;
      const stops =
        open === 0
          ? ''
          : ` ${some(open, 'answer that is being written stops', 'answers that are being written stop')}.`;
      const everybody = thread.is_shared ? ' Nobody of the organization reads it any more.' : '';
      return {
        what: `This chat goes for good, with ${some(await countMessages(ctx, threadId), 'message', 'messages')} and what its runs read and wrote.${everybody}${stops} The records that were changed from it, the notes that were kept and the costs stay.`,
      };
    },
    async run(ctx, { thread_id: threadId }) {
      const thread = await holdOwnThread(ctx, threadId);
      const messages = await countMessages(ctx, threadId);
      const { machines } = await runDeps(ctx);
      const stopped = new Set<string>();
      for (const runId of await answering(ctx, threadId)) {
        if (stopped.has(runId)) continue;
        const { runIds } = await stopRuns(
          ctx.port,
          // An answer that nobody can read any more is stopped as its owner would stop it.
          {
            machines: {
              ...machines,
              transition: (_call, change) => ctx.transition({ ...change, as: 'run.stop' }),
            },
          },
          { orgId: ctx.orgId, runId, reason: 'Its chat was deleted' },
        );
        for (const id of runIds) stopped.add(id);
      }
      // The runs, with their copies and those they started, hold what was said. Their rows stay for the costs. A
      // stopped run finishes the step it is on: the mark keeps out what that step would still store. The lock waits
      // for whoever is storing something of them now, and a run that was
      // copied or started meanwhile is found by looking again.
      let runIds: readonly string[] = [];
      for (let isWhole = false; !isWhole; ) {
        const { rows: line } = await sql<{ id: string }>`
          with recursive line as (
            select id from runs where org_id = ${ctx.orgId} and trigger_detail->>'thread_id' = ${threadId}
            union
            select r.id from runs r join line l on l.id in (r.parent_run_id, r.source_run_id)
              where r.org_id = ${ctx.orgId}
          )
          select r.id from runs r where r.org_id = ${ctx.orgId} and r.id in (select id from line)
          order by r.id for update`.execute(ctx.trx);
        isWhole = line.length === runIds.length;
        runIds = line.map(({ id }) => id);
      }
      await sql`update runs set content_deleted_at = ${ctx.now}
        where org_id = ${ctx.orgId} and id = any(${runIds}::uuid[])`.execute(ctx.trx);
      await sql`delete from run_content
        where org_id = ${ctx.orgId} and run_id = any(${runIds}::uuid[])`.execute(ctx.trx);
      await ctx.trx
        .deleteFrom('chat_threads')
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', threadId)
        .execute();
      recorded(ctx, thread);
      ctx.audit({ details: { messages, runs_stopped: stopped.size } });
      return {
        thread_id: threadId,
        deleted_at: ctx.now.toISOString(),
        messages,
        stopped_run_ids: [...stopped],
      };
    },
  },
});
