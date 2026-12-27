/**
 * What became of an approved deletion, where whoever asked for it reads it: AccessLog of the organization, or
 * AdminRecords for a customer that the platform removes. Chapter 19 section 24 step 7, chapter 24 section 13. Ids,
 * names and counts, and nothing of what was deleted.
 */
import type { PortCall } from '@superseo/api-contract/ports';
import { type JsonObject, json, type Trx } from '@superseo/db';
import { sql } from 'kysely';
import type { JobContext } from '../context.ts';
import type { AskedDeletion } from './deletions.ts';

export interface DeletionStep {
  /**
   * `deleted`: what was removed, at the time of the row. `waits`: not yet, and why. `failed`: after the last try.
   * `access_stays`: what a person still has to end at a provider.
   */
  readonly step: 'deleted' | 'waits' | 'failed' | 'access_stays';
  readonly details: JsonObject;
}

/** One row for each approval, step and cause of a wait, however often the job runs. */
export async function logDeletion(
  ctx: Pick<JobContext, 'inOrg' | 'asPlatform' | 'kind'>,
  { org_id, approval_id }: { readonly org_id: string; readonly approval_id: string },
  asked: AskedDeletion,
  { step, details }: DeletionStep,
  /** Where the row outlives the organization. */
  forPlatform = asked.of === 'organization' && asked.operation === 'customer.delete',
): Promise<void> {
  const operation = asked.of === 'organization' ? asked.operation : 'org.data_delete';
  const all = { ...details, approval_id, step };
  const same = json({ approval_id, step, ...('waits_for' in all ? { waits_for: all.waits_for } : {}) });
  const write = async ({ trx }: PortCall<Trx>) => {
    const { rows } = await sql`
      select from audit_log
      where operation = ${operation} and job_kind = ${ctx.kind} and details @> ${same}
        and ${forPlatform ? sql`org_id is null and about_org_id = ${org_id}` : sql`org_id = ${org_id}`}
      limit 1`.execute(trx);
    // Each time that it failed for good is a failure of its own: a person had it tried again.
    if (rows.length > 0 && step !== 'failed') return;
    const outcome = step === 'waits' ? 'refused' : step === 'failed' ? 'failed' : 'ok';
    await trx
      .insertInto('audit_log')
      .values({
        ...(forPlatform ? { org_id: null, about_org_id: org_id } : { org_id }),
        operation,
        effect: 'DANGER',
        record_kind: 'organization',
        record_id: org_id,
        caller_kind: 'job',
        job_kind: ctx.kind,
        outcome,
        refusal_reason: outcome === 'refused' ? 'state' : null,
        details: json(all),
      })
      .execute();
  };
  await (forPlatform ? ctx.asPlatform(write) : ctx.inOrg(org_id, write));
}
