/** Whether something of a record already left the platform, which closes the undo of a decision. */
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';

/**
 * A task went out when it is leaving now, when it has a placement, or when a send of its approval was made.
 * A task that is `done` and sent nothing, such as a connection that was made, did not go out.
 */
export async function taskWentOut(trx: Trx, ids: readonly string[]): Promise<boolean> {
  if (ids.length === 0) return false;
  const { rows } = await sql<{ out: boolean }>`
    select exists (select from tasks where id = any(${ids}) and state = 'sending')
      or exists (select from placements where task_id = any(${ids}))
      or exists (select from approvals where task_id = any(${ids})
        and (state = 'used' or sends_done > 0 or sending_since is not null))
      or exists (select from drafts where task_id = any(${ids}) and state = 'sent') as out`.execute(trx);
  return rows[0]?.out ?? false;
}

export async function tasksOfPlanItem(trx: Trx, id: string): Promise<string[]> {
  const rows = await trx.selectFrom('tasks').select('id').where('plan_item_id', '=', id).execute();
  return rows.map((row) => row.id);
}

export async function tasksOfCampaign(trx: Trx, id: string): Promise<string[]> {
  const rows = await trx.selectFrom('tasks').select('id').where('campaign_id', '=', id).execute();
  return rows.map((row) => row.id);
}

/** The tasks that a revision added name it as the record they are about. */
export async function tasksOfRevision(trx: Trx, id: string): Promise<string[]> {
  const rows = await trx
    .selectFrom('tasks')
    .select('id')
    .where('record_kind', '=', 'revision')
    .where('record_id', '=', id)
    .execute();
  return rows.map((row) => row.id);
}

/** A campaign also sends by its sequences, whose messages belong to no task. */
export async function campaignWentOut(trx: Trx, id: string): Promise<boolean> {
  const { rows } = await sql<{ out: boolean }>`
    select exists (select from placements where campaign_id = ${id})
      or exists (select from approvals where campaign_id = ${id} and (state = 'used' or sends_done > 0))
      or exists (select from sequence_messages m join sequences s on s.org_id = m.org_id and s.id = m.sequence_id
        where s.campaign_id = ${id} and m.sent_at is not null) as out`.execute(trx);
  return (rows[0]?.out ?? false) || taskWentOut(trx, await tasksOfCampaign(trx, id));
}

/** A round that was opened with the set, whatever became of it. */
export async function roundOpened(trx: Trx, promptSetId: string): Promise<boolean> {
  const row = await trx
    .selectFrom('sample_rounds')
    .select('id')
    .where('prompt_set_id', '=', promptSetId)
    .where('opened_at', 'is not', null)
    .limit(1)
    .executeTakeFirst();
  return row !== undefined;
}
