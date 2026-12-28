/**
 * The six conditions of the release step, in their order. Chapter 23 section 12.1 and chapter 28 section
 * 2.3. Code decides each. The one question for a model, the second reader's, is asked only when everything
 * else holds, and its answer is an input here.
 */
import { giverGone } from './approvers.ts';
import { breakpointFor, readTightened } from './breakpoints.ts';
import { flagged, type HeldCheck } from './checks.ts';
import type { Desk } from './desk.ts';
import type { AboutItem, ItemFacts } from './facts.ts';
import { isInside, mayBeReleased, neverInside } from './inside.ts';
import { pauseOn } from './pauses.ts';
import { loadOf, timesOf } from './payload.ts';
import type { Reading, Wait } from './rows.ts';
import { type Caps, capSlot, paceSlot, releasedUnder, zoneOf } from './slots.ts';
import {
  budgetSpent,
  countOneMiss,
  lockStanding,
  pauseItself,
  type StandingRow,
  tripIt,
} from './standing-stop.ts';

const minute = 60_000;

export type Verdict =
  | { readonly outcome: 'release'; readonly standing: StandingRow; readonly leaves_at: Date }
  | { readonly outcome: 'wait'; readonly wait: Wait }
  /** Everything else holds. The second reader is asked, and nothing leaves before it agrees. */
  | { readonly outcome: 'read'; readonly standing: StandingRow };

export interface Judged {
  readonly item: AboutItem;
  readonly operation: string;
  readonly facts: ItemFacts;
  readonly checks: readonly HeldCheck[];
  /** What the second reader said of this version, under this standing approval. */
  readonly reading?: Reading;
  /** The row that waits already, so that it does not count against its own pace. */
  readonly approval_id?: string;
  /** Whether a miss counts now. It counts once for an item. */
  readonly counts: boolean;
}

const wait = (because: Wait['because'], more: Omit<Wait, 'because'> = {}): Verdict => ({
  outcome: 'wait',
  wait: { because, ...more },
});

/** Condition 1. The active standing approval that the item is inside, locked. Or why there is none. */
async function covering(
  desk: Desk,
  operation: string,
  item: AboutItem,
  facts: ItemFacts,
): Promise<StandingRow | Verdict> {
  if (!mayBeReleased(operation) || neverInside(item, facts) !== null) return wait('never_standing');
  const rows = await desk.trx
    .selectFrom('standing_approvals')
    .selectAll()
    .where('org_id', '=', desk.orgId)
    .where('state', 'in', ['active', 'paused'])
    .where('kind', '=', item.standing_kind ?? '')
    .where('product_id', '=', item.product_id ?? null)
    .orderBy('given_at')
    .orderBy('id')
    .execute();
  let paused = false;
  for (const row of rows) {
    if (!(await isInside(desk.trx, desk.orgId, row, item, facts, desk.now))) continue;
    if (row.state !== 'active') {
      paused = true;
      continue;
    }
    // Two items released at the same moment would otherwise both take the last slot.
    const locked = await lockStanding(desk, row.id);
    if (locked.state !== 'active') {
      paused = true;
      continue;
    }
    const gone = await giverGone(desk.trx, desk.orgId, locked);
    if (gone === null) return locked;
    await pauseItself(desk, locked.id, { trip: null, record: null, reason: gone });
    paused = true;
  }
  return wait(paused ? 'standing_paused' : 'no_standing');
}

/** Condition 4, the caps: when it may leave. Null: never under this standing approval. */
async function slotFor(desk: Desk, standing: StandingRow, judged: Judged): Promise<Date | null> {
  const { item, facts } = judged;
  const { send_at, ends_at } = timesOf(item.payload);
  const held = desk.now.getTime() + standing.hold_minutes * minute;
  const zone = await zoneOf(desk.trx, desk.orgId);
  const released = await releasedUnder(desk.trx, desk.orgId, standing.id);
  const until = ends_at !== null && ends_at < standing.ends_at ? ends_at : standing.ends_at;
  let from = new Date(Math.max(held, send_at?.getTime() ?? 0));
  // The day that the caps give can be one that the pace forbids, and the other way round.
  for (let round = 0; round < 100; round += 1) {
    const slot = capSlot({
      caps: standing.caps as Caps,
      released,
      load: loadOf(item.payload),
      from,
      until,
      zone,
    });
    if (slot === null) return null;
    const post = { ...item, approval_id: judged.approval_id ?? null };
    const paced = await paceSlot(desk.trx, desk.orgId, post, facts, slot);
    if (paced.getTime() === slot.getTime()) return slot;
    from = paced;
  }
  return null;
}

/** Condition 6. Text that a person's coding agent supplied always waits for a yes of its own. */
const isAgentText = ({ version, sequence }: ItemFacts): boolean =>
  version?.author_kind === 'person_agent' || sequence?.by_agent === true;

export async function judge(desk: Desk, judged: Judged): Promise<Verdict> {
  const { item, facts, checks, reading, counts } = judged;
  // 1: an active standing approval, and the item is inside its scope.
  const found = await covering(desk, judged.operation, item, facts);
  if ('outcome' in found) return found;
  const standing = found;
  const held = { held_under: standing.id };
  const about = { kind: 'draft_version', id: item.draft_version_id ?? standing.id };

  // 6 first: text of a person's coding agent can never leave under a standing approval, so it must not
  // increment miss_streak or trip budget/sent_back.
  if (isAgentText(facts)) return wait('agent_text', held);
  // 5 before mutating checks/budget: a breakpoint or pause holds the item without counting a miss or tripping budget.
  const { breakpoints } = await readTightened(desk.trx, desk.orgId);
  const costMicros = (item.payload as { cost_micros?: unknown } | null)?.cost_micros;
  const caught = await breakpointFor(desk.trx, desk.orgId, breakpoints, {
    operation: judged.operation,
    input: {},
    acts_on: typeof costMicros === 'number' ? { cost_micros: costMicros } : {},
    item,
  });
  if (caught !== null) return wait('breakpoint', { ...held, caught_by: caught });
  if ((await pauseOn(desk.trx, desk.orgId, desk.hard, item)) !== null) return wait('pause', held);

  // 2: all eight checks pass, and none was overridden. Nothing leaves alone that no check has read.
  const flag = flagged(checks);
  if (facts.version === null || flag !== undefined) {
    if (counts && facts.version !== null) await countOneMiss(desk, standing.id, about);
    return wait('check', { ...held, check: flag?.check ?? 'reviewer' });
  }
  // 3: the second reader. A disagreement is known before the rest is looked at.
  if (reading?.said === 'disagreed') {
    if (counts) await countOneMiss(desk, standing.id, about);
    return wait('second_reader', { ...held, reading });
  }
  // 4: the budget and the caps.
  if (budgetSpent(standing)) {
    await tripIt(desk, standing.id, 'budget', { kind: 'standing_approval', id: standing.id });
    return wait('standing_paused');
  }
  const leavesAt = await slotFor(desk, standing, judged);
  if (leavesAt === null) return wait('no_standing');

  if (reading === undefined) return { outcome: 'read', standing };
  if (reading.said !== 'agreed') return wait('second_reader', { ...held, reading });
  return { outcome: 'release', standing, leaves_at: leavesAt };
}
