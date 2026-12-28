/**
 * The second reading of an item that would leave under a standing approval, and the release that follows it.
 * Chapter 22 section 10.1. The model is asked outside every transaction. What its answer released runs after the
 * answer is stored, each as the operation that was asked for.
 */
import { secondReader } from '@superseo/api-contract/manifest/model-tasks';
import type { Trx } from '@superseo/db';
import type { SecondReading } from '@superseo/guardrails';
import { sql } from 'kysely';
import { z } from 'zod';
import { deskFor, finishReading, giveUpReading, readStanding, spend } from '../api.ts';
import type { JobContext } from '../context.ts';
import { defineJob } from '../define.ts';
import { type AnsweredMail, answeredMail } from '../release/answered-mail.ts';
import { errorText } from '../runner.ts';

const jobKind = 'release.second_reader';

export default defineJob({
  kind: jobKind,
  payload: z.object({ org_id: z.uuid(), draft_version_id: z.uuid(), standing_approval_id: z.uuid() }),
  async run(ctx, { org_id, draft_version_id, standing_approval_id }) {
    const { inOrg, ports, hard, pipeline, log } = ctx;
    const about = await inOrg(org_id, async (call) => {
      const waits = await call.trx
        .selectFrom('approvals as a')
        .innerJoin('draft_versions as v', 'v.id', 'a.draft_version_id')
        .innerJoin('drafts as d', 'd.id', 'v.draft_id')
        .select('a.id')
        .where('a.org_id', '=', org_id)
        .where('a.state', '=', 'pending')
        .where('a.draft_version_id', '=', draft_version_id)
        .where('a.held_under_id', '=', standing_approval_id)
        .where('a.second_reader', '=', 'not_run')
        // Empty once it was given up: a person was asked then.
        .where('d.second_reader_since', 'is not', null)
        .executeTakeFirst();
      if (waits === undefined) return null;
      const { sentence } = await readStanding(deskFor(call, ports.machines, hard), standing_approval_id);
      const standing = await call.trx
        .selectFrom('standing_approvals')
        .select(['state', 'budget_cents', 'spent_cents', 'spent_part_micros'])
        .where('org_id', '=', org_id)
        .where('id', '=', standing_approval_id)
        .executeTakeFirst();
      const remaining_micros =
        standing === undefined
          ? 0
          : Number(standing.budget_cents) * 10_000 -
            (Number(standing.spent_cents) * 10_000 + Number(standing.spent_part_micros));
      const { rows: prior } = await sql<{ cost_micros: string }>`
        select coalesce(sum(mc.cost_micros), 0)::text as cost_micros
        from approvals a
        join model_calls mc on mc.org_id = a.org_id and mc.id = a.second_reader_call_id
        where a.org_id = ${org_id}
          and a.draft_version_id = ${draft_version_id}
          and a.held_under_id = ${standing_approval_id}
          and mc.task = 'reviewer.second'
      `.execute(call.trx);
      const spent_on_reading = Number(prior[0]?.cost_micros ?? 0);
      return {
        scope: sentence,
        mail: await answeredMail(call.trx, draft_version_id),
        standing_state: standing?.state ?? null,
        remaining_micros,
        spent_on_reading,
      };
    });
    if (about !== null) {
      const { scope, mail, standing_state, remaining_micros, spent_on_reading } = about;
      // Do not invoke the model or retry daily when the standing approval is inactive, its budget is spent,
      // or this reading already reached the non-resetting per-reading ceiling ($0.03).
      if (standing_state !== 'active') {
        await inOrg(org_id, (call) =>
          giveUpReading(
            deskFor(call, ports.machines, hard),
            { draft_version_id, standing_approval_id },
            'The standing approval is no longer active.',
          ),
        );
        log.info(
          { draft_version_id, standing_state },
          'Skipped second reader for inactive standing approval',
        );
      } else if (remaining_micros <= 0) {
        await inOrg(org_id, async (call) => {
          const desk = deskFor(call, ports.machines, hard);
          await spend(desk, standing_approval_id, 0);
          await giveUpReading(
            desk,
            { draft_version_id, standing_approval_id },
            'The standing approval budget is spent.',
          );
        });
        log.info({ draft_version_id }, 'Skipped second reader because standing approval budget is spent');
      } else if (spent_on_reading >= secondReader.budget_micros) {
        await inOrg(org_id, (call) =>
          giveUpReading(
            deskFor(call, ports.machines, hard),
            { draft_version_id, standing_approval_id },
            'The second reader budget ceiling ($0.03) was reached.',
          ),
        );
        log.info({ draft_version_id, spent_on_reading }, 'Skipped second reader at per-reading ceiling');
      } else {
        const { cost_micros, ...reading } = await readOnce(ctx, { org_id, draft_version_id, scope, mail });
        const { retry_at } = await inOrg(org_id, async (call) => {
          const desk = deskFor(call, ports.machines, hard);
          // Before the item is judged: with the reading that uses up the budget the standing approval pauses
          // itself, and the item becomes an ordinary request (23 section 12.1, condition 4).
          await spend(desk, standing_approval_id, cost_micros);
          return finishReading(desk, { draft_version_id, standing_approval_id }, reading);
        });
        log.info({ draft_version_id, said: reading.said, retry_at }, 'Read again');
      }
    }
    // Read from the rows and not from this run's answer: a try that stopped in between is finished by the next.
    const released = await inOrg(org_id, ({ trx }) =>
      releasedOf(trx, org_id, draft_version_id, standing_approval_id),
    );
    for (const id of released) {
      const answer = await pipeline.runApproved(
        { kind: 'job', server: 'main', channel: null, orgId: org_id, jobKind },
        id,
      );
      // It ran already, or a person or a pause was faster. The audit row says which.
      if (answer.status === 'refused') {
        log.info({ approval_id: id, reason: answer.refusal.reason }, 'A released item did not run');
      }
    }
  },
  /** Its requests waited in silence. From now on a person is asked. */
  async gaveUp({ inOrg, ports, hard }, { org_id, draft_version_id, standing_approval_id }) {
    await inOrg(org_id, (call) =>
      giveUpReading(deskFor(call, ports.machines, hard), { draft_version_id, standing_approval_id }),
    );
  },
});

