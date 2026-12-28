/** A database with the seed of this package, one organization with a product and a run, and both providers. */
import type { ModelTaskKey } from '@superseo/api-contract/manifest/model-tasks';
import { randomIds } from '@superseo/api-contract/primitives';
import { createTestDatabase, type TestDatabase } from '@superseo/db/testing';
import { type Build, createBuild } from '@superseo/testing/builders/build';
import { buildProduct } from '@superseo/testing/builders/product';
import { buildOrganization } from '@superseo/testing/builders/tenancy';
import { createTestClock, type TestClock } from '@superseo/testing/clock';
import { createFakeModelProvider, type FakeModelProvider } from '@superseo/testing/fakes/model-provider';
import type { BudgetCrossing } from '../src/budget.ts';
import type { ModelCall } from '../src/call.ts';
import { type Alert, createModelLayer, type LayerDeps, type ModelLayer } from '../src/layer.ts';
import type { ModelProvider } from '../src/provider.ts';
import seed from '../src/seed.ts';
import type { ShadowJob } from '../src/shadow-sample.ts';

export interface Setting {
  test: TestDatabase;
  clock: TestClock;
  build: Build;
  orgId: string;
  productId: string;
  anthropic: FakeModelProvider;
  gemini: FakeModelProvider;
  layer: ModelLayer;
  crossings: BudgetCrossing[];
  alerts: Alert[];
  jobs: ShadowJob[];
  run(more?: { budget_micros?: number; agent_id?: string }): Promise<string>;
  call(task: ModelTaskKey, more?: Partial<ModelCall>): ModelCall;
  /** The ledger, the oldest call first. */
  ledger(): Promise<LedgerLine[]>;
  layerWith(more: Partial<LayerDeps>): ModelLayer;
}
export interface LedgerLine {
  id: string;
  org_id: string | null;
  task: string;
  provider: string;
  model: string;
  outcome: string;
  attempt: number;
  cost_micros: number;
  route_kind: string | null;
  route_reason: string | null;
  is_shadow: boolean;
  is_batch: boolean;
  input_tokens: number;
}

export const owner = { kind: 'job', app: 'admin' } as const;

export async function createSetting(): Promise<Setting> {
  const clock = createTestClock();
  const test = await createTestDatabase({ clock });
  const build = createBuild(test.owner, clock);
  await test.owner.transaction(owner, seed);
  const org = await buildOrganization(build);
  const product = await buildProduct(build, { org_id: org.id });
  const anthropic = createFakeModelProvider({ id: 'anthropic', clock });
  const gemini = createFakeModelProvider({ id: 'gemini', clock });
  const crossings: BudgetCrossing[] = [];
  const alerts: Alert[] = [];
  const jobs: ShadowJob[] = [];
  // The fake declares its shapes by itself. This line is what holds them to the interface.
  const providers: ModelProvider[] = [anthropic, gemini];
  const layerWith = (more: Partial<LayerDeps>) =>
    createModelLayer({
      database: test.api,
      platform: test.admin,
      providers,
      clock,
      ids: randomIds,
      hooks: {
        budgetCrossed: async (_trx, crossing) => void crossings.push(crossing),
        alert: (alert) => void alerts.push(alert),
        queueShadow: async (_trx, job) => void jobs.push(job),
      },
      ...more,
    });
  return {
    test,
    clock,
    build,
    orgId: org.id,
    productId: product.id,
    anthropic,
    gemini,
    layer: layerWith({}),
    layerWith,
    crossings,
    alerts,
    jobs,
    async run(more = {}) {
      const run = await build.row('runs', {
        org_id: org.id,
        product_id: product.id,
        agent_type: 'drafter',
        trigger: 'schedule',
        budget_micros: 10_000_000,
        max_steps: 10,
        ...more,
      });
      return run.id;
    },
    call: (task, more = {}) => ({
      task,
      orgId: org.id,
      system: [{ text: 'You sort replies' }],
      messages: [{ role: 'user', parts: [{ type: 'text', text: 'Is this good?' }] }],
      ...more,
    }),
    ledger: () =>
      test.owner.transaction(owner, (trx) =>
        trx
          .selectFrom('model_calls')
          .select([
            'id',
            'org_id',
            'task',
            'provider',
            'model',
            'outcome',
            'attempt',
            'cost_micros',
            'route_kind',
            'route_reason',
            'is_shadow',
            'is_batch',
            'input_tokens',
          ])
          .orderBy('created_at')
          .orderBy('attempt')
          .execute(),
      ),
  };
}

/** Lets a call that waits on the clock go on, without a wait of real time. */
export async function advanceUntil<T>(clock: TestClock, work: Promise<T>, stepMs = 500): Promise<T> {
  let done = false;
  const settled = work.finally(() => {
    done = true;
  });
  settled.catch(() => {});
  while (!done) {
    await new Promise((resolve) => setImmediate(resolve));
    if (!done && clock.waiting > 0) await clock.advance(stepMs);
  }
  return settled;
}
