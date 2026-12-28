/**
 * How a job kind joins the worker, without a shared file: src/jobs/<kind>.ts, with one default export.
 *
 *   export default defineJob({
 *     kind: 'mail.sync',
 *     payload: z.object({ org_id: z.uuid(), mailbox_id: z.uuid() }),
 *     async run(ctx, { mailbox_id }) { ... },
 *   });
 *
 * Then `pnpm --filter @superseo/worker generate` takes it off the list of what is unbuilt. The runner has
 * parsed the payload, looked at the kill switches and set the tries before `run` is called (src/runner.ts).
 */
import type { JobKind } from '@superseo/api-contract/manifest/jobs';
import type { Trx } from '@superseo/db';
import type { z } from 'zod';
import type { EventConsumer } from './api.ts';
import type { JobContext, Services } from './context.ts';
import type { Holds } from './gate.ts';
import type { RetryRule } from './retry.ts';

/** The work waits until `at`, and this try does not count. The same job is queued again with the same key. */
export interface Later {
  readonly later: Date;
  readonly because: string;
}
export const later = (at: Date, because: string): Later => ({ later: at, because });

export interface JobDefinition<Payload = never> {
  readonly kind: JobKind;
  readonly payload: z.ZodType<Payload>;
  /** Which switches hold it before it starts. Left out: what its kind says (`holdsOf` in src/gate.ts). */
  readonly holds?: Holds;
  /** Left out: what its kind says (`retryOf` in src/retry.ts). */
  readonly retry?: RetryRule;
  /**
   * The payloads of its next scheduled run in one organization, in place of the target in
   * src/schedule/table.ts.
   */
  readonly targets?: (
    trx: Trx,
    when: { now: Date; orgId: string },
  ) => Promise<readonly Record<string, unknown>[]>;
  run(ctx: JobContext, payload: Payload): Promise<Later | undefined>;
  /** After the last try failed: what the record says from now on. Its own failure is logged, and no more. */
  gaveUp?(ctx: JobContext, payload: Payload, error: unknown): Promise<void>;
}

/** A definition whose payload is known to itself alone. */
export type AnyJob = JobDefinition<never>;

export const defineJob = <Payload>(definition: JobDefinition<Payload>): AnyJob =>
  definition as unknown as AnyJob;

/**
 * How something that acts on events joins the dispatcher: src/<folder>/consumer.ts, with one default export.
 * It gets each event at least once, so it has to bear one twice.
 */
export type ConsumerFactory = (services: Services) => EventConsumer;
export const defineConsumer = (create: ConsumerFactory): ConsumerFactory => create;

/** A failure that no further try can mend: the payload is wrong, or the record cannot be worked on. */
export class GiveUpError extends Error {
  override name = 'GiveUpError';
}
