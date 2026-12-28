/** Approving, sending back and stopping one item, around the rules of `domain/release/requests.ts`. */
import { type MainData, type MainInput, refuse, type Wire } from '@superseo/api-contract/ops';
import type { ReleasePayload } from '@superseo/api-contract/ports';
import type { ReadContext, WriteContext } from '../../context.ts';
import type { Would } from '../../declare.ts';
import { checkFreshSignIn } from '../../pipeline/access.ts';
import { ChangedApprovalError } from '../../pipeline/release.ts';
import { checkApprover, signedIn } from '../release/approvers.ts';
import { readFacts } from '../release/facts.ts';
import { checkFit } from '../release/fit.ts';
import {
  type ApprovalRow,
  cancelApproval,
  deskOf,
  giveApproval,
  sendBackApproval,
  shownHash,
  showsHash,
} from '../release/index.ts';
import { storedAs, useBy } from '../release/payload.ts';
import { aboutRow } from '../release/rows.ts';
import { findApproval, type ShownApproval, showApprovals } from './approvals.ts';
import { heldBy } from './held-by.ts';
import { readingDesk } from './standings.ts';
import { afterYes } from './whole.ts';

/** Its name in the audit log and in an event: the kind of item, and never its text. */
const nameOf = (row: ApprovalRow): string =>
  (row.text_kind ?? row.standing_kind ?? row.operation).replaceAll('_', ' ');

async function done(
  ctx: WriteContext,
  row: ApprovalRow,
  details: Readonly<Record<string, unknown>>,
  reason?: string,
): Promise<ShownApproval> {
  ctx.record({ kind: 'approval', id: row.id, name: nameOf(row), product_id: row.product_id });
  ctx.audit({
    ...(reason === undefined ? {} : { reason }),
    details: { operation: row.operation, fingerprint: shownHash(row.payload_hash), ...details },
  });
  const [shown] = await showApprovals(ctx, [row]);
  if (shown === undefined) throw new Error('A row that is shown has an answer');
  return shown;
}

/** What approving it would do. It refuses what approving it refuses: `giveApproval` of the release rule. */
export async function wouldApprove(ctx: ReadContext, input: MainInput<'approval.give'>): Promise<Would> {
  const desk = readingDesk(ctx);
  const person = signedIn(desk, 'ApprovalDetail');
  const row = await findApproval(ctx, input.approval_id);
  const state = row.state.replaceAll('_', ' ');
  if (row.kind === 'standing') {
    throw refuse.state(
      state,
      'It was released under a standing approval and never waited. Stop it instead.',
      'approval.cancel',
    );
  }
  if (row.state !== 'pending') {
    throw refuse.state(state, 'It no longer waits. Ask for the approval again.', 'approval.request');
  }
  if (row.expires_at !== null && row.expires_at <= ctx.now) {
    throw refuse.expired('The request has expired. Ask for the approval again.', {
      operation: 'approval.request',
      screen: 'Approvals',
    });
  }
  if (!showsHash(input.fingerprint, row.payload_hash)) {
    throw new ChangedApprovalError(
      row.id,
      'The page showed another fingerprint. Open the request again.',
      'approval.get',
    );
  }
  const payload = row.payload as ReleasePayload;
  const is = storedAs({ operation: row.operation, payload, payload_hash: row.payload_hash });
  if (is === null) {
    throw new ChangedApprovalError(
      row.id,
      'What is stored is not what was asked for, so nobody can approve it. Ask for the approval again.',
    );
  }
  await checkApprover(desk, person, row);
  if (input.selected_person_ids !== undefined && input.selected_person_ids.length > 0) {
    const ids = [...new Set(input.selected_person_ids)];
    const found = await ctx.trx
      .selectFrom('lead_people')
      .select('id')
      .where('org_id', '=', ctx.orgId)
      .where('id', 'in', ids)
      .execute();
    if (found.length !== ids.length) throw refuse.notFound('person');
  }
  checkFreshSignIn({ name: row.operation }, ctx.caller, payload, ctx.now);
  if (is === 'item') {
    const item = aboutRow(row);
    await checkFit(ctx.trx, ctx.orgId, item, await readFacts(ctx.trx, ctx.orgId, item), ctx.now, {
      holds: true,
    });
  }
  const after = await afterYes(ctx, row);
  if (after === null) throw new Error('A request that waits has something that a yes sets off');
  if (is === 'item' && new Date(after.leaves_at) >= useBy(payload, ctx.now)) {
    throw refuse.guardrail(
      'pacing',
      `The next free slot in this place is ${new Date(after.leaves_at).toISOString()}. Approve it closer to that time.`,
      { operation: 'approval.request', screen: 'ApprovalDetail' },
    );
  }
  const [shown] = await showApprovals(ctx, [row]);
  const from = shown?.account?.handle ?? shown?.mailbox?.address;
  const where = [
    ...(shown?.place == null ? [] : [`to ${shown.place.name}`]),
    ...(from === undefined ? [] : [`from ${from}`]),
  ].join(' ');
  return {
    what: `You approve exactly this${where === '' ? '' : `, ${where}`}: "${shown?.title ?? row.operation}", fingerprint ${shownHash(row.payload_hash)}. ${after.says}`,
  };
}

