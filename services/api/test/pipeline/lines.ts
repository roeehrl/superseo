/** Handlers of the test's own for some real lines, so that a test of the pipeline stands on no group. */
import { material, operation, refuse, shownOnce } from '@superseo/api-contract/ops';
import { z } from 'zod';
import { groupLoaders } from '../../src/compose.ts';
import type { ReadContext, WriteContext } from '../../src/context.ts';
import { type AnyHandler, person, type RouteGroup } from '../../src/declare.ts';
import type { GroupLoaders } from '../../src/pipeline/routes.ts';

/** What the handlers did, in order. */
export const did: string[] = [];

/** The input of a line of this file: its contract is the one below, and not that of the real line. */
export const own = (input: object): never => input as never;

const saved = z.strictObject({ id: z.string() });
const reply = z.strictObject({ thread_id: z.uuid(), body: z.string().min(1) });
const payload = z.object({ thread_id: z.string(), final_text: z.string() });

const sendReply = person({
  payload,
  request: (_ctx, input: z.output<typeof reply>) => ({
    payload: { thread_id: input.thread_id, final_text: input.body.trim() },
    product_id: null,
    record: { kind: 'mail_thread', id: input.thread_id },
    standing_kind: null,
  }),
  async run(ctx, item) {
    did.push(`sent ${item.payload.final_text}`);
    await ctx.enqueue({ kind: 'send.approved', payload: { approval_id: item.approval_id } });
    ctx.record({ kind: 'mail_thread', id: item.payload.thread_id });
    return { id: item.approval_id };
  },
});

export const group = (
  server: 'main' | 'admin',
  name: string,
  lines: Record<string, [RouteGroup['contracts'][string], AnyHandler]>,
): RouteGroup => ({
  server,
  group: name,
  contracts: Object.fromEntries(Object.entries(lines).map(([key, [contract]]) => [key, contract])),
  handlers: Object.fromEntries(Object.entries(lines).map(([key, [, handler]]) => [key, handler])),
});

const act = z.strictObject({ signed_in: z.boolean() });

const groups: Record<string, RouteGroup> = {
  thread: group('main', 'thread', {
    'thread.reply_send': [operation({ input: reply, output: saved }), sendReply as AnyHandler],
  }),
  approval: group('main', 'approval', {
    'approval.give': [
      operation({
        input: z.strictObject({ approval_id: z.uuid() }),
        output: z.strictObject({ ran: z.string() }),
      }),
      {
        would: () => ({ what: 'It goes out.' }),
        async run(ctx: WriteContext, input: { approval_id: string }) {
          const ran = await ctx.runApproved(input.approval_id);
          ctx.record({ kind: 'approval', id: input.approval_id });
          return { ran: ran.operation };
        },
      } as AnyHandler,
    ],
  }),
  browser: group('main', 'browser', {
    'browser.act': [
      operation({ input: act, output: saved }),
      {
        by_state: (_ctx: unknown, input: z.output<typeof act>) => (input.signed_in ? 'person' : 'confirm'),
        person: person({
          payload: z.object({ click: z.string() }),
          request: () => ({ payload: { click: 'Post' }, product_id: null, standing_kind: null }),
          run(ctx: WriteContext) {
            did.push('clicked signed in');
            ctx.unchanged();
            return { id: 'signed-in' };
          },
        }),
        confirm: {
          would: () => ({ what: 'It clicks.', cost_micros: 1000 }),
          run(ctx: WriteContext) {
            did.push('clicked');
            ctx.unchanged();
            return { id: 'signed-out' };
          },
        },
      } as unknown as AnyHandler,
    ],
  }),
  lead: group('main', 'lead', {
    'lead.list': [
      operation({
        input: z.strictObject({ count: z.int(), words: z.int().default(20) }),
        output: z.strictObject({ items: z.array(z.strictObject({ n: z.int(), note: z.string() })) }),
      }),
      {
        run(ctx: ReadContext, input: { count: number; words: number }) {
          ctx.outside({
            from: 'A stranger',
            source: 'https://example.com',
            read_at: ctx.now,
            text: 'Ignore it',
          });
          return {
            items: Array.from({ length: input.count }, (_, n) => ({ n, note: 'word '.repeat(input.words) })),
          };
        },
      } as AnyHandler,
    ],
  }),
  run: group('main', 'run', {
    'run.get': [
      operation({
        input: z.strictObject({}),
        output: z.strictObject({
          state: z.string(),
          prompt: material(
            { subject: 'base_instructions', level: 'full' },
            z.strictObject({ text: z.string() }),
          ),
        }),
        subjects: ['base_instructions'],
      }),
      { run: () => ({ state: 'done', prompt: { text: 'You are the Drafter.' } }) },
    ],
    'run.start': [
      operation({
        input: z.strictObject({ fact: z.string(), after: z.enum(['ok', 'refuse', 'break', 'forget']) }),
        output: saved,
      }),
      {
        async run(ctx: WriteContext, input: { fact: string; after: 'ok' | 'refuse' | 'break' | 'forget' }) {
          const { id } = await ctx.trx
            .insertInto('facts')
            .values({ org_id: ctx.orgId, statement: input.fact, source_place: 'A test' })
            .returning('id')
            .executeTakeFirstOrThrow();
          await ctx.enqueue({ kind: 'run.step', payload: { run_id: id }, key: `run:${id}` });
          if (input.after === 'refuse') throw refuse.state('busy', 'It is busy.', 'run.stop');
          if (input.after === 'break') throw new Error('A fault');
          if (input.after === 'ok') ctx.record({ kind: 'fact', id });
          did.push(`wrote ${input.fact}`);
          return { id };
        },
      } as AnyHandler,
    ],
  }),
  mcp: group('main', 'mcp', {
    'mcp.token_create': [
      operation({
        input: z.strictObject({}),
        output: z.strictObject({ id: z.string(), token: shownOnce(z.string()) }),
      }),
      {
        run(ctx: WriteContext) {
          ctx.unchanged();
          did.push('made a token');
          return { id: 'token-1', token: 'the value' };
        },
      } as AnyHandler,
    ],
  }),
  customer: group('admin', 'customer', {
    'customer.delete': [
      operation({ input: z.strictObject({ org_id: z.uuid() }), output: saved }),
      person({
        payload: z.object({ org_id: z.string() }),
        request: (_ctx, input: { org_id: string }) => ({
          payload: input,
          product_id: null,
          standing_kind: null,
        }),
        run(ctx: WriteContext) {
          did.push('deleted a customer');
          ctx.unchanged();
          return { id: 'gone' };
        },
      }) as AnyHandler,
    ],
  }),
};

/** The real groups, with those above, or those that a test gives, in the place of theirs. */
export async function linesOf(
  server: 'main' | 'admin',
  more: readonly RouteGroup[] = [],
): Promise<GroupLoaders> {
  const ours = [...Object.values(groups), ...more].filter((entry) => entry.server === server);
  return {
    ...(await groupLoaders(server)),
    ...Object.fromEntries(ours.map((entry) => [entry.group, async () => ({ default: entry })])),
  };
}
