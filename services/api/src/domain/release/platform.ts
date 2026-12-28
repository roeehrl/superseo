/**
 * The `person` lines of the admin registry: a request in `platform_approvals`, which the platform owner
 * approves. Nothing here is ever released under a standing approval. Chapter 24 section 7, chapter 20.
 */
import type { PlatformApprovalState } from '@superseo/api-contract/manifest/machines/platform_approval';
import { refuse } from '@superseo/api-contract/ops';
import type {
  PortCall,
  Redeemed,
  ReleaseDecision,
  ReleaseItem,
  ReleasePayload,
} from '@superseo/api-contract/ports';
import { type JsonObject, json, type PlatformApprovals, type Trx } from '@superseo/db';
import type { Selectable } from 'kysely';
import { hashOf } from '../../pipeline/canonical.ts';
import { ChangedApprovalError } from '../../pipeline/release.ts';
import { moveRow } from '../machines/move.ts';
import { shownHash } from './payload.ts';
import { showsHash } from './requests.ts';

export type PlatformApprovalRow = Selectable<PlatformApprovals>;

const days = 86_400_000;
/** 21 section 8: a request waits 7 days, and an approved one is used in that time or not at all. */
const waitsFor = 7 * days;

const answerOf = (row: PlatformApprovalRow, appOrigin: string): ReleaseDecision => ({
  outcome: 'pending_approval',
  approval: {
    id: row.id,
    state: row.state as 'pending',
    fingerprint: shownHash(row.input_hash.toString('hex')),
    expires_at: row.expires_at.toISOString(),
    // The page of the organization lists its requests, and this is the mark of the one that is meant.
    link: `${appOrigin}/customers${row.org_id === null ? '' : `/${row.org_id}`}#request-${row.id}`,
  },
});

/** The request is locked by whoever calls, in a state that they looked at. */
async function step(
  call: PortCall<Trx>,
  id: string,
  from: readonly PlatformApprovalState[],
  to: PlatformApprovalState,
  set: Partial<PlatformApprovalRow> = {},
): Promise<PlatformApprovalRow> {
  const { trx, clock, operation } = call;
  const moved = await moveRow(trx, {
    table: 'platform_approvals',
    id,
    from,
    to,
    set,
    now: clock.now(),
    operation,
  });
  if (moved === null) throw new Error(`The request ${id} is not ${from.join(' or ')}`);
  return moved.row as unknown as PlatformApprovalRow;
}

export async function decidePlatform(
  call: PortCall<Trx>,
  item: ReleaseItem,
  appOrigin: string,
): Promise<ReleaseDecision> {
  const { trx, caller, operation, orgId } = call;
  if (caller.kind !== 'person' && caller.kind !== 'person_agent') {
    throw refuse.never({ text: 'Only a person of the platform or their agent asks for this.' });
  }
  const now = call.clock.now();
  const hash = hashOf(item.payload);
  const same = await trx
    .selectFrom('platform_approvals')
    .selectAll()
    .where('operation', '=', operation)
    .where('input_hash', '=', hash)
    .where('state', 'in', ['pending', 'approved'])
    .where('expires_at', '>', now)
    .forUpdate()
    .execute();
  // One that was changed after it was asked can never be used, so it does not stand for this request.
  const open = same.find(({ input }) => hashOf(input as ReleasePayload).equals(hash));
  if (open !== undefined) return answerOf(open, appOrigin);
  // One whose time passed before the sweep saw it makes room for the new request, and so does a changed one.
  const waiting = await trx
    .selectFrom('platform_approvals')
    .select('id')
    .where('operation', '=', operation)
    .where('input_hash', '=', hash)
    .where('state', '=', 'pending')
    .execute();
  for (const { id } of waiting) await step(call, id, ['pending'], 'expired');
  const org =
    orgId === null
      ? undefined
      : await trx.selectFrom('organizations').select('name').where('id', '=', orgId).executeTakeFirst();
  const row = await trx
    .insertInto('platform_approvals')
    .values({
      operation,
      org_id: orgId,
      org_name: org?.name ?? '',
      input: json(item.payload as JsonObject),
      input_hash: hash,
      asked_by: caller.identityId,
      asked_via_login_id: caller.kind === 'person_agent' ? caller.loginId : null,
      asked_at: now,
      reason: item.note ?? '',
      expires_at: new Date(now.getTime() + waitsFor),
    })
    .returningAll()
    .executeTakeFirstOrThrow();
  return answerOf(row, appOrigin);
}

