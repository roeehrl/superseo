/**
 * An agent that writes to a person. Only the Orchestrator and a supervisor do. They open a thread when they need
 * something, one for each thing they need, and a new need of the same thing joins it. Chapter 22 sections 2 and 3.
 */
import { refuse } from '@superseo/api-contract/ops';
import { sql } from 'kysely';
import type { WriteContext } from '../../context.ts';
import { mayNotApprove } from '../release/approvers.ts';
import { type FoundAgent, productAgent } from './agents.ts';
import type { Anchor } from './anchors.ts';

type Speaker = Extract<WriteContext['caller'], { kind: 'platform_agent' }>;

export interface AgentThread {
  readonly title: string;
  readonly subject: string;
  readonly body: string;
  readonly anchor: Anchor | null;
}

/** The agent that calls, when it is one that talks to people. */
async function speakerOf(ctx: WriteContext): Promise<{ caller: Speaker; agent: FoundAgent }> {
  const { caller } = ctx;
  if (
    caller.kind !== 'platform_agent' ||
    (caller.agentType !== 'orchestrator' && caller.agentType !== 'supervisor')
  ) {
    throw refuse.never({ text: 'Only the Orchestrator and a supervisor write to a person.' });
  }
  return { caller, agent: await productAgent(ctx, caller.productId) };
}

/** A subject names one open thread in the whole organization, and each supervisor has its own. */
export const storedSubject = (productId: string | null, subject: string): string =>
  productId === null ? subject : `${productId}/${subject}`;

/** The thread of a person that the run of this agent answers in. Its answer is written there when it ends. */
async function answersIn(ctx: WriteContext, runId: string): Promise<string | null> {
  const run = await ctx.trx
    .selectFrom('runs')
    .select(sql<string | null>`trigger_detail->>'thread_id'`.as('thread_id'))
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', runId)
    .executeTakeFirst();
  return run?.thread_id ?? null;
}

/**
 * Whom an agent turns to: the person who started its line of runs, while they can still answer. Else the first
 * member who may approve by the organization's rule, and an owner where nobody may.
 */
async function personFor(ctx: WriteContext, runId: string): Promise<string> {
  const { rows: people } = await sql<{ id: string; identity_id: string; role: string }>`
    select membership_id as id, identity_id, role from app.people_of_org()
    where state = 'active' and identity_state = 'active' and role <> 'viewer'
    order by joined_at, membership_id`.execute(ctx.trx);
  const { rows: line } = await sql<{ started_by: string | null }>`
    with recursive line as (
      select id, parent_run_id, started_by, 0 as up from runs where org_id = ${ctx.orgId} and id = ${runId}
      union all
      select r.id, r.parent_run_id, r.started_by, line.up + 1 from runs r
        join line on r.id = line.parent_run_id where r.org_id = ${ctx.orgId}
    )
    select started_by from line where started_by is not null order by up`.execute(ctx.trx);
  for (const { started_by } of line) {
    const starter = people.find(({ id }) => id === started_by);
    if (starter !== undefined) return starter.identity_id;
  }
  const noAccount = { account_id: null, mailbox_id: null };
  for (const person of people) {
    if ((await mayNotApprove(ctx.trx, ctx.orgId, person, noAccount)) === null) return person.identity_id;
  }
  const owner = people.find(({ role }) => role === 'owner');
  if (owner === undefined) throw refuse.notFound('person who could answer');
  return owner.identity_id;
}

/** The policies keep an agent out of a private thread. The database's own function writes this and nothing else. */
async function say(
  ctx: WriteContext,
  threadId: string,
  { body, anchor, once }: { readonly body: string; readonly anchor: Anchor | null; readonly once: boolean },
): Promise<{ readonly id: string; readonly became: 'said' | 'repeated' | 'archived' | 'gone' }> {
  const id = ctx.ids.next();
  const refs = JSON.stringify(anchor === null ? [] : [{ kind: anchor.kind, id: anchor.id }]);
  const { rows } = await sql<{ became: 'said' | 'repeated' | 'archived' | 'gone' }>`
    select app.say_in_agent_thread(${id}, ${threadId}, ${body}, ${refs}::jsonb, ${once}) as became`.execute(
    ctx.trx,
  );
  return { id, became: rows[0]?.became ?? 'gone' };
}

/** What a supervisor asked has reached a person, so the Orchestrator is not asked it again. */
async function closeEscalation(ctx: WriteContext, asked: AgentThread): Promise<void> {
  if (asked.anchor === null) return;
  await ctx.trx
    .updateTable('agent_directives')
    .set({ replaced_at: ctx.now })
    .where('org_id', '=', ctx.orgId)
    .where('kind', '=', 'escalation')
    .where('replaced_at', 'is', null)
    .where(
      sql<boolean>`(${asked.subject} = 'escalation.' || id::text or (payload->>'subject' = ${asked.subject}
        and ${asked.anchor.kind} = 'product' and product_id = ${asked.anchor.id}))`,
    )
    .execute();
}

