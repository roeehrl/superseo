/**
 * The sender's one rule: nothing leaves whose hash is not that of an approved row. For the worker's jobs
 * `send.approved` and `send.sequence_message`, and for the broker of the browser. They ask at the moment of
 * leaving, whatever was true when it was approved. Chapter 24 section 7, chapter 26 section 8.
 *
 * The first two steps go in one transaction: `mayLeave` locks the row and its standing approval, so that two
 * items cannot take the last slot of a cap at the same moment.
 *
 *   const leave = await mayLeave(desk, { approval_id, payload });   // the payload, built again
 *   if (leave.outcome !== 'go') return leave;
 *   if (!(await beginSending(desk, approval_id))) return;           // committed before the provider is called
 *   ... the provider ...
 *   await markSent(desk, approval_id);
 */
import type { ReleasePayload } from '@superseo/api-contract/ports';
import { stopsOf } from '../placements/stopped.ts';
import { accountWaits } from '../tasks_drafts/hold-reasons.ts';
import { giverGone } from './approvers.ts';
import { flagged, type HeldCheck, readChecks, stopping, whyStopped } from './checks.ts';
import { type Desk, follow } from './desk.ts';
import { readFacts, readVersion } from './facts.ts';
import { addressesOf, namesRecipients, sendingStates, suppressed } from './fit.ts';
import { pauseOn } from './pauses.ts';
import { holdsMessage, loadOf, payloadHash, recipientsOf, storedAs, timesOf, useBy } from './payload.ts';
import { readPlace } from './place.ts';
import { type ApprovalRow, aboutRow, cancelRow, draftOf, recordsReturn } from './rows.ts';
import { type Caps, capSlot, paceSlot, promotes, releasedUnder, zoneOf } from './slots.ts';
import { endItself, lockStanding, pauseItself, stopUnsent } from './standing-stop.ts';

export type Leave =
  | { readonly outcome: 'go'; readonly row: ApprovalRow }
  /** Not yet: ask again at that time. */
  | { readonly outcome: 'later'; readonly at: Date; readonly reason: string }
  /** A pause or a switch holds it. It leaves when that ends, if its time has not passed. */
  | { readonly outcome: 'held'; readonly reason: string }
  /** This recipient is written to no more. The rest of a sequence goes on. */
  | { readonly outcome: 'skip'; readonly reason: string }
  | { readonly outcome: 'never'; readonly reason: string };

const never = (reason: string): Leave => ({ outcome: 'never', reason });
const held = (reason: string): Leave => ({ outcome: 'held', reason });

type Kind = 'approval_hash_mismatch' | 'standing_release_invalid';
async function alarm(
  desk: Desk,
  kind: Kind,
  id: string,
  record_kind: 'approval' | 'standing_approval' = 'approval',
): Promise<void> {
  await desk.trx
    .insertInto('security_events')
    .values({ org_id: desk.orgId, at: desk.now, kind, record_kind, record_id: id })
    .execute();
}

/**
 * For the pipeline, after the yes or the run was refused because a hash did not match. Where the stored payload
 * has another one, the row can never run. An
 * approved row is void. A request that still waits is closed, so that the same can be asked for again.
 */
export async function closeChanged(desk: Desk, approvalId: string): Promise<void> {
  const row = await find(desk, approvalId);
  if (row === undefined) {
    // A standing approval whose fingerprint was not the one that the page showed when it was given.
    await alarm(desk, 'approval_hash_mismatch', approvalId, 'standing_approval');
    return;
  }
  const stored = { operation: row.operation, payload: row.payload, payload_hash: row.payload_hash };
  if (storedAs(stored) !== null) {
    // The row is whole: it was the page of the yes that showed something else.
    await alarm(desk, 'approval_hash_mismatch', row.id);
    return;
  }
  if (row.state === 'approved') {
    await voidIt(desk, row, payloadHash(row.payload as ReleasePayload));
    return;
  }
  if (row.state === 'pending') {
    await cancelRow(desk, row, { reason: 'What is stored is not what was asked for' });
    await alarm(desk, 'approval_hash_mismatch', row.id);
  }
}

