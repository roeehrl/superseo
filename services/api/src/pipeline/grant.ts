/**
 * The proof that the release step answered. Chapter 01 section 3.1.
 *
 * `run` of a `person` line needs one, and only `mintGrant` makes one. Only src/pipeline/release.ts imports
 * it, which test/structure.test.ts checks: after `ReleasePort.decide` answered `released`, and after
 * `ReleasePort.redeem` answered with a row that a person approved.
 */
import type { ApprovedItem } from '@superseo/api-contract/ports';

declare const minted: unique symbol;

export interface ReleaseGrant {
  readonly [minted]: true;
  readonly approval_id: string;
}

const grants = new WeakMap<object, string>();

export function mintGrant(item: ApprovedItem): ReleaseGrant {
  const grant = Object.freeze({ approval_id: item.approval_id }) as ReleaseGrant;
  grants.set(grant, item.payload_hash);
  return grant;
}

export function assertGrant(grant: ReleaseGrant, item: ApprovedItem): void {
  if (grants.get(grant) !== item.payload_hash || grant.approval_id !== item.approval_id) {
    throw new Error('A person line can run only under the approval that the release step answered with');
  }
  // One yes is for one effect.
  grants.delete(grant);
}
