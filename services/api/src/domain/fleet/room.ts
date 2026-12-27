/**
 * Room for one more runner on the plan. Chapter 25 section 14: the limit `runners` counts the enrolled ones. A
 * code that can still be used becomes one of them without anybody asking again, so it takes a place too.
 */
import { RefusedError, refuse } from '@superseo/api-contract/ops';
import type { WriteContext } from '../../context.ts';
import { checkRoom } from '../controls/limits.ts';

/** Call it before a new code is made. `checkRoom` makes two calls at once wait for each other. */
export async function checkRunnerRoom(ctx: WriteContext): Promise<void> {
  const { trx, orgId, now } = ctx;
  await checkRoom(ctx, 'runners');
  const open = await trx
    .selectFrom('runners')
    .select('enroll_expires_at')
    .where('org_id', '=', orgId)
    .where('state', '=', 'enrolling')
    .where('enroll_expires_at', '>', now)
    .orderBy('enroll_expires_at')
    .execute();
  const [first] = open;
  if (first === undefined) return;
  // With no code open there is room, so a refusal here is for the codes, and says so.
  await checkRoom(ctx, 'runners', open.length + 1).catch((error: unknown) => {
    if (!(error instanceof RefusedError)) throw error;
    const codes = open.length === 1 ? '1 code' : `${open.length} codes`;
    throw refuse.limit(
      `${codes} that nobody has used yet can still enrol a machine, and the plan has room for no more runners. Use it, revoke it, or wait until it runs out.`,
      first.enroll_expires_at ?? undefined,
    );
  });
}
