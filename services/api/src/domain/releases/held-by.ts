/**
 * What stands between a scope or an item and its place today: what makes a scope impossible, and what only makes a
 * send wait. Chapter 18a sections 8.3 and 8.11.
 */
import { type StandingKind, standingKind } from '@superseo/api-contract/manifest/standing-kinds';
import { refuse } from '@superseo/api-contract/ops';
import type { ReadContext } from '../../context.ts';
import { sendingStates } from '../release/fit.ts';
import {
  type LeavesFrom,
  type Place,
  pauseOn,
  readPlace,
  type StandingRow,
  tierOn,
} from '../release/index.ts';

/** The mailbox is no longer connected. Any other state that does not send is a pause, which a person ends. */
export const disconnected: readonly string[] = ['reconnect_needed', 'removed'];

async function readSource(ctx: ReadContext, from: Pick<LeavesFrom, 'account_id' | 'mailbox_id'>) {
  const account =
    from.account_id === null
      ? undefined
      : await ctx.trx
          .selectFrom('accounts')
          .select(['handle', 'paused_at', 'removed_at'])
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', from.account_id)
          .executeTakeFirst();
  const mailbox =
    from.mailbox_id === null
      ? undefined
      : await ctx.trx
          .selectFrom('mailboxes')
          .select(['address', 'state'])
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', from.mailbox_id)
          .executeTakeFirst();
  return { account, mailbox };
}

/** Whether the place still takes this kind by this route, as `approval.request` asks it for one item. */
export function takes(kind: StandingKind, route: string, place: Place): boolean {
  const { post_route, reply_route } = place;
  switch (kind) {
    case 'post_api':
      return post_route === 'api';
    case 'reply_api':
      return reply_route === 'api';
    // A listing is changed or answered by either route of its place, and by a form wherever there is an API.
    case 'review_reply':
    case 'listing_change':
      return [post_route, reply_route].some(
        (held) => held === route || (route === 'browser' && held === 'api'),
      );
    // The switch of the account opens the browser, and the release rule asks for it. An email has no such route.
    default:
      return true;
  }
}

type Scoped = Pick<StandingRow, 'kind' | 'route' | 'venue_id' | 'account_id' | 'mailbox_id'>;

/**
 * Refuses a scope that is no longer possible with `state`, and names what changed. What the release rule asks beside
 * it, such as the switch "Let the platform post here as me", comes from `describeStanding`.
 */
export async function checkPossible(ctx: ReadContext, row: Scoped): Promise<void> {
  const kind = row.kind as StandingKind;
  const { account, mailbox } = await readSource(ctx, row);
  if (account !== undefined && account.removed_at !== null) {
    throw refuse.state('removed', `The account ${account.handle} was removed. Connect it again.`);
  }
  if (mailbox !== undefined && disconnected.includes(mailbox.state)) {
    throw refuse.state(
      mailbox.state.replaceAll('_', ' '),
      `The mailbox ${mailbox.address} is no longer connected. Connect it again.`,
      'outreach.mailbox_check',
    );
  }
  const place = row.venue_id === null ? null : await readPlace(ctx.trx, ctx.orgId, row.venue_id);
  if (place === null) return;
  const { place_tier } = standingKind(kind);
  if (place_tier !== null && tierOn(place, row.account_id, 'own_channel') !== place_tier) {
    throw refuse.state(
      'another text tier',
      `Text for ${place.name} always needs a person now, so no standing approval can cover it.`,
      'venue.get',
    );
  }
  if (!takes(kind, row.route, place)) {
    throw refuse.state(
      'another route',
      `The route of ${place.name} changed: it no longer takes this ${row.route === 'api' ? 'through its API' : 'in a browser'}.`,
      'venue.get',
    );
  }
}

/**
 * What a send waits for now. Null: nothing. A paused account and a mailbox that does not send hold it as a pause does:
 * the sender asks for them once more as it leaves.
 */
export async function heldBy(ctx: ReadContext, from: LeavesFrom): Promise<string | null> {
  const paused = await pauseOn(ctx.trx, ctx.orgId, ctx.hard, from);
  if (paused !== null) return paused;
  const { account, mailbox } = await readSource(ctx, from);
  if (account !== undefined && account.paused_at !== null) return `The account ${account.handle} is paused.`;
  if (mailbox !== undefined && disconnected.includes(mailbox.state)) {
    return `The mailbox ${mailbox.address} needs to be connected again.`;
  }
  if (mailbox !== undefined && !sendingStates.includes(mailbox.state)) {
    return `The mailbox ${mailbox.address} is not sending.`;
  }
  return null;
}
