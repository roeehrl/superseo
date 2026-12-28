/**
 * The autonomy step: for each call of an agent that changes something, whether a tightened row or a
 * breakpoint makes it wait for a person. It can only add a wait. Chapter 23 section 15.
 *
 * A DANGER line of the release `confirm` that a platform agent calls is not a wait: the agent gives the
 * confirmation itself, and the call is logged. Only what an admin tightened here makes it wait.
 */
import { refuse } from '@superseo/api-contract/ops';
import type { ActsOn, AutonomyDecision, ReleaseItem } from '@superseo/api-contract/ports';
import { pendingAnswer } from './answers.ts';
import { autonomyRowOf, breakpointFor, readTightened, rowWaits } from './breakpoints.ts';
import type { Desk } from './desk.ts';
import { readFacts } from './facts.ts';
import { checkFit } from './fit.ts';
import { inputHash, payloadHash } from './payload.ts';
import {
  insertRequest,
  openRow,
  recordsWait,
  replacedBy,
  type StoredItem,
  storedItem,
  withdrawOlder,
} from './rows.ts';

const go: AutonomyDecision = { outcome: 'go' };

const asStored = (input: Readonly<Record<string, unknown>>, actsOn: ActsOn): StoredItem => ({
  payload: input,
  product_id: actsOn.product_id ?? null,
  standing_kind: null,
  campaign_id: null,
  task_id: null,
  draft_version_id: null,
  record: actsOn.record ?? null,
  text_kind: null,
  venue_id: actsOn.venue_id ?? null,
  account_id: actsOn.account_id ?? null,
  mailbox_id: null,
  route: null,
});

/** The ids of a call that nobody has checked yet. One of another organization is as one that is nowhere. */
async function namedHere({ trx, orgId }: Desk, { product_id, account_id, venue_id }: ActsOn): Promise<void> {
  if (product_id != null) {
    const product = await trx
      .selectFrom('products')
      .select('id')
      .where('org_id', '=', orgId)
      .where('id', '=', product_id)
      .executeTakeFirst();
    if (product === undefined) throw refuse.notFound('product');
  }
  if (account_id != null) {
    const account = await trx
      .selectFrom('accounts')
      .select('id')
      .where('org_id', '=', orgId)
      .where('id', '=', account_id)
      .executeTakeFirst();
    if (account === undefined) throw refuse.notFound('account');
  }
  if (venue_id != null) {
    const venue = await trx.selectFrom('venues').select('id').where('id', '=', venue_id).executeTakeFirst();
    if (venue === undefined) throw refuse.notFound('place');
  }
}

export async function decideAutonomy(
  desk: Desk,
  asked: {
    readonly input: Readonly<Record<string, unknown>>;
    readonly acts_on: ActsOn;
    readonly item: ReleaseItem | null;
  },
  appOrigin: string,
): Promise<AutonomyDecision> {
  const { input, acts_on, item } = asked;
  const { operation } = desk.call;
  const set = await readTightened(desk.trx, desk.orgId);
  const stored = item === null ? asStored(input, acts_on) : storedItem(item);
  const act = { operation, input, acts_on, item: item === null ? null : stored };
  const row = autonomyRowOf(act);
  const caught =
    row !== null && rowWaits(row, set.autonomy, acts_on)
      ? row
      : await breakpointFor(desk.trx, desk.orgId, set.breakpoints, act);
  if (caught === null) return go;

  const hash = item === null ? inputHash(operation, input) : payloadHash(item.payload);
  const open = await openRow(desk, hash);
  // The release step answers with an open row that no breakpoint caught, and it refuses another operation's.
  if (open !== undefined && (open.kind !== 'breakpoint' || open.operation !== operation)) return go;
  if (open !== undefined) {
    return {
      outcome: 'pending_approval',
      caught_by: open.breakpoint as typeof caught,
      approval: pendingAnswer(open, appOrigin),
    };
  }
  // What no person could let out is refused before anyone is asked.
  if (item !== null) {
    await checkFit(desk.trx, desk.orgId, stored, await readFacts(desk.trx, desk.orgId, stored), desk.now);
  } else await namedHere(desk, acts_on);
  const older = item === null ? [] : await withdrawOlder(desk, stored, hash);
  const request = await insertRequest(desk, {
    item: stored,
    hash,
    wait: { because: 'breakpoint', caught_by: caught },
    told: true,
  });
  await replacedBy(desk, older, request.id);
  if (item !== null) await recordsWait(desk, request, true);
  return { outcome: 'pending_approval', caught_by: caught, approval: pendingAnswer(request, appOrigin) };
}