/** What was to be sent is not what was approved. The row is void, nothing goes out, and somebody is told. */
async function voidIt(desk: Desk, row: ApprovalRow, built: string): Promise<Leave> {
  await follow(desk, 'approvals', row.id, {
    from: ['approved'],
    to: 'void',
    set: { void_detail: JSON.stringify({ approved: row.payload_hash, built }), sending_since: null },
    event: 'approval.void',
  });
  await recordsReturn(desk, row, 'stopped');
  await alarm(desk, 'approval_hash_mismatch', row.id);
  return never('What would be sent is not what was approved');
}

const find = (desk: Desk, id: string) =>
  desk.trx
    .selectFrom('approvals')
    .selectAll()
    .where('org_id', '=', desk.orgId)
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst();

/** A standing row leaves only while its standing approval is active and its giver may still approve. */
async function standingHolds(desk: Desk, row: ApprovalRow): Promise<Leave | null> {
  if (row.kind !== 'standing' || row.standing_approval_id === null) return null;
  // The rest of a sequence that already wrote to somebody: a pause stops only what has not left.
  if (row.sends_done > 0) return null;
  const standing = await desk.trx
    .selectFrom('standing_approvals')
    .selectAll()
    .where('org_id', '=', desk.orgId)
    .where('id', '=', row.standing_approval_id)
    .forUpdate()
    .executeTakeFirst();
  if (standing === undefined || standing.state !== 'active') {
    // Its pause cancels its rows, so a row that is still here was made or changed in another way.
    await alarm(desk, 'standing_release_invalid', row.id);
    await stopUnsent(desk, row.standing_approval_id, 'Its standing approval is not active');
    return never('Its standing approval is not active');
  }
  // Its date holds from the moment it passes, and not from the sweep that sees it.
  if (standing.ends_at <= desk.now) {
    await endItself(desk, standing.id, { reason: 'Its date passed' });
    return never('Its standing approval has ended');
  }
  const gone = await giverGone(desk.trx, desk.orgId, standing);
  if (gone !== null) {
    await pauseItself(desk, standing.id, { trip: null, record: null, reason: gone });
    return never(gone);
  }
  if (row.venue_id !== null) {
    const place = await readPlace(desk.trx, desk.orgId, row.venue_id);
    if (place?.verify_state === 'unverified') {
      return held('Its place is unverified while its rules are checked');
    }
    if (
      row.standing_kind === 'browser_post' &&
      row.account_id !== null &&
      place?.posts_as.has(row.account_id) !== true
    ) {
      const reason = '"Let the platform post here as me" was switched off';
      await cancelRow(desk, row, { reason });
      return never(reason);
    }
  }
  return null;
}

/** The Pacing check is not read here: `paceSlot` runs it again. */
const unpaced = (checks: readonly HeldCheck[]) => checks.filter(({ check }) => check !== 'pacing');

/**
 * Nothing leaves on a check that no longer holds (21 section 6). What has failed for good cancels the row. A
 * check that is only being run again holds it until the answer is there.
 */
async function draftHolds(desk: Desk, row: ApprovalRow): Promise<Leave | null> {
  if (row.draft_version_id === null) return null;
  const nothingLeft = row.sends_done === 0;
  const stop = async (reason: string): Promise<Leave> => {
    if (nothingLeft && row.sending_since === null) await cancelRow(desk, row, { reason });
    return never(reason);
  };
  const version = await readVersion(desk.trx, desk.orgId, row.draft_version_id);
  if (version?.draft_state === 'stale') return stop('What its draft rests on changed');
  if (version?.draft_state === 'discarded') return stop('Its draft was discarded');
  // One listing text is sent to many directories. Everything else leaves once, in whichever version.
  if (version?.draft_state === 'sent' && nothingLeft && row.standing_kind !== 'directory_form') {
    return stop('Its draft was already sent');
  }
  const checks = unpaced(await readChecks(desk.trx, desk.orgId, row.draft_version_id));
  const stopped = stopping(checks);
  if (stopped?.stands === 'fail') return stop(whyStopped(stopped));
  if (stopped !== undefined) return held(whyStopped(stopped));
  // Under a standing approval nobody has seen the flag, and nobody has accepted it for this item.
  const flag = row.kind === 'standing' && nothingLeft ? flagged(checks) : undefined;
  return flag === undefined ? null : stop(`The check ${flag.check} no longer passes without a flag`);
}

