/** What the worker leaves of a comparison, for the tests of the groups that stand on one. */
import type { TestApp } from '@superseo/api/testing';
import { json } from '@superseo/db';
import type { CaseResult } from '@superseo/llm';

export const asPlatform = <T>(
  app: TestApp,
  work: Parameters<typeof app.owner.transaction<T>>[1],
): Promise<T> => app.owner.transaction({ kind: 'job', app: 'admin' }, work);

const side = (passed: boolean, ms = 1000, costMicros = 200): CaseResult['candidate'] => ({
  passed,
  tries: [0, 1, 2].map((again) => ({ passed, notes: [], costMicros, ms: ms + again })),
});

/** A case that both sides ran. */
export const result = (
  key: string,
  candidate: boolean,
  baseline: boolean | null = null,
  more: Partial<Pick<CaseResult, 'mustPass' | 'compared'>> & { ms?: number; costMicros?: number } = {},
): CaseResult => ({
  key,
  mustPass: more.mustPass ?? false,
  candidate: side(candidate, more.ms, more.costMicros),
  baseline: baseline === null ? null : side(baseline),
  compared: more.compared ?? null,
});

/** Ends a run as the worker does, now or at another moment. */
export async function finish(
  app: TestApp,
  id: string,
  results: readonly CaseResult[],
  ended: { passed?: boolean; won?: boolean | null; at?: Date; failed?: string; cost?: number } = {},
): Promise<void> {
  const part = (list: readonly boolean[]) => `${list.filter(Boolean).length / Math.max(1, list.length)}`;
  const baselines = results.flatMap(({ baseline }) => (baseline === null ? [] : [baseline.passed]));
  const compared = (word: string) => results.filter((one) => one.compared === word).length;
  await asPlatform(app, (trx) =>
    trx
      .updateTable('eval_runs')
      .set({
        case_results: json(results) as never,
        finished_at: ended.at ?? app.clock.now(),
        duration_ms: 90_000,
        cost_micros: ended.cost ?? 6000,
        ...(ended.failed === undefined
          ? {
              passed: ended.passed ?? true,
              won: ended.won ?? null,
              score: part(results.map(({ candidate }) => candidate.passed)),
              baseline_score: baselines.length === 0 ? null : part(baselines),
              wins: compared('win'),
              losses: compared('loss'),
              ties: compared('tie'),
              must_pass_failures: results.filter((one) => one.mustPass && !one.candidate.passed).length,
            }
          : { failed_reason: ended.failed }),
      })
      .where('id', '=', id)
      .execute(),
  );
}