/** One reading. Whatever keeps it from running is `not_run`, for which there is a rule: the job does not fail. */
async function readOnce(
  { inOrg, ports, log }: JobContext,
  about: { org_id: string; draft_version_id: string; scope: string; mail: AnsweredMail | null },
): Promise<SecondReading> {
  const { org_id, draft_version_id, scope, mail } = about;
  const failed = (reason: string) => (error: unknown) => {
    log.error({ draft_version_id, error: errorText(error) }, reason);
    return { said: 'not_run', reason, words: [], cost_micros: 0 } as const;
  };
  const answered = await (mail?.read(ports.files) ?? Promise.resolve(null)).catch(
    failed('The mail that it answers could not be read'),
  );
  if (answered !== null && 'said' in answered) return answered;
  return ports.guardrails
    .readAgain((work) => inOrg(org_id, work), {
      draft_version_id,
      scope,
      answered: answered === null ? [] : [answered],
    })
    .catch(failed('The second reader could not run'));
}

const releasedOf = async (trx: Trx, orgId: string, versionId: string, standingId: string) =>
  (
    await trx
      .selectFrom('approvals')
      .select('id')
      .where('org_id', '=', orgId)
      .where('state', '=', 'approved')
      .where('kind', '=', 'standing')
      .where('draft_version_id', '=', versionId)
      .where('standing_approval_id', '=', standingId)
      .where('second_reader', '=', 'agreed')
      .orderBy('created_at')
      .execute()
  ).map(({ id }) => id);