interface Opened extends Pick<AgentThread, 'title' | 'anchor'> {
  readonly thread_id: string;
  readonly message_id: string | null;
  readonly joined: boolean;
}

/** What a thread that an agent opened is called and what it is about, for that agent alone. */
async function asOpened(ctx: WriteContext, threadId: string): Promise<Pick<AgentThread, 'title' | 'anchor'>> {
  const { rows } = await sql<{ title: string; anchor_kind: Anchor['kind'] | null; anchor_id: string | null }>`
    select * from app.agent_thread_about(${threadId})`.execute(ctx.trx);
  const [row] = rows;
  if (row === undefined) throw refuse.state('in use by another agent', 'Choose another subject.');
  const { title, anchor_kind: kind, anchor_id: id } = row;
  return { title, anchor: kind === null || id === null ? null : { kind, id } };
}

/** The subject under which a supervisor tells of a manual action that a search engine shows. Chapter 09 section 9. */
const manualAction = 'search.manual_action';

/** What the notice is made from. A manual action is more than a question: work has stopped. */
async function tellPerson(
  ctx: WriteContext,
  asked: AgentThread,
  { thread_id, owner_identity_id }: { readonly thread_id: string; readonly owner_identity_id: string },
  productId: string | null,
): Promise<void> {
  const isAction = asked.subject === manualAction && productId !== null;
  await ctx.emit({
    name: 'chat.question_asked',
    record: { kind: 'chat_thread', id: thread_id },
    product_id: productId,
    params: { owner_identity_id, ...(isAction ? { told_by: 'search.manual_action' } : {}) },
  });
  if (!isAction) return;
  await ctx.emit({
    name: 'search.manual_action',
    record: { kind: 'product', id: productId },
    product_id: productId,
    params: { thread_id },
  });
}

/** Opens the thread, or joins the one that is open on the subject. */
export async function openAsAgent(ctx: WriteContext, asked: AgentThread): Promise<Opened> {
  const { caller, agent } = await speakerOf(ctx);
  const subject = storedSubject(agent.product_id, asked.subject);
  await sql`select pg_advisory_xact_lock(hashtextextended(${`${ctx.orgId}/chat/${subject}`}, 0))`.execute(
    ctx.trx,
  );
  if (agent.kind === 'orchestrator') await closeEscalation(ctx, asked);
  const { rows } = await sql<{ thread_id: string; owner_identity_id: string }>`
    select thread_id, owner_identity_id from app.open_thread_on(${subject})`.execute(ctx.trx);
  const [held] = rows;
  const open = held?.thread_id;
  const { body, anchor } = asked;

  if (held !== undefined && open !== undefined) {
    const about = await asOpened(ctx, open);
    // Its answer is written there when its run ends.
    if ((await answersIn(ctx, caller.runId)) === open) {
      return { ...about, thread_id: open, message_id: null, joined: true };
    }
    // Asked again in the same words, with no answer in between: the person has read it once.
    const { id, became } = await say(ctx, open, { body, anchor, once: true });
    if (became !== 'said' && became !== 'repeated') {
      throw refuse.state('in use by another agent', 'Choose another subject.');
    }
    if (became === 'said') await tellPerson(ctx, asked, held, agent.product_id);
    return { ...about, thread_id: open, message_id: became === 'said' ? id : null, joined: true };
  }

  const threadId = ctx.ids.next();
  const ownerId = await personFor(ctx, caller.runId);
  const made = await sql<{ opened: boolean }>`
    select app.open_agent_thread(${threadId}, ${agent.id}, ${ownerId}, ${subject}, ${asked.title},
      ${anchor?.kind ?? null}, ${anchor?.id ?? null}) as opened`.execute(ctx.trx);
  const { id, became } = await say(ctx, threadId, { body, anchor, once: false });
  if (made.rows[0]?.opened !== true || became !== 'said') {
    throw new Error('The database opened no thread for an agent that may open one');
  }
  await tellPerson(ctx, asked, { thread_id: threadId, owner_identity_id: ownerId }, agent.product_id);
  return { title: asked.title, anchor, thread_id: threadId, message_id: id, joined: false };
}

/** Writes one message into a thread that is held with the agent that calls. No run answers it. */
export async function sayAsAgent(
  ctx: WriteContext,
  threadId: string,
  body: string,
): Promise<{ readonly message_id: string; readonly run_id: string }> {
  const { caller } = await speakerOf(ctx);
  if ((await answersIn(ctx, caller.runId)) === threadId) {
    throw refuse.state('the chat you answer in', 'Your answer is written there when your run ends.');
  }
  const { id, became } = await say(ctx, threadId, { body, anchor: null, once: false });
  if (became === 'archived') {
    throw refuse.state('archived', 'Open a new thread on what you need.', 'chat.thread_open');
  }
  if (became !== 'said') throw refuse.notFound('chat');
  return { message_id: id, run_id: caller.runId };
}
