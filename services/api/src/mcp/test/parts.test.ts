/** A change whose answer comes in parts, through the real pipeline: the second part is no second act. */
import { operation } from '@superseo/api-contract/ops';
import { createTestIds } from '@superseo/testing';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { z } from 'zod';
import { groupLoaders } from '../../compose.ts';
import type { WriteContext } from '../../context.ts';
import type { AnyHandler, RouteGroup } from '../../declare.ts';
import { type Agent, createMcpTest, type McpTest } from './app.ts';

const loose = z.looseObject({});
const line = (handler: unknown) => ({
  contract: operation({ input: loose, output: loose }),
  handler: handler as AnyHandler,
});
const group = (name: string, lines: Record<string, ReturnType<typeof line>>): RouteGroup => ({
  server: 'main',
  group: name,
  contracts: Object.fromEntries(Object.entries(lines).map(([key, { contract }]) => [key, contract])),
  handlers: Object.fromEntries(Object.entries(lines).map(([key, { handler }]) => [key, handler])),
});

const ids = createTestIds(5);
const thread = ids.next();
const run = ids.next();
const sent: string[] = [];
const long = Array.from({ length: 12 }, (_, n) => ({
  author: 'agent',
  run_id: run,
  body: `${n} ${'word '.repeat(80)}`,
}));
const groups = [
  group('chat', {
    'chat.send': line({
      async run(ctx: WriteContext, input: { thread_id: string; body: string }) {
        sent.push(input.body);
        await ctx.trx
          .insertInto('facts')
          .values({ org_id: ctx.orgId, statement: input.body, source_place: 'A test' })
          .execute();
        ctx.unchanged();
        return { run_id: run, messages: long };
      },
    }),
    'chat.thread_get': line({ run: () => ({ messages: long }) }),
  }),
  group('run', { 'run.get': line({ run: () => ({ id: run, state: 'done' }) }) }),
];

let mcp: McpTest;
let dana: Agent;
beforeAll(async () => {
  mcp = await createMcpTest({
    loaders: async (server) => ({
      ...(await groupLoaders(server)),
      ...(server === 'admin'
        ? {}
        : Object.fromEntries(groups.map((entry) => [entry.group, async () => ({ default: entry })]))),
    }),
  });
  dana = mcp.agent();
});
afterAll(() => mcp.close());
beforeEach(() => {
  sent.length = 0;
});

const rows = async (statement: string) =>
  (
    await mcp.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.selectFrom('facts').select('id').where('statement', '=', statement).execute(),
    )
  ).length;

test.each([
  ['write', { operation: 'chat.send', input: { thread_id: thread, body: 'By its name' } }, 'By its name'],
  ['ask', { thread_id: thread, message: 'By the tool' }, 'By the tool'],
])('superseo_%s: part 2 leaves one row and one message', async (tool, input, words) => {
  const call = { ...input, characters: 2000 };
  const first = await dana.use(tool, call);
  expect(first.answer.part.n).toBe(1);
  expect(first.answer.replayed).toBeUndefined();
  const { idempotency_key } = first.answer;
  expect(first.answer.part.narrow).toContain(idempotency_key);

  const without = await dana.use(tool, { ...call, part: 2 });
  expect(without.answer.refusal).toMatchObject({ reason: 'invalid', field: 'idempotency_key' });
  const second = await dana.use(tool, { ...call, part: 2, idempotency_key });
  expect(second.answer).toMatchObject({ status: 'ok', replayed: true, part: { n: 2 } });
  expect([sent, await rows(words)]).toEqual([[words], 1]);
});
