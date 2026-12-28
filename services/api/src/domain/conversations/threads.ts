/** Chat threads: whose they are, with which agent, and how a list shows them. Chapter 05 section 5. */
import { refuse } from '@superseo/api-contract/ops';
import type { threadAgentSchema, threadRowSchema } from '@superseo/api-contract/ops/main/chat';
import { type RawBuilder, sql } from 'kysely';
import type { z } from 'zod';
import { actorsOf } from '../../actors.ts';
import type { ReadContext, WriteContext } from '../../context.ts';
import { takeOutsideOfText } from '../runs/index.ts';
import { agentLabel } from './agents.ts';
import { anchorNames } from './anchors.ts';

export type ThreadRow = z.infer<typeof threadRowSchema>;
type ThreadAgent = z.infer<typeof threadAgentSchema>;

export interface ThreadRecord {
  readonly id: string;
  readonly title: string;
  readonly owner_identity_id: string;
  readonly owner_id: string | null;
  readonly is_shared: boolean;
  readonly agent_id: string | null;
  readonly agent_type: string;
  readonly agent_name: string | null;
  readonly product_id: string | null;
  readonly product_key: string | null;
  readonly product_name: string | null;
  readonly product_state: string | null;
  readonly anchor_kind: string | null;
  readonly anchor_id: string | null;
  readonly opened_by_agent: boolean;
  readonly summary: string | null;
  readonly archived_at: Date | null;
  readonly created_at: Date;
  readonly last_at: Date;
}

/**
 * The threads that the caller may read: the policies of the table leave out another person's. An agent of one
 * product sees those of its product, and those about it.
 */
export async function readThreads(
  ctx: ReadContext,
  where: RawBuilder<unknown>,
  limit?: number,
): Promise<ThreadRecord[]> {
  const inScope =
    ctx.productId === null
      ? sql`true`
      : sql`(t.product_id = ${ctx.productId} or (t.anchor_kind = 'product' and t.anchor_id = ${ctx.productId}))`;
  const { rows } = await sql<ThreadRecord>`
    select t.*, p.key as product_key, p.name as product_name, p.state as product_state, a.name as agent_name, o.membership_id as owner_id
    from (select c.*, coalesce(c.last_message_at, c.created_at) as last_at from chat_threads c
      where c.org_id = ${ctx.orgId}) t
    left join products p on p.org_id = t.org_id and p.id = t.product_id
    left join agents a on a.org_id = t.org_id and a.id = t.agent_id
    left join app.people_of_org() o on o.identity_id = t.owner_identity_id
    where ${inScope} and ${where}
    order by t.last_at desc, t.id desc
    ${limit === undefined ? sql`` : sql`limit ${limit}`}`.execute(ctx.trx);
  return rows;
}

/** The thread that a call names. One of another person that is not shared is not there. */
export async function findThread(ctx: ReadContext, threadId: string): Promise<ThreadRecord> {
  const [thread] = await readThreads(ctx, sql`t.id = ${threadId}`);
  if (thread === undefined) throw refuse.notFound('chat');
  return thread;
}

export const isMine = (ctx: ReadContext, thread: Pick<ThreadRecord, 'owner_identity_id'>): boolean =>
  ctx.who.identity_id !== null && ctx.who.identity_id === thread.owner_identity_id;

/** The thread that a call changes. One that another person shared is there to be read. */
export async function findOwnThread(ctx: ReadContext, threadId: string): Promise<ThreadRecord> {
  const thread = await findThread(ctx, threadId);
  if (!isMine(ctx, thread)) {
    throw refuse.state(
      "another person's",
      'It was shared to be read. Open a chat of your own.',
      'chat.thread_open',
    );
  }
  return thread;
}

/** The same, held until the transaction ends: a change of the thread and a message in it come one after the other. */
export async function holdOwnThread(ctx: WriteContext, threadId: string): Promise<ThreadRecord> {
  await sql`select 1 from chat_threads where org_id = ${ctx.orgId} and id = ${threadId} for update`.execute(
    ctx.trx,
  );
  return findOwnThread(ctx, threadId);
}

