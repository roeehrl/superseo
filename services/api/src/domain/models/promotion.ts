/** Whether a version of a route may be made active, and what is still missing. Chapter 26 section 7.4. */
import { isDeepStrictEqual } from 'node:util';
import { agentTypeKeys } from '@superseo/api-contract/manifest/agents';
import { type ModelTaskKey, modelTask } from '@superseo/api-contract/manifest/model-tasks';
import { mayPromote, type Pair, summarizeShadow } from '@superseo/llm';
import { sql } from 'kysely';
import type { ReadContext } from '../../context.ts';
import { type RouteRow, readRow, routeRows } from './rows.ts';

const passHoldsMs = 7 * 86_400_000;

/** Below so many graded requests a shadow run says nothing, as `summarizeShadow` of packages/llm has it. */
export const fewestGraded = 20;

/** Their calls hold mail, or are made beside the agent's own work and never offered for sampling. */
const neverSampled: readonly ModelTaskKey[] = [
  'sorter.classify',
  'orchestrator.generalize',
  'chat.summarize',
  'decide.judge',
];

/**
 * Whether the live calls of a task can be sampled: those that an agent's run makes for an organization, and
 * none with mail in it (22 section 16.8). The rule is that of `mayPromote`, and a test holds the two together.
 */
export const canBeShadowed = (task: ModelTaskKey): boolean =>
  !neverSampled.includes(task) &&
  modelTask(task).run_by.some((runner) => (agentTypeKeys as readonly string[]).includes(runner));

export interface Missing {
  place: number;
  provider: string;
  model: string;
  needs: 'evaluation' | 'shadow_run';
  why: string;
  can_be_overridden: boolean;
  eval_run_id: string | null;
}

export interface Promotion {
  /** The last whole run of the suite for each pair, by its place. */
  runs: (string | null)[];
  missing: Missing[];
}

type Candidate = Pick<RouteRow, 'task' | 'org_id' | 'kind' | 'pairs' | 'rules'>;

const sameRoute = (a: Pick<Candidate, 'kind' | 'pairs' | 'rules'>, b: typeof a) =>
  a.kind === b.kind && isDeepStrictEqual(a.pairs, b.pairs) && isDeepStrictEqual(a.rules, b.rules);
const samePair = (a: Pair, b: Pair) =>
  a.provider === b.provider && a.model === b.model && isDeepStrictEqual(a.settings, b.settings);

/** The shadow runs that had a version of the platform's route as their candidate, the last first. */
async function shadowsOf(ctx: ReadContext, task: ModelTaskKey) {
  const runs = await ctx.trx
    .selectFrom('shadow_runs')
    .select(['id', 'candidate_route_id'])
    .where('task', '=', task)
    .where('candidate_route_id', 'is not', null)
    .orderBy('started_at', 'desc')
    .orderBy('id')
    .execute();
  const ids = runs.flatMap(({ candidate_route_id }) => candidate_route_id ?? []);
  if (ids.length === 0) return [];
  const routes = (await routeRows(ctx, null).where('r.id', 'in', ids).execute()).map(readRow);
  return runs.flatMap(({ id, candidate_route_id }) => {
    const route = routes.find((one) => one.id === candidate_route_id);
    return route === undefined ? [] : [{ id, route }];
  });
}

/** What the grades of a shadow run say of the answers that one pair of the candidate gave. */
async function gradesOf(ctx: ReadContext, shadowRunId: string, pair: Pair) {
  const { rows } = await sql<{ graded: number; wins: number; losses: number }>`
    select count(*)::int as graded,
      (count(*) filter (where s.grade <> 'same' and (s.grade = 'first') = s.candidate_was_first))::int as wins,
      (count(*) filter (where s.grade <> 'same' and (s.grade = 'first') <> s.candidate_was_first))::int as losses
    from shadow_calls s
    join model_calls c on c.id = s.candidate_call_id and c.created_at = s.candidate_call_at
    where s.shadow_run_id = ${shadowRunId} and s.grade is not null
      and c.provider = ${pair.provider} and c.model = ${pair.model}`.execute(ctx.trx);
  const { graded, wins, losses } = rows[0] ?? { graded: 0, wins: 0, losses: 0 };
  // The whole range of 95% lies under a half, as `summarizeShadow` of packages/llm says that one is lost.
  const isLost = graded >= fewestGraded && losses - wins > 1.96 * Math.sqrt(wins + losses);
  return { graded, isLost };
}

