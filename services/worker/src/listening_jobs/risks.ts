/**
 * What stands against an answer, found by code. Chapter 13 section 5.1, step 5: the standing of the account, no slot in
 * the pacing before the window closes, a promotional share at its limit, an account under the gate of the place,
 * rules that nobody verified, and a page without a day. A blocking one keeps the conversation from the queue, whatever its fit.
 */
import { whyNotQueued } from '@superseo/api/domain/venues/answer';
import { gatesOf } from '@superseo/api/domain/venues/entry';
import { placeOf } from '@superseo/api/domain/venues/override';
import { accountsOn, paceLeft } from '@superseo/api/domain/venues/pacing';
import type { PortCall } from '@superseo/api-contract/ports';
import type { Opportunities, Trx } from '@superseo/db';
import { recentActivityShape } from '@superseo/guardrails/shapes';
import type { Selectable } from 'kysely';
import type { JobContext } from '../context.ts';
import { contextFor } from '../operation-context.ts';

export interface Risk {
  readonly risk: string;
  readonly is_blocking: boolean;
}
const day = 86_400_000;

/** The account that would answer there, and the risks of its answer. */
export async function contextRisks(
  ctx: JobContext,
  call: PortCall<Trx>,
  row: Selectable<Opportunities>,
): Promise<{ readonly account_id: string | null; readonly risks: Risk[] }> {
  const context = contextFor(call, ctx);
  const { trx, now } = context;
  const entry = await trx
    .selectFrom('venues')
    .selectAll()
    .where('id', '=', row.venue_id)
    .executeTakeFirstOrThrow();
  const account = await trx
    .selectFrom('product_venues as tie')
    .innerJoin('accounts as account', (join) =>
      join.onRef('account.org_id', '=', 'tie.org_id').onRef('account.id', '=', 'tie.account_id'),
    )
    .selectAll('account')
    .where('tie.org_id', '=', row.org_id)
    .where('tie.product_id', '=', row.product_id)
    .where('tie.venue_id', '=', row.venue_id)
    .where('account.removed_at', 'is', null)
    .executeTakeFirst();
  const risks: Risk[] = [];
  const add = (risk: string, is_blocking: boolean) => risks.push({ risk, is_blocking });

  // The operation that queues it says why it would refuse: a place that is closed, a pause, no room in time.
  const refused = await whyNotQueued(context, row.id);
  if (refused !== null) add(refused, true);
  if (account !== undefined) {
    const { handle, standing } = account;
    if (standing === 'limited' || standing === 'restricted')
      add(`The network holds the account ${handle} back: its standing is ${standing}.`, true);
    const held = await placeOf(context, entry);
    const own = (await accountsOn(context, entry.network)).filter(({ id }) => id === account.id);
    const [left] = (await paceLeft(context, held, own))?.accounts ?? [];
    if (left !== undefined && left.share_percent !== null && left.share_percent >= left.share_percent_most) {
      add(
        `${left.share_percent}% of what ${handle} posts is promotional, and the limit is ${left.share_percent_most}%.`,
        true,
      );
    }
    const gates = gatesOf(entry);
    const age =
      account.created_on === null ? null : (now.getTime() - Date.parse(String(account.created_on))) / day;
    const community = recentActivityShape.parse(account.recent_activity).community_karma?.[entry.id];
    const under = (
      name: string,
      has: number | null | undefined,
      asks: number | 'unknown' | null | undefined,
    ) => {
      if (typeof asks === 'number' && has != null && has < asks)
        add(`${entry.name} asks for ${asks} ${name}, and ${handle} has ${Math.floor(has)}.`, true);
    };
    under('days of age', age, gates.age_days);
    under('karma', account.karma, gates.karma);
    under('karma in the community', community, gates.community_karma);
  }
  if (row.posted_at === null) add('The page does not say when this was written.', false);
  if (entry.verify_state === 'unverified') add(`Nobody verified the rules of ${entry.name} yet.`, false);
  return { account_id: account?.id ?? null, risks };
}