/** A person's yes for one item. What was asked for runs in this same transaction. */
export async function approve(
  ctx: WriteContext,
  input: MainInput<'approval.give'>,
): Promise<Wire<MainData<'approval.give'>>> {
  const { id } = await findApproval(ctx, input.approval_id);
  if (input.selected_person_ids !== undefined) {
    const before = await findApproval(ctx, id);
    if (
      before.record_kind === 'sequence' &&
      before.record_id !== null &&
      before.breakpoint === 'new_person'
    ) {
      const kept = new Set(input.selected_person_ids);
      const enrolled = await ctx.trx
        .selectFrom('sequence_enrollments')
        .select('lead_person_id')
        .where('org_id', '=', ctx.orgId)
        .where('sequence_id', '=', before.record_id)
        .where('state', 'in', ['scheduled', 'waiting', 'held'])
        .execute();
      for (const { lead_person_id } of enrolled) {
        if (!kept.has(lead_person_id)) {
          await ctx.call('outreach.sequence_remove', {
            sequence_id: before.record_id,
            person_id: lead_person_id,
          });
        }
      }
    }
  }
  await giveApproval(deskOf(ctx), { approval_id: id, fingerprint: input.fingerprint });
  const { operation } = await ctx.runApproved(id);
  const row = await findApproval(ctx, id);
  const approval = await done(ctx, row, {
    leaves_at: row.leaves_at?.toISOString() ?? null,
    channel: row.decided_channel,
  });
  // The row of what is sent later stays `approved` until it left. Any other act was made with the yes.
  if (row.state !== 'approved' || row.leaves_at === null) {
    return { approval, starts: { operation, leaves_at: null, paused: null, says: 'It was done at once.' } };
  }
  const paused = await heldBy(ctx, row);
  const when = row.leaves_at <= ctx.now ? 'now' : `at ${row.leaves_at.toISOString()}`;
  return {
    approval,
    starts: {
      operation,
      leaves_at: row.leaves_at,
      paused,
      says:
        paused === null
          ? `It leaves ${when}, and nothing else does.`
          : `It waits while this is on, and leaves once it is over: ${paused}`,
    },
  };
}

export async function sendBack(
  ctx: WriteContext,
  { approval_id, note }: MainInput<'approval.send_back'>,
): Promise<ShownApproval> {
  const { id } = await findApproval(ctx, approval_id);
  return done(ctx, await sendBackApproval(deskOf(ctx), { approval_id: id, note }), {}, note);
}

/** Withdraws a request, or stops an item that has not left. Its work waits for a yes again. */
export async function cancel(
  ctx: WriteContext,
  { approval_id, reason }: MainInput<'approval.cancel'>,
): Promise<ShownApproval> {
  const before = await findApproval(ctx, approval_id);
  const row = await cancelApproval(deskOf(ctx), {
    approval_id: before.id,
    ...(reason === undefined ? {} : { reason }),
  });
  return done(ctx, row, { kind: row.kind, state_before: before.state }, reason);
}
