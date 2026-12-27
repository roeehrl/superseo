/** The chat about a plan item or a revision that a person opens with "Dispute" or "Discuss". Chapter 05 section 5. */
import { sql } from 'kysely';
import type { WriteContext } from '../../context.ts';
import { closedBy, isMine, readThreads } from '../conversations/threads.ts';
import { dataOf } from '../sources/index.ts';

/** The caller's own thread on the record, where one is open. Otherwise a new one with the product's supervisor. */
export async function openThread(
  ctx: WriteContext,
  kind: 'plan_item' | 'revision',
  id: string,
): Promise<{ thread_id: string; is_new: boolean }> {
  const open = (await readThreads(ctx, sql`t.anchor_kind = ${kind} and t.anchor_id = ${id}`)).find(
    (thread) => isMine(ctx, thread) && closedBy(thread) === null,
  );
  if (open !== undefined) return { thread_id: open.id, is_new: false };
  const { thread_id } = dataOf(await ctx.call('chat.thread_open', { anchor: { kind, id } }));
  return { thread_id, is_new: true };
}
