/**
 * The release step. Chapter 01 section 3.1 and chapter 23 section 12. This file alone makes a grant, and so
 * it alone can start the effect of a `person` line.
 */
import { RefusedError, refuse } from '@superseo/api-contract/ops';
import type { PortCall, Ports, Redeemed, ReleaseDecision, ReleaseItem } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import type { WriteContext } from '../context.ts';
import type { PersonHandler } from '../declare.ts';
import { mintGrant } from './grant.ts';

type ReleasePort = Ports<Trx>['release'];

/**
 * What is stored is not what was asked for, not what was approved, or not what the page of the person showed. The
 * refusal undoes the transaction, so the pipeline then closes what can never run and writes the security event in
 * one of its own (24 section 13).
 */
export class ChangedApprovalError extends RefusedError {
  readonly approvalId: string;

  constructor(approvalId: string, text: string, next?: string) {
    super(refuse.state('changed', text, next).refusal);
    this.name = 'ChangedApprovalError';
    this.approvalId = approvalId;
  }
}

/** Asks the release step about one item, and makes the effect only when it answered `released`. */
export async function release(
  port: ReleasePort,
  call: PortCall<Trx>,
  ctx: WriteContext,
  handler: PersonHandler,
  item: ReleaseItem,
): Promise<{ decision: ReleaseDecision; data?: unknown }> {
  const decision = await port.decide(call, item);
  if (decision.outcome !== 'released') return { decision };
  return { decision, data: await handler.run(ctx, decision.item, mintGrant(decision.item)) };
}

export const redeem = (port: ReleasePort, call: PortCall<Trx>, approvalId: string): Promise<Redeemed> =>
  port.redeem(call, approvalId);

/** Makes the effect of a request that a person approved, after `redeem` answered with it. */
export async function runRedeemed(
  ctx: WriteContext,
  handler: PersonHandler,
  redeemed: Redeemed,
): Promise<unknown> {
  return handler.run(ctx, redeemed.item, mintGrant(redeemed.item));
}