/**
 * The caps of a standing approval as they are now, against what really left under it. A pause of some days does
 * not let everything out on one day. An item for which there is no room moves to the next free slot.
 */
async function capsHold(desk: Desk, row: ApprovalRow): Promise<Leave | null> {
  if (row.kind !== 'standing' || row.standing_approval_id === null || row.sends_done > 0) return null;
  const standing = await lockStanding(desk, row.standing_approval_id);
  const payload = row.payload as ReleasePayload;
  const { ends_at } = timesOf(payload);
  const released = await releasedUnder(desk.trx, desk.orgId, standing.id, row.id);
  const slot = {
    caps: standing.caps as Caps,
    load: loadOf(payload),
    from: desk.now,
    until: ends_at !== null && ends_at < standing.ends_at ? ends_at : standing.ends_at,
    zone: await zoneOf(desk.trx, desk.orgId),
  };
  const free = capSlot({ ...slot, released: released.filter(({ left }) => left) });
  if (free?.getTime() === desk.now.getTime()) return null;
  // It moves behind what already has a later slot of its own, so that no two wait for the same one.
  const next =
    free === null
      ? null
      : capSlot({
          ...slot,
          from: free,
          released: released.filter(({ left, leaves_at }) => left || leaves_at > desk.now),
        });
  if (next === null) {
    const reason = 'The caps of its standing approval have no room before its end';
    await cancelRow(desk, row, { reason });
    return never(reason);
  }
  await desk.trx
    .updateTable('approvals')
    .set({ leaves_at: next, use_by: useBy(payload, next) })
    .where('org_id', '=', desk.orgId)
    .where('id', '=', row.id)
    .execute();
  return { outcome: 'later', at: next, reason: 'The caps of its standing approval have no room before then' };
}

/** What holds for a whole payload and for each message of one. */
async function rowHolds(desk: Desk, row: ApprovalRow): Promise<Leave | null> {
  if (row.state !== 'approved') return never(`Its approval is ${row.state.replaceAll('_', ' ')}`);
  const stored = { operation: row.operation, payload: row.payload, payload_hash: row.payload_hash };
  if (storedAs(stored) === null) {
    return voidIt(desk, row, payloadHash(row.payload as ReleasePayload));
  }
  if (row.use_by !== null && row.use_by <= desk.now) return never('Its time to be sent has passed');
  if (row.leaves_at !== null && row.leaves_at > desk.now) {
    return { outcome: 'later', at: row.leaves_at, reason: 'It waits for its time' };
  }
  const invalid = await standingHolds(desk, row);
  if (invalid !== null) return invalid;
  const checked = await draftHolds(desk, row);
  if (checked !== null) return checked;
  const paused = await pauseOn(desk.trx, desk.orgId, desk.hard, row);
  if (paused !== null) return held(paused);
  if (row.account_id !== null) {
    const account = await desk.trx
      .selectFrom('accounts as a')
      .leftJoin('connections as c', (join) =>
        join.onRef('c.org_id', '=', 'a.org_id').onRef('c.id', '=', 'a.connection_id'),
      )
      .select(['a.paused_at', 'a.removed_at', 'c.state as connection_state'])
      .where('a.org_id', '=', desk.orgId)
      .where('a.id', '=', row.account_id)
      .executeTakeFirst();
    if (account === undefined || account.removed_at !== null) return never('Its account was removed');
    if (account.connection_state === 'lost') return held('The connection of its account was lost');
    if (account.paused_at !== null) return held('Its account is paused');
    if ((await stopsOf(desk.trx, desk.orgId, [row.account_id])).size > 0) return held(accountWaits.warned);
  }
  if (row.mailbox_id !== null) {
    const mailbox = await desk.trx
      .selectFrom('mailboxes as m')
      .leftJoin('connections as c', (join) =>
        join.onRef('c.org_id', '=', 'm.org_id').onRef('c.id', '=', 'm.connection_id'),
      )
      .select(['m.state', 'c.state as connection_state'])
      .where('m.org_id', '=', desk.orgId)
      .where('m.id', '=', row.mailbox_id)
      .executeTakeFirst();
    if (mailbox === undefined) return never('Its mailbox was removed');
    if (mailbox.connection_state === 'lost') return held('The connection of its mailbox was lost');
    if (!sendingStates.includes(mailbox.state)) return held('Its mailbox is not sending');
  }
  if (
    row.record_id !== null &&
    (row.record_kind === 'product_source' ||
      row.record_kind === 'store_review' ||
      row.record_kind === 'store_listing')
  ) {
    const sourceConnection =
      row.record_kind === 'product_source'
        ? await desk.trx
            .selectFrom('product_sources as ps')
            .innerJoin('connections as c', (join) =>
              join.onRef('c.org_id', '=', 'ps.org_id').onRef('c.id', '=', 'ps.connection_id'),
            )
            .select('c.state')
            .where('ps.org_id', '=', desk.orgId)
            .where('ps.id', '=', row.record_id)
            .executeTakeFirst()
        : row.record_kind === 'store_review'
          ? await desk.trx
              .selectFrom('store_reviews as sr')
              .innerJoin('product_sources as ps', (join) =>
                join.onRef('ps.org_id', '=', 'sr.org_id').onRef('ps.id', '=', 'sr.product_source_id'),
              )
              .innerJoin('connections as c', (join) =>
                join.onRef('c.org_id', '=', 'ps.org_id').onRef('c.id', '=', 'ps.connection_id'),
              )
              .select('c.state')
              .where('sr.org_id', '=', desk.orgId)
              .where('sr.id', '=', row.record_id)
              .executeTakeFirst()
          : await desk.trx
              .selectFrom('store_listings as sl')
              .innerJoin('product_sources as ps', (join) =>
                join.onRef('ps.org_id', '=', 'sl.org_id').onRef('ps.id', '=', 'sl.product_source_id'),
              )
              .innerJoin('connections as c', (join) =>
                join.onRef('c.org_id', '=', 'ps.org_id').onRef('c.id', '=', 'ps.connection_id'),
              )
              .select('c.state')
              .where('sl.org_id', '=', desk.orgId)
              .where('sl.id', '=', row.record_id)
              .executeTakeFirst();
    if (sourceConnection?.state === 'lost') return held('The connection of its source was lost');
  }
  return null;
}

