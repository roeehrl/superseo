/** One act for one key. Chapter 01 section 9 and chapter 27 section 17. */
import { leaveOut, mapTagged, type OperationContract, refuse, wire } from '@superseo/api-contract/ops';
import type { Answer } from '@superseo/api-contract/primitives';
import { json, type Trx } from '@superseo/db';
import { sql } from 'kysely';

export interface KeyedCall {
  readonly app: 'app' | 'admin';
  readonly orgId: string | null;
  readonly caller: string;
  readonly key: string;
  readonly operation: string;
  readonly bodyHash: Buffer;
}

interface Kept {
  operation: string;
  body_hash: Buffer;
  answer: unknown;
  expires_at: Date;
}

/** The admin role has no way into the table of an organization's keys, so all of its keys are without one. */
const inTable = (call: KeyedCall): boolean => call.app === 'app' && call.orgId !== null;

/**
 * Waits for a call with the same key that is still running, and answers what it answered. Undefined for a
 * new key.
 */
export async function keptAnswer(trx: Trx, call: KeyedCall, now: Date): Promise<Answer<unknown> | undefined> {
  const lock = JSON.stringify([call.app, call.orgId, call.caller, call.key]);
  await sql`select pg_advisory_xact_lock(hashtextextended(${lock}, 0))`.execute(trx);
  const found = inTable(call)
    ? await sql<Kept>`
        select operation, body_hash, answer, expires_at from idempotency_keys
        where org_id = ${call.orgId} and app = 'app' and caller = ${call.caller} and key = ${call.key}`.execute(
        trx,
      )
    : await sql<Kept>`
        select operation, body_hash, answer, expires_at
        from app.answer_without_org(${call.caller}, ${call.key})`.execute(trx);
  const kept = found.rows[0];
  if (kept === undefined || kept.expires_at <= now) return undefined;
  if (kept.operation !== call.operation || !kept.body_hash.equals(call.bodyHash)) {
    throw refuse.invalid(
      'idempotency_key',
      'This key was used for another call. Use a new key for new input.',
    );
  }
  return kept.answer as Answer<unknown>;
}

export async function keepAnswer(
  trx: Trx,
  call: KeyedCall,
  contract: OperationContract,
  answer: Answer<unknown>,
): Promise<void> {
  const stored = json(wire(withoutShownOnce(contract, answer)));
  if (inTable(call)) {
    await sql`
      insert into idempotency_keys (org_id, app, caller, key, operation, body_hash, answer)
      values (${call.orgId}, 'app', ${call.caller}, ${call.key}, ${call.operation}, ${call.bodyHash}, ${stored})
      on conflict (org_id, app, caller, key) do update
        set operation = excluded.operation, body_hash = excluded.body_hash, answer = excluded.answer,
          created_at = excluded.created_at, expires_at = excluded.expires_at`.execute(trx);
    return;
  }
  await sql`select app.keep_answer_without_org(
    ${call.caller}, ${call.key}, ${call.operation}, ${call.bodyHash}, ${stored})`.execute(trx);
}

function withoutShownOnce(contract: OperationContract, answer: Answer<unknown>): Answer<unknown> {
  if (!('data' in answer) || answer.data === undefined) return answer;
  return {
    ...answer,
    data: mapTagged(contract.output, answer.data, (tag, value) =>
      tag.kind === 'shown_once' ? leaveOut : value,
    ),
  };
}