async function lock(call: PortCall<Trx>, id: string): Promise<PlatformApprovalRow> {
  const row = await call.trx
    .selectFrom('platform_approvals')
    .selectAll()
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst();
  if (row === undefined) throw refuse.notFound('approval');
  return row;
}

/**
 * The platform owner, under their own session or at the server itself (25 section 5). The pipeline has checked the
 * role and the fresh sign-in.
 */
export function platformOwner(caller: PortCall<Trx>['caller']): string {
  const isThere = caller.kind === 'person' && (caller.sessionId !== null || caller.channel === 'ops');
  if (caller.kind !== 'person' || caller.server !== 'admin' || !isThere) {
    throw refuse.never({
      text: 'Only the platform owner does this, under their own session.',
      screen: 'AdminCustomers',
    });
  }
  if (caller.role !== 'owner') throw refuse.role('owner');
  return caller.identityId;
}

function mustWait(row: PlatformApprovalRow, now: Date): void {
  if (row.state !== 'pending') throw refuse.state(row.state, 'It no longer waits. Ask for it again.');
  if (row.expires_at <= now) throw refuse.expired('The request has expired. Ask for it again.');
}

/** For `approval.approve` of the admin registry, which then calls `ctx.runApproved(id)`. */
export async function approvePlatform(
  call: PortCall<Trx>,
  yes: { readonly approval_id: string; readonly fingerprint?: string },
): Promise<PlatformApprovalRow> {
  const owner = platformOwner(call.caller);
  const now = call.clock.now();
  const row = await lock(call, yes.approval_id);
  mustWait(row, now);
  if (yes.fingerprint !== undefined && !showsHash(yes.fingerprint, row.input_hash.toString('hex'))) {
    throw new ChangedApprovalError(row.id, 'The page showed another fingerprint. Open the request again.');
  }
  if (!hashOf(row.input as ReleasePayload).equals(row.input_hash)) {
    throw new ChangedApprovalError(
      row.id,
      'What is stored is not what was asked for, so nobody can approve it. Ask for it again.',
    );
  }
  return step(call, row.id, ['pending'], 'approved', { decided_by: owner, decided_at: now });
}

export async function rejectPlatform(
  call: PortCall<Trx>,
  no: { readonly approval_id: string; readonly reason: string },
): Promise<PlatformApprovalRow> {
  const owner = platformOwner(call.caller);
  const now = call.clock.now();
  const reason = no.reason.trim();
  if (reason === '') throw refuse.invalid('reason', 'Say why.');
  const row = await lock(call, no.approval_id);
  mustWait(row, now);
  return step(call, row.id, ['pending'], 'rejected', {
    decided_by: owner,
    decided_at: now,
    decided_reason: reason,
  });
}

export async function redeemPlatform(call: PortCall<Trx>, id: string): Promise<Redeemed> {
  const row = await lock(call, id);
  const now = call.clock.now();
  if (row.state !== 'approved') throw refuse.state(row.state, 'Only an approved request runs.');
  if (row.expires_at <= now) throw refuse.expired('It was not used in time. Ask for it again.');
  const payload = row.input as ReleasePayload;
  if (!hashOf(payload).equals(row.input_hash)) {
    throw new ChangedApprovalError(
      row.id,
      'What is stored is not what was approved, so nothing runs. Ask for it again.',
    );
  }
  await step(call, id, ['approved'], 'used', { used_at: now });
  return {
    operation: row.operation,
    payload_is: 'item',
    item: {
      approval_id: row.id,
      kind: 'item',
      standing_approval_id: null,
      payload,
      payload_hash: row.input_hash.toString('hex'),
      product_id: null,
      record: null,
      draft_version_id: null,
      leaves_at: now,
    },
  };
}

/**
 * For the pipeline, after a run was refused because the stored input has another hash. The row has no state for
 * it: it is refused at each try, and expires with its time.
 */
export async function changedPlatform(call: PortCall<Trx>, id: string): Promise<void> {
  await lock(call, id);
  await call.trx
    .insertInto('security_events')
    .values({
      org_id: null,
      at: call.clock.now(),
      kind: 'approval_hash_mismatch',
      record_kind: 'platform_approval',
      record_id: id,
    })
    .execute();
}
