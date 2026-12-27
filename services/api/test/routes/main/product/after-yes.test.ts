/**
 * A product that an agent registered while its reading waited for a yes: what the yes starts. The line
 * `approval.give` belongs to another group, so the test has one that does what the design says of it: it
 * decides, and runs what was approved in the same transaction as the person who gave it.
 */

import { codonic, createTestApp, type TestApp } from '@superseo/api/testing';
import { operation } from '@superseo/api-contract/ops';
import { json } from '@superseo/db';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { z } from 'zod';
import { groupLoaders } from '../../../../src/compose.ts';
import type { WriteContext } from '../../../../src/context.ts';
import type { AnyHandler } from '../../../../src/declare.ts';
import { deskOf, giveApproval } from '../../../../src/domain/release/index.ts';
import type { GroupLoaders } from '../../../../src/pipeline/routes.ts';
import { group } from '../../../pipeline/lines.ts';

const yes = z.strictObject({ approval_id: z.uuid(), fingerprint: z.string() });
const approval = group('main', 'approval', {
  'approval.give': [
    operation({ input: yes, output: z.strictObject({ ran: z.string() }) }),
    {
      would: () => ({ what: 'It runs.' }),
      async run(ctx: WriteContext, input: z.output<typeof yes>) {
        const row = await giveApproval(deskOf(ctx), input);
        const { operation: ran } = await ctx.runApproved(row.id);
        ctx.record({ kind: 'approval', id: row.id });
        return { ran };
      },
    } as AnyHandler,
  ],
});

let app: TestApp;
const org_id = codonic.id;
beforeAll(async () => {
  app = await createTestApp({
    async loaders(server): Promise<GroupLoaders> {
      const real = await groupLoaders(server);
      return server === 'admin' ? real : { ...real, approval: async () => ({ default: approval }) };
    },
  });
});
afterAll(() => app.close());

const inOrg = { kind: 'job', app: 'app' } as const;

test('the reading starts with the yes, and says no more that it waits', async () => {
  const wait = { value: 'wait', set_by: null, set_at: app.clock.now().toISOString() };
  await app.owner.transaction(inOrg, (trx) =>
    trx
      .updateTable('org_settings')
      .set({ autonomy: json({ research_and_drafts: wait }) as never })
      .where('org_id', '=', org_id)
      .execute(),
  );
  const { product_id } = await app.agent.operate.ok('product.register', {
    name: 'Agreed',
    links: ['https://asked.example'],
  });
  expect(await app.find('products', product_id)).toMatchObject({
    state: 'registered',
    state_reason: 'Reading its sources waits for a yes.',
  });
  const request = await app.owner.transaction(inOrg, (trx) =>
    trx
      .selectFrom('approvals')
      .select(['id', 'payload_hash'])
      .where('product_id', '=', product_id)
      .executeTakeFirstOrThrow(),
  );
  const given = { approval_id: request.id, fingerprint: request.payload_hash };
  expect(await app.as.owner.ok('approval.give', given as never)).toEqual({ ran: 'product.learn' });

  expect(await app.find('products', product_id)).toMatchObject({ state: 'learning', state_reason: null });
  const { learner_run } = await app.as.viewer.ok('product.get', { product_id });
  if (learner_run === null) throw new Error('No Learner runs');
  expect(await app.find('runs', learner_run.id)).toMatchObject({ agent_type: 'learner', state: 'queued' });
  const stored = await app.owner.transaction(inOrg, (trx) =>
    trx.selectFrom('run_content').select('content').where('run_id', '=', learner_run.id).execute(),
  );
  // Every source: the call that was approved named none.
  expect(stored).toMatchObject([{ content: { request: { brief: { source_ids: [] } } } }]);
  expect(app.fakes.jobs.of('run.step')).toHaveLength(1);
});
