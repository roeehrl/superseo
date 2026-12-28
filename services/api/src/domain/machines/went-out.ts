/** Whether something of a record already left the platform, which closes the undo of a decision. */
import { sql } from 'kysely';
import type { InOrg } from './in-org.ts';

/**
 * A task went out when it is leaving now, when it has a placement, or when a send of its approval was made.
 * A task that is `done` and sent nothing, such as a connection that was made, did not go out.
 */
export async function taskWentOut(at: InOrg, ids: readonly string[]): Promise<boolean> {
  if (ids.length === 0) return false;
  const { rows } = await sql<{ out: boolean }>`
    select exists (select from tasks where org_id = ${at.orgId} and id = any(${ids}) and state = 'sending')
      or exists (select from placements where org_id = ${at.orgId} and task_id = any(${ids}))
      or exists (select from approvals where org_id = ${at.orgId} and task_id = any(${ids})
        and (state = 'used' or sends_done > 0 or sending_since is not null))
      or exists (select from drafts where org_id = ${at.orgId} and task_id = any(${ids}) and state = 'sent') as out`.execute(
    at.trx,
  );
  return rows[0]?.out ?? false;
}

export async function tasksOfPlanItem(at: InOrg, id: string): Promise<string[]> {
  const rows = await at.trx
    .selectFrom('tasks')
    .select('id')
    .where('org_id', '=', at.orgId)
    .where('plan_item_id', '=', id)
    .execute();
  return rows.map((row) => row.id);
}

export async function tasksOfCampaign(at: InOrg, id: string): Promise<string[]> {
  const rows = await at.trx
    .selectFrom('tasks')
    .select('id')
    .where('org_id', '=', at.orgId)
    .where('campaign_id', '=', id)
    .execute();
  return rows.map((row) => row.id);
}

/** The tasks that a revision added name it as the record they are about. */
export async function tasksOfRevision(at: InOrg, id: string): Promise<string[]> {
  const rows = await at.trx
    .selectFrom('tasks')
    .select('id')
    .where('org_id', '=', at.orgId)
    .where('record_kind', '=', 'revision')
    .where('record_id', '=', id)
    .execute();
  return rows.map((row) => row.id);
}

/** A campaign also sends by its sequences, whose messages belong to no task. */
export async function campaignWentOut(at: InOrg, id: string): Promise<boolean> {
  const { rows } = await sql<{ out: boolean }>`
    select exists (select from placements where org_id = ${at.orgId} and campaign_id = ${id})
      or exists (select from approvals where org_id = ${at.orgId} and campaign_id = ${id} and (state = 'used' or sends_done > 0))
      or exists (select from sequence_messages m join sequences s on s.org_id = m.org_id and s.id = m.sequence_id
        where m.org_id = ${at.orgId} and s.campaign_id = ${id} and m.sent_at is not null) as out`.execute(
    at.trx,
  );
  return (rows[0]?.out ?? false) || taskWentOut(at, await tasksOfCampaign(at, id));
}

/** A round that was opened with the set, whatever became of it. */
export async function roundOpened(at: InOrg, promptSetId: string): Promise<boolean> {
  const row = await at.trx
    .selectFrom('sample_rounds')
    .select('id')
    .where('org_id', '=', at.orgId)
    .where('prompt_set_id', '=', promptSetId)
    .where('opened_at', 'is not', null)
    .limit(1)
    .executeTakeFirst();
  return row !== undefined;
}
