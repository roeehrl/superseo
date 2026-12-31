/** Opening a thread and writing in it. Chapter 05 section 5, chapter 20 section 3, chapter 22 sections 2 and 3. */
import { startChat } from '@superseo/agents';
import { refuse } from '@superseo/api-contract/ops';
import contracts, { anchorKinds, type threadOpenInputSchema } from '@superseo/api-contract/ops/main/chat';
import type { z } from 'zod';
import type { WriteContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import {
  type Anchor,
  anchorNames,
  closedBy,
  type FoundAgent,
  findAgent,
  findAnchor,
  findThread,
  holdOwnThread,
  labelOf,
  oneLine,
  openAsAgent,
  productAgent,
  recordNameOf,
  sayAsAgent,
  shownAnchor,
  threadAgentOf,
} from '../../../domain/conversations/index.ts';
import { runDeps, startedBy } from '../../../domain/runs/index.ts';

type OpenInput = z.output<typeof threadOpenInputSchema>;

const titleLength = 80;

function anchorOf({ anchor, anchor_kind: given, anchor_id: id }: OpenInput): Anchor | null {
  const kind = anchorKinds.find((known) => known === given);
  if (given !== undefined && kind === undefined) {
    throw refuse.invalid('anchor_kind', `A thread is about one of these: ${anchorKinds.join(', ')}.`);
  }
  if ((kind === undefined) !== (id === undefined)) {
    throw refuse.invalid('anchor_id', 'Name a record by its kind and its id.');
  }
  if (kind === undefined || id === undefined) return anchor ?? null;
  if (anchor !== undefined && (anchor.kind !== kind || anchor.id !== id)) {
    throw refuse.invalid('anchor', 'A thread is about one record. Name it once.');
  }
  return { kind, id };
}

interface Target {
  readonly agent_id: string | null;
  readonly agent_type: string;
  readonly product_id: string | null;
  readonly anchor: Anchor | null;
}

const rowTarget = (agent: FoundAgent, productId: string | null, anchor: Anchor | null): Target => ({
  agent_id: agent.id,
  agent_type: agent.kind === 'custom' ? 'custom' : agent.agent_type,
  product_id: agent.kind === 'custom' ? productId : agent.product_id,
  anchor,
});

/** With whom a person wants to talk, about which product and which record. */
async function targetOf(ctx: WriteContext, input: OpenInput): Promise<Target> {
  let anchor = anchorOf(input);
  const about = anchor === null ? null : (await findAnchor(ctx, anchor)).product_id;
  if (input.product_id !== undefined && about !== null && about !== input.product_id) {
    throw refuse.invalid('product_id', 'The record belongs to another product. Leave the product out.');
  }
  if (input.product_id !== undefined) await findAnchor(ctx, { kind: 'product', id: input.product_id });
  const productId = input.product_id ?? about;

  const named = input.agent_id === undefined ? null : await findAgent(ctx, input.agent_id);
  if (named !== null && input.agent_type !== undefined) {
    if (rowTarget(named, null, null).agent_type !== input.agent_type) {
      throw refuse.invalid('agent_type', 'The agent is of another type. Name the agent alone.');
    }
  }
  const type = input.agent_type ?? (productId === null ? 'orchestrator' : 'supervisor');
  if (named === null && type === 'custom') {
    throw refuse.invalid('agent_id', 'Name the subagent type of your own by its id.');
  }
  if (named === null && type !== 'orchestrator' && productId === null) {
    throw refuse.invalid('product_id', 'This agent works for one product. Name the product.');
  }

  if (named?.kind === 'orchestrator' || (named === null && type === 'orchestrator')) {
    // The Orchestrator has no product of its own: a product that is named is what the talk is about.
    if (anchor === null && productId !== null) anchor = { kind: 'product', id: productId };
    return rowTarget(named ?? (await productAgent(ctx, null)), null, anchor);
  }
  if (named?.kind === 'supervisor') {
    if (productId !== null && productId !== named.product_id) {
      throw refuse.invalid('agent_id', 'This supervisor works for another product.');
    }
    needLive(named);
    return rowTarget(named, null, anchor);
  }
  if (named?.kind === 'custom') {
    if (named.removed_at !== null) throw refuse.state('removed', 'It starts no run any more.');
    if (productId === null) throw refuse.invalid('product_id', 'It works for one product. Name the product.');
    needLive(await productAgent(ctx, productId));
    return rowTarget(named, productId, anchor);
  }
  const supervisor = await productAgent(ctx, productId);
  needLive(supervisor);
  return type === 'supervisor'
    ? rowTarget(supervisor, null, anchor)
    : { agent_id: null, agent_type: type, product_id: productId, anchor };
}

const needLive = ({ product_state }: FoundAgent): void => {
  if (product_state === 'archived') throw refuse.state('archived', 'No agent works for this product.');
};

async function openAsPerson(ctx: WriteContext, input: OpenInput): Promise<string> {
  const { identity_id: owner, login_id: login } = ctx.who;
  if (owner === null) throw refuse.never({ text: 'A chat belongs to a person. Only a person opens one.' });
  for (const field of ['subject', 'body'] as const) {
    if (input[field] !== undefined) {
      throw refuse.invalid(field, 'Leave it out, and write the first message with `chat.send`.');
    }
  }
  const target = await targetOf(ctx, input);
  const { anchor } = target;
  const known =
    anchor === null ? undefined : (await anchorNames(ctx, [anchor])).get(`${anchor.kind}:${anchor.id}`);
  const { id } = await ctx.trx
    .insertInto('chat_threads')
    .values({
      id: ctx.ids.next(),
      org_id: ctx.orgId,
      owner_identity_id: owner,
      agent_id: target.agent_id,
      agent_type: target.agent_type,
      product_id: target.product_id,
      anchor_kind: anchor?.kind ?? null,
      anchor_id: anchor?.id ?? null,
      title: input.title ?? oneLine(known ?? '', titleLength),
      opened_via_login_id: login,
      created_at: ctx.now,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return id;
}

export default mainPart(contracts, {
  'chat.thread_open': {
    async run(ctx, input) {
      if (ctx.caller.kind !== 'platform_agent') {
        const threadId = await openAsPerson(ctx, input);
        const thread = await findThread(ctx, threadId);
        const agent = threadAgentOf(thread);
        ctx.record({
          kind: 'chat_thread',
          id: threadId,
          name: recordNameOf(agent.name),
          product_id: thread.product_id,
        });
        const { anchor_kind: kind, anchor_id: id } = thread;
        const names = await anchorNames(ctx, kind === null || id === null ? [] : [{ kind, id }]);
        return {
          thread_id: threadId,
          title: thread.title,
          agent,
          product_id: thread.product_id,
          anchor: shownAnchor(thread, names),
          joined: false,
          message_id: null,
        };
      }

      const { subject, body } = input;
      if (subject === undefined) {
        throw refuse.invalid('subject', 'Say in one word what you need. There is one open thread for each.');
      }
      if (body === undefined) throw refuse.invalid('body', 'Say what you need and what happens without it.');
      const agent = await productAgent(ctx, ctx.caller.productId);
      if (input.agent_type !== undefined && input.agent_type !== agent.kind) {
        throw refuse.invalid('agent_type', 'You open a thread with yourself. Leave this out.');
      }
      if (input.agent_id !== undefined && input.agent_id !== agent.id) {
        throw refuse.invalid('agent_id', 'You open a thread with yourself. Leave this out.');
      }
      let anchor = anchorOf(input);
      if (anchor !== null) {
        const { product_id: about } = await findAnchor(ctx, anchor);
        if (input.product_id !== undefined && about !== null && about !== input.product_id) {
          throw refuse.invalid('product_id', 'The record belongs to another product. Leave the product out.');
        }
      } else if (input.product_id !== undefined) {
        anchor = { kind: 'product', id: input.product_id };
        await findAnchor(ctx, anchor);
      }
      const title = input.title ?? oneLine(body, titleLength);
      const opened = await openAsAgent(ctx, { title, subject, body, anchor });
      // A thread that was joined keeps its own title and its own record.
      const names = await anchorNames(ctx, opened.anchor === null ? [] : [opened.anchor]);
      const shown = {
        id: agent.id,
        type: agent.kind as 'orchestrator' | 'supervisor',
        name: labelOf(agent),
      };
      if (opened.joined && opened.message_id === null) ctx.unchanged();
      else {
        ctx.record({
          kind: 'chat_thread',
          id: opened.thread_id,
          name: recordNameOf(shown.name),
          product_id: agent.product_id,
        });
        ctx.audit({ details: { joined: opened.joined } });
      }
      return {
        ...opened,
        agent: shown,
        product_id: agent.product_id,
        anchor: shownAnchor(
          { anchor_kind: opened.anchor?.kind ?? null, anchor_id: opened.anchor?.id ?? null },
          names,
        ),
      };
    },
  },

  'chat.send': {
    async run(ctx, { thread_id: threadId, body, context }) {
      const sent_at = ctx.now.toISOString();
      if (ctx.caller.kind === 'platform_agent') {
        const said = await sayAsAgent(ctx, threadId, body);
        const agent = await productAgent(ctx, ctx.caller.productId);
        ctx.record({
          kind: 'chat_thread',
          id: threadId,
          name: recordNameOf(labelOf(agent)),
          product_id: agent.product_id,
        });
        return { thread_id: threadId, ...said, sent_at };
      }

      const thread = await holdOwnThread(ctx, threadId);
      const closed = closedBy(thread);
      if (closed === 'thread') throw refuse.state('archived', 'Open a new chat.', 'chat.thread_open');
      if (closed === 'product') {
        throw refuse.state('archived', 'No agent works for this product.', 'product.restore');
      }
      const { id: messageId } = await ctx.trx
        .insertInto('chat_messages')
        .values({
          id: ctx.ids.next(),
          org_id: ctx.orgId,
          thread_id: threadId,
          owner_identity_id: thread.owner_identity_id,
          is_shared: thread.is_shared,
          author: 'person',
          sent_by: ctx.who.membership_id,
          sent_via_login_id: ctx.who.login_id,
          body,
          created_at: ctx.now,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      const { runId } = await startChat(ctx.port, await runDeps(ctx), {
        orgId: ctx.orgId,
        threadId,
        messageId,
        startedBy: startedBy(ctx),
        traceContext: ctx.traceContext ?? null,
        ...(context === undefined ? {} : { context }),
      });
      // The run is written on the message it answers, so that the page and `superseo_wait` find the answer.
      await ctx.trx
        .updateTable('chat_messages')
        .set({ run_id: runId })
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', messageId)
        .execute();
      await ctx.trx
        .updateTable('chat_threads')
        .set({
          last_message_at: ctx.now,
          ...(thread.title === '' ? { title: oneLine(body, titleLength) } : {}),
        })
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', threadId)
        .execute();
      ctx.record({
        kind: 'chat_thread',
        id: threadId,
        name: recordNameOf(threadAgentOf(thread).name),
        product_id: thread.product_id,
      });
      ctx.audit({ details: { message_id: messageId, run_id: runId } });
      return { thread_id: threadId, message_id: messageId, run_id: runId, sent_at };
    },
  },
});
