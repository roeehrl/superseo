/**
 * A write on the organization's own repository or surface that a person asked for by an operation, so that no
 * approval row holds it: a pull request, a draft release, labels, a notice of a changed address. Chapter 09
 * section 5.3, chapter 12 section 5.
 */

import type { LeavesFrom } from '@superseo/api/release';
import { RefusedError } from '@superseo/api-contract/ops';
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import type { JobContext } from '../context.ts';
import type { Later } from '../define.ts';
import type { ProviderWrite } from './leave.ts';
import { failedAs } from './outcome.ts';

export type OrgCall = PortCall<Trx> & { readonly orgId: string };

export interface OwnWrite<Answer> {
  readonly org_id: string;
  /**
   * What the provider is asked, read from the records as they are now. Null: nothing waits, or it is done. A
   * refusal of the domain ends it as one of the provider does. `from` is what a pause may hold.
   */
  read(call: OrgCall): Promise<{
    /** The same for every try of the same change, and another one for the next change. */
    readonly write: ProviderWrite & { readonly key: string };
    readonly from: Partial<LeavesFrom>;
  } | null>;
  /** Writes down what stands at the provider now. */
  record(call: OrgCall, answer: Answer): Promise<void>;
  /** The provider's words, on the record that asked. */
  refuse(call: OrgCall, reason: string): Promise<void>;
  /** The write may have succeeded at the provider, so it must not be marked refused or retried blindly. */
  unknown?(call: OrgCall, reason: string): Promise<void>;
}

const inOrg = <Result>(ctx: JobContext, orgId: string, work: (call: OrgCall) => Promise<Result>) =>
  ctx.inOrg(orgId, (call) => work({ ...call, orgId }));

/**
 * Writes once however often the job runs: the connector host answers what the first try did, or looks at the
 * provider first. `done` says that there is a new state at the provider, or that nothing waited.
 */
export async function writeOnce<Answer>(
  ctx: JobContext,
  own: OwnWrite<Answer>,
): Promise<Later | 'done' | 'refused' | 'unknown'> {
  const { org_id } = own;
  const refuse = async (reason: string) => {
    await inOrg(ctx, org_id, (call) => own.refuse(call, reason));
    return 'refused' as const;
  };
  let asked: Awaited<ReturnType<typeof own.read>>;
  try {
    asked = await inOrg(ctx, org_id, async (call) => {
      const found = await own.read(call);
      if (found !== null) await ctx.checkLeaving(call, found.from);
      return found;
    });
  } catch (error) {
    if (!(error instanceof RefusedError)) throw error;
    return refuse(error.message);
  }
  if (asked === null) return 'done';
  let answer: unknown;
  try {
    ({ answer } = await ctx.ports.connectors.host.write(org_id, asked.write));
  } catch (error) {
    const failed = failedAs(error, ctx.clock.now());
    if (failed.is === 'waiting') return failed.until;
    if (failed.is === 'unknown') {
      const words = `Nobody knows whether it took effect: ${failed.reason} Look at the provider first.`;
      ctx.log.warn(
        {
          alert: 'write_unknown',
          level_of_alert: 'warn',
          org_id,
          key: asked.write.key,
          method: asked.write.method,
        },
        words,
      );
      const handleUnknown = own.unknown;
      if (handleUnknown !== undefined) await inOrg(ctx, org_id, (call) => handleUnknown(call, words));
      return 'unknown';
    }
    return refuse(failed.reason);
  }
  await inOrg(ctx, org_id, (call) => own.record(call, answer as Answer));
  return 'done';
}

/** For `gaveUp`: the last try failed, and the record says so. */
export const refuseWrite = (
  ctx: JobContext,
  own: Pick<OwnWrite<never>, 'org_id' | 'refuse'>,
  error: unknown,
): Promise<void> =>
  inOrg(ctx, own.org_id, (call) =>
    own.refuse(call, error instanceof Error ? error.message : 'It failed for an unknown reason.'),
  );
