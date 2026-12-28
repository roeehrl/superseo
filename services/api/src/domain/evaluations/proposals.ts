/**
 * The proposals of the learning ledger that a comparison is for. A proposal points at the last run about the
 * version that carries it out, because a won one opens the gate for seven days and a proposal may wait for ninety.
 * Chapter 16 section 11.2, chapter 21 section 21.
 */
import { refuse } from '@superseo/api-contract/ops';
import { sql } from 'kysely';
import type { ReadContext, WriteContext } from '../../context.ts';

export interface WaitingProposal {
  id: string;
  state: 'proposed' | 'comparing' | 'compared';
}
interface Found {
  id: string;
  state: string;
  is_running: boolean;
  has_failed: boolean;
  /** The version came from it, or its last comparison was about the version. */
  is_behind: boolean;
}

/** Whether a proposal can go into a new run: it was in none, its run could not finish, or it is this version's. */
const waits = ({ state, is_running, has_failed, is_behind }: Found): boolean =>
  state === 'proposed' ||
  ((state === 'comparing' || state === 'compared') && !is_running && (has_failed || is_behind));

/** Those that are named, and those behind the version, which nobody has to name again. */
export async function readWaiting(
  ctx: ReadContext,
  about: {
    named: readonly string[];
    instructionVersionId: string | null;
    playbookVersionId: string | null;
  },
): Promise<WaitingProposal[]> {
  const { named, instructionVersionId, playbookVersionId } = about;
  const { rows } = await sql<Found>`
    select * from (
      select l.id, l.state, l.created_at,
        coalesce(e.id is not null and e.finished_at is null, false) as is_running,
        e.failed_reason is not null as has_failed,
        coalesce(l.id = (select v.proposal_id from instruction_versions v
            where v.id = ${instructionVersionId}::uuid), false)
          or coalesce(e.candidate ->> 'playbook_version_id' = ${playbookVersionId}::text, false)
          or coalesce(e.candidate ->> 'instruction_version_id' = ${instructionVersionId}::text, false) as is_behind
      from learning_proposals l left join eval_runs e on e.id = l.eval_run_id
      where l.org_id is null
    ) as l
    where l.is_behind or l.id = any (${[...named]}::uuid[])
    order by l.created_at, l.id`.execute(ctx.trx);
  for (const id of named) {
    const row = rows.find((one) => one.id === id);
    if (row === undefined) throw refuse.invalid('proposal_ids', `The platform has no proposal ${id}.`);
    if (waits(row)) continue;
    const why = row.is_running
      ? 'is in a comparison that is still running.'
      : row.state === 'compared' || row.state === 'comparing'
        ? 'was compared for another version. Name it in a draft of this one to carry it out here.'
        : 'is not waiting for a comparison.';
    throw refuse.state(row.state.replace('_', ' '), `The proposal ${id} ${why}`, 'review.get');
  }
  return rows.flatMap((row) =>
    waits(row) ? [{ id: row.id, state: row.state as WaitingProposal['state'] }] : [],
  );
}

/** Has them wait for this run. One that was compared stays so: the run that it points at says how it stands. */
export async function tieToRun(
  ctx: WriteContext,
  proposals: readonly WaitingProposal[],
  evalRunId: string,
): Promise<void> {
  for (const { id, state } of proposals) {
    if (state === 'proposed') {
      await ctx.transition({
        table: 'learning_proposals',
        id,
        to: 'comparing',
        set: { eval_run_id: evalRunId },
      });
      continue;
    }
    await ctx.trx
      .updateTable('learning_proposals')
      .set({ eval_run_id: evalRunId })
      .where('id', '=', id)
      .execute();
  }
}