/**
 * Whether one item may leave now. `payload` is built again from the records, by the same code that asked for
 * the approval, and never read from the row. The answer is final for this moment: ask, begin, send.
 */
export async function mayLeave(
  desk: Desk,
  item: { readonly approval_id: string; readonly payload: ReleasePayload },
): Promise<Leave> {
  const row = await find(desk, item.approval_id);
  if (row === undefined) return never('No approval holds it');
  if (row.state === 'approved' && payloadHash(item.payload) !== row.payload_hash) {
    return voidIt(desk, row, payloadHash(item.payload));
  }
  const stopped = await rowHolds(desk, row);
  if (stopped !== null) return stopped;
  if (row.sending_since !== null) return held('It is being sent. Look it up at the provider first');

  const about = aboutRow(row);
  const facts = await readFacts(desk.trx, desk.orgId, about);
  // Each message of a sequence is held against the list by itself.
  if (row.record_kind !== 'sequence') {
    if (!namesRecipients(about)) {
      const reason = 'It does not say to which address it is sent';
      await cancelRow(desk, row, { reason });
      return never(reason);
    }
    const blocked = await suppressed(desk.trx, desk.orgId, addressesOf(about, facts));
    if (blocked.length > 0) {
      const reason = 'Its recipient is on the do-not-contact list';
      await cancelRow(desk, row, { reason });
      return { outcome: 'skip', reason };
    }
  }
  if (facts.account?.standing === 'restricted' && (await promotes(desk.trx, desk.orgId, facts))) {
    return held('The network restricted its account, which posts nothing that promotes');
  }
  const full = await capsHold(desk, row);
  if (full !== null) return full;
  const slot = await paceSlot(desk.trx, desk.orgId, { ...about, approval_id: row.id }, facts, desk.now);
  if (slot > desk.now) {
    return { outcome: 'later', at: slot, reason: 'The pace of the place has no room before then' };
  }
  return { outcome: 'go', row };
}