/**
 * Why the shadow runs of the task do not carry a pair of this version. A run is of a route: it carries the
 * version it tried as a whole, with the pairs that only stand by. On another route a pair has to have answered
 * by itself, because the first pair answers nearly every request (22 section 16.8).
 */
async function shadowLacks(
  ctx: ReadContext,
  row: Candidate,
  pair: Pair,
  runs: Awaited<ReturnType<typeof shadowsOf>>,
): Promise<string | null> {
  const own = runs.find(({ route }) => sameRoute(route, row));
  if (own !== undefined) {
    const { verdict, graded } = await summarizeShadow(ctx.trx, own.id);
    if (verdict === 'lost') return 'The candidate lost its shadow run';
    // A result from too few requests is not read (18b section 5.10).
    return verdict === 'too_few'
      ? `The shadow run of this candidate needs ${fewestGraded - graded} more graded requests`
      : null;
  }
  let most = 0;
  for (const { id } of runs.filter(({ route }) => route.pairs.some((one) => samePair(one, pair)))) {
    const { graded, isLost } = await gradesOf(ctx, id, pair);
    if (isLost) return 'The answers of this pair lost the shadow run of another version';
    if (graded >= fewestGraded) return null;
    most = Math.max(most, graded);
  }
  return `This pair answered ${most} graded requests in a shadow run of another version, and it takes ${fewestGraded}`;
}

/** Points 1 to 4 of the gate alone, from the run that `mayPromote` found. */
async function passedItsSuite(ctx: ReadContext, evalRunId: string): Promise<boolean> {
  const run = await ctx.trx
    .selectFrom('eval_runs')
    .select(['passed', 'must_pass_failures', 'finished_at'])
    .where('id', '=', evalRunId)
    .executeTakeFirstOrThrow();
  return (
    run.passed === true &&
    run.must_pass_failures === 0 &&
    run.finished_at !== null &&
    ctx.now.getTime() - run.finished_at.getTime() <= passHoldsMs
  );
}

/**
 * Every pair of the version is asked for, not the first alone: each of them serves work when those before it
 * are down, and none may do that which fails a case that must pass.
 */
export async function readPromotion(ctx: ReadContext, row: Candidate): Promise<Promotion> {
  const { task } = row;
  const shadows = row.org_id === null && canBeShadowed(task) ? await shadowsOf(ctx, task) : [];
  const runs: (string | null)[] = [];
  const missing: Missing[] = [];
  for (const [place, pair] of row.pairs.entries()) {
    const { provider, model, settings } = pair;
    const ask = { task, provider, model, settings, instructionVersionId: null, now: ctx.now };
    const asked = await mayPromote(ctx.trx, ask);
    runs.push(asked.evalRunId);
    const lacks = async (needs: Missing['needs'], why: string) => {
      const forced = await mayPromote(ctx.trx, { ...ask, overrideReason: 'asked' });
      const about = { place, provider, model, needs, why };
      missing.push({ ...about, can_be_overridden: forced.allowed, eval_run_id: asked.evalRunId });
    };
    if (!asked.allowed) {
      // A shadow run is always held against the platform's route, so none is asked of an organization's own.
      const isShadowLeft = asked.evalRunId !== null && (await passedItsSuite(ctx, asked.evalRunId));
      if (isShadowLeft && row.org_id !== null) continue;
      await lacks(isShadowLeft ? 'shadow_run' : 'evaluation', asked.why);
      continue;
    }
    if (row.org_id !== null || !canBeShadowed(task)) continue;
    const why = await shadowLacks(ctx, row, pair, shadows);
    if (why !== null) await lacks('shadow_run', why);
  }
  return { runs, missing };
}

export const showPromotion = ({ missing }: Promotion) => ({ is_met: missing.length === 0, missing });
