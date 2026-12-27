/** The organization that a record is read in. The index begins with it, so every query names it (02 section 4). */
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';

/** What a query needs. The context of a handler has both. */
export interface InOrg {
  readonly trx: Trx;
  readonly orgId: string;
}

/** For a call of a port, which on the admin server may be about no organization. */
export function inOrgOf({ trx, orgId, operation }: PortCall<Trx>): InOrg {
  if (orgId === null) throw new Error(`${operation} works in no organization`);
  return { trx, orgId };
}