/**
 * Whether one message of a sequence may leave now: it has to be, whole, one of the `messages` that the
 * approved payload lists. The hours, the waits, the replies and the day's cap are the sequence's own.
 */
export async function messageMayLeave(
  desk: Desk,
  send: { readonly approval_id: string; readonly message: ReleasePayload; readonly to: string },
): Promise<Leave> {
  const row = await find(desk, send.approval_id);
  if (row === undefined) return never('No approval holds it');
  const stopped = await rowHolds(desk, row);
  if (stopped !== null) return stopped;
  if (!holdsMessage(row.payload as ReleasePayload, send.message)) {
    return voidIt(desk, row, payloadHash(send.message));
  }
  const addresses = [send.to, ...recipientsOf(send.message)];
  const blocked = await suppressed(desk.trx, desk.orgId, addresses);
  if (blocked.length > 0) return { outcome: 'skip', reason: 'This person is on the do-not-contact list' };
  const full = await capsHold(desk, row);
  if (full !== null) return full;
  return { outcome: 'go', row };
}

/** Marks that the provider is called now. False: another worker already has it, or it no longer may leave. */
export async function beginSending(desk: Desk, approvalId: string): Promise<boolean> {
  const taken = await desk.trx
    .updateTable('approvals')
    .set({ sending_since: desk.now, refused_at: null, refused_reason: null })
    .where('org_id', '=', desk.orgId)
    .where('id', '=', approvalId)
    .where('state', '=', 'approved')
    .where('sending_since', 'is', null)
    .returning('id')
    .executeTakeFirst();
  return taken !== undefined;
}

/**
 * One send was made, or `count` of them. With the last one the row is `used`, its draft is `sent`, and its
 * account is no longer a new one. The placement and the task belong to the caller. Calling it for a row that
 * is `used` changes nothing.
 */
export async function markSent(desk: Desk, approvalId: string, count = 1): Promise<{ used: boolean }> {
  const row = await find(desk, approvalId);
  if (row === undefined) throw new Error(`${approvalId} was sent and has no approval`);
  if (row.state === 'used') return { used: true };
  const done = Math.min(row.sends_total, row.sends_done + count);
  await desk.trx
    .updateTable('approvals')
    .set({
      sends_done: done,
      sending_since: null,
      // From its first send on, the caps count it on the day on which it really left.
      ...(row.sends_done === 0 ? { leaves_at: row.sending_since ?? desk.now } : {}),
    })
    .where('org_id', '=', desk.orgId)
    .where('id', '=', row.id)
    .execute();
  if (row.account_id !== null) {
    await desk.trx
      .updateTable('accounts')
      .set({ first_used_at: desk.now })
      .where('org_id', '=', desk.orgId)
      .where('id', '=', row.account_id)
      .where('first_used_at', 'is', null)
      .execute();
  }
  if (done < row.sends_total) return { used: false };
  await closeUsed(desk, row);
  return { used: true };
}

/** Everything it covers was sent, or its own last day passed. */
export async function closeUsed(desk: Desk, row: ApprovalRow): Promise<void> {
  await follow(desk, 'approvals', row.id, { from: ['approved'], to: 'used', event: 'approval.used' });
  if (row.draft_version_id === null) return;
  const draftId = await draftOf(desk.trx, desk.orgId, row.draft_version_id);
  if (draftId !== null) await follow(desk, 'drafts', draftId, { from: ['approved'], to: 'sent' });
}

/** Clears `sending_since` after a transient deferral or cut-send check without marking a provider refusal. */
export async function clearSending(desk: Desk, approvalId: string): Promise<void> {
  await desk.trx
    .updateTable('approvals')
    .set({ sending_since: null })
    .where('org_id', '=', desk.orgId)
    .where('id', '=', approvalId)
    .where('state', '=', 'approved')
    .execute();
}

/** The provider refused it, or it was looked up and is not there. It may be tried again until `use_by`. */
export async function markRefused(desk: Desk, approvalId: string, reason: string): Promise<void> {
  await desk.trx
    .updateTable('approvals')
    .set({ sending_since: null, refused_at: desk.now, refused_reason: reason })
    .where('org_id', '=', desk.orgId)
    .where('id', '=', approvalId)
    .where('state', '=', 'approved')
    .execute();
}