/** Why nobody writes in it any more: it was archived, or the product that its agent works for was. */
export const closedBy = (
  thread: Pick<ThreadRecord, 'archived_at' | 'product_state'>,
): 'thread' | 'product' | null =>
  thread.archived_at !== null ? 'thread' : thread.product_state === 'archived' ? 'product' : null;

/** What the audit log and the event name: whose words are in it is nobody else's to read. */
export const recordNameOf = (agentName: string): string => `Chat with the ${agentName}`;

export const threadAgentOf = (thread: ThreadRecord): ThreadAgent => ({
  id: thread.agent_id,
  type: thread.agent_type as ThreadAgent['type'],
  name: agentLabel(thread.agent_type, thread.agent_name, thread.product_name),
});

export const oneLine = (text: string, length: number): string => {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length <= length ? line : `${line.slice(0, length - 1).trimEnd()}…`;
};

interface Said {
  readonly thread_id: string;
  readonly message_count: string;
  readonly answered_at: Date | null;
  readonly id: string;
  readonly author: NonNullable<ThreadRow['last_message']>['author'];
  readonly body: string;
  readonly created_at: Date;
}

/** The rows as the list shows them, in the order they came. */
export async function showThreads(ctx: ReadContext, threads: readonly ThreadRecord[]): Promise<ThreadRow[]> {
  if (threads.length === 0) return [];
  const { rows } = await sql<Said>`
    select distinct on (m.thread_id) m.thread_id, m.id, m.author, left(m.body, 2000) as body, m.created_at,
      count(*) over (partition by m.thread_id) as message_count,
      min(m.created_at) filter (where m.author = 'person') over (partition by m.thread_id) as answered_at
    from chat_messages m
    where m.org_id = ${ctx.orgId} and m.thread_id = any(${threads.map(({ id }) => id)}::uuid[])
    order by m.thread_id, m.created_at desc, m.id desc`.execute(ctx.trx);
  const anchors = threads.flatMap(({ anchor_kind: kind, anchor_id: id }) =>
    kind === null || id === null ? [] : [{ kind, id }],
  );
  const names = await anchorNames(ctx, anchors);
  const owner = (thread: ThreadRecord) => ({ by: thread.owner_id });
  const named = await actorsOf(ctx, threads.map(owner));
  return threads.map((thread): ThreadRow => {
    const said = rows.find(({ thread_id }) => thread_id === thread.id);
    return {
      id: thread.id,
      title: thread.title,
      agent: threadAgentOf(thread),
      product:
        thread.product_id === null
          ? null
          : { id: thread.product_id, key: thread.product_key ?? '', name: thread.product_name ?? '' },
      anchor: shownAnchor(thread, names),
      owner: named(owner(thread)),
      is_mine: isMine(ctx, thread),
      is_shared: thread.is_shared,
      opened_by_agent: thread.opened_by_agent,
      answered_at: thread.opened_by_agent ? (said?.answered_at?.toISOString() ?? null) : null,
      last_message:
        said === undefined
          ? null
          : {
              id: said.id,
              author: said.author,
              line: oneLine(takeOutsideOfText(said.body).value, 160),
              at: said.created_at.toISOString(),
            },
      message_count: Number(said?.message_count ?? 0),
      is_summarized: thread.summary !== null,
      created_at: thread.created_at.toISOString(),
      last_at: thread.last_at.toISOString(),
      archived_at: thread.archived_at?.toISOString() ?? null,
    };
  });
}

export const shownAnchor = (
  { anchor_kind, anchor_id }: Pick<ThreadRecord, 'anchor_kind' | 'anchor_id'>,
  names: ReadonlyMap<string, string>,
): ThreadRow['anchor'] =>
  anchor_kind === null || anchor_id === null
    ? null
    : {
        kind: anchor_kind as NonNullable<ThreadRow['anchor']>['kind'],
        id: anchor_id,
        name: names.get(`${anchor_kind}:${anchor_id}`) ?? null,
      };
