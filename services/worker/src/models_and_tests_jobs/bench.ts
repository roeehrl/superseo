/**
 * The test bench of an organization (chapter 16 section 8): one of its versions beside the version it is held
 * against, on the cases that the organization saved. All of it runs inside that organization, which pays for it and
 * whose rows alone are read. The result stands with the version, informs a person, and changes no version.
 */
import { type OwnType, readOwnType } from '@superseo/agents';
import { type AgentTypeKey, agentType } from '@superseo/api-contract/manifest/agents';
import { type InstructionTest, instructionTestSchema } from '@superseo/api-contract/ops/main/instruction';
import { json, type Trx } from '@superseo/db';
import {
  type AssistantPart,
  CallFailed,
  compareBlind,
  type EvaluationCase,
  type ModelCall,
} from '@superseo/llm';
import { evaluationCaseOf, readCase } from '../api.ts';
import type { JobContext } from '../context.ts';
import { GiveUpError } from '../define.ts';
import { type Check, failsOf } from './checks.ts';
import { isAnswer } from './journal.ts';
import { answererOf, callFor, ownLayers, type Prompts, readVersion } from './prompts.ts';

type Result = InstructionTest['results'][number];
type Side = Result['version'];

interface Bench {
  readonly org_id: string;
  readonly version_id: string;
}

/** The test as it stands, or null where none runs: it is over, or another version took its place. */
async function readTest(
  trx: Trx,
  { org_id, version_id }: Bench,
  lock = false,
): Promise<InstructionTest | null> {
  const row = await trx
    .selectFrom('instruction_versions')
    .select('test_result')
    .where('org_id', '=', org_id)
    .where('id', '=', version_id)
    .$if(lock, (query) => query.forUpdate())
    .executeTakeFirst();
  if (row === undefined || row.test_result === null) return null;
  const test = instructionTestSchema.parse(row.test_result);
  return test.state === 'running' ? test : null;
}

const store = (trx: Trx, { org_id, version_id }: Bench, test: InstructionTest, testedAt: Date | null) =>
  trx
    .updateTable('instruction_versions')
    .set({ test_result: json(test), ...(testedAt === null ? {} : { tested_at: testedAt }) })
    .where('org_id', '=', org_id)
    .where('id', '=', version_id)
    .execute();

/** Changes the test while it is still the one that this job began with. False: it is not. */
async function change(
  ctx: JobContext,
  bench: Bench,
  started_at: string,
  next: (test: InstructionTest) => InstructionTest,
): Promise<boolean> {
  return ctx.inOrg(bench.org_id, async ({ trx }) => {
    const test = await readTest(trx, bench, true);
    if (test === null || test.started_at !== started_at) return false;
    const changed = next(test);
    await store(trx, bench, changed, changed.state === 'done' ? ctx.clock.now() : null);
    return true;
  });
}

/** The own type whose case it is: that of the role layer, or else the first of the organization. */
async function ownTypeFor(trx: Trx, orgId: string, agentId: string | null): Promise<OwnType> {
  const id =
    agentId ??
    (
      await trx
        .selectFrom('agents')
        .select('id')
        .where('org_id', '=', orgId)
        .where('kind', '=', 'custom')
        .where('removed_at', 'is', null)
        .orderBy('created_at')
        .orderBy('id')
        .limit(1)
        .executeTakeFirst()
    )?.id;
  const own = id === undefined ? null : await readOwnType(trx, orgId, id);
  if (own === null) throw new GiveUpError('The agent type of its own that this case is about is gone');
  return own;
}

interface ToAnswer {
  readonly one: EvaluationCase;
  readonly name: string;
  readonly call: ModelCall;
  readonly against: ModelCall | null;
}

/** Everything a case needs of the database, read in one go. Null: the case was removed meanwhile. */
async function prepareCase(
  ctx: JobContext,
  { org_id, version_id }: Bench,
  test: InstructionTest,
  prompts: Prompts,
  { id, task, name }: InstructionTest['cases'][number],
): Promise<ToAnswer | null> {
  return ctx.inOrg(org_id, async ({ trx }) => {
    const row = await trx
      .selectFrom('instruction_cases')
      .selectAll()
      .where('org_id', '=', org_id)
      .where('id', '=', id)
      .executeTakeFirst();
    if (row === undefined) return null;
    const one = evaluationCaseOf(readCase(row));
    const callWith = async (versionId: string): Promise<ModelCall> => {
      const version = await readVersion(trx, org_id, versionId);
      const own = task === 'custom.run' ? await ownTypeFor(trx, org_id, version.agent_id) : null;
      const answerer = answererOf(prompts, task, one, own);
      // The layer of a role is read by that role: its chat too, which others have as well.
      const base =
        version.layer === 'role' && version.agent_type !== null
          ? (version.agent_type as AgentTypeKey)
          : answerer.base;
      const layers = await ownLayers(trx, org_id, base, own, version);
      const { closing: _, ...call } = callFor(answerer, layers, one, new Date(test.started_at));
      return {
        ...call,
        task,
        orgId: org_id,
        productId: version.product_id,
        campaignId: version.campaign_id,
        agentType: own === null ? agentType(base).key : 'custom',
        signal: ctx.signal,
      };
    };
    return {
      one,
      name,
      call: await callWith(version_id),
      against: test.against === null ? null : await callWith(test.against.id),
    };
  });
}

interface Tried {
  readonly text: string;
  readonly provider: string | null;
  readonly fails: readonly (string | null)[];
  /** Why there is no answer. Null: there is one. */
  readonly silence: string | null;
  readonly costMicros: number;
  readonly ms: number | null;
}

const wordsOf = (parts: readonly AssistantPart[]): string =>
  parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n');

async function answer(ctx: JobContext, call: ModelCall, checks: readonly Check[]): Promise<Tried> {
  try {
    const said = await ctx.ports.model.call(call);
    const text = wordsOf(said.parts);
    return {
      text,
      provider: said.provider,
      fails: checks.map((check) => failsOf(check, said.output ?? text)),
      silence: null,
      costMicros: said.costMicros,
      ms: said.ms,
    };
  } catch (error) {
    if (!(error instanceof CallFailed) || !isAnswer(error.kind)) throw error;
    // It is what this version leads to, and no fault of the platform.
    const why = `No answer: ${error.message}`;
    return {
      text: '',
      provider: null,
      fails: checks.map(() => why),
      silence: why,
      costMicros: error.costMicros,
      ms: null,
    };
  }
}

/** Two of three tries decide, as in the suites of the platform (chapter 26 section 7.1). */
const most = (count: number, of: number): boolean => count * 2 > of;

function sideOf(tries: readonly Tried[], checks: readonly Check[]): Side {
  const [first] = tries;
  // A version that gives no answer has not passed, also where no check of code would say so.
  const silent = tries.flatMap(({ silence }) => silence ?? []);
  const isSilent = !most(tries.length - silent.length, tries.length);
  const failed =
    isSilent && checks.length === 0
      ? [silent[0] ?? '']
      : checks.flatMap((_, at) => {
          const why = tries.flatMap(({ fails }) => fails[at] ?? []);
          return most(tries.length - why.length, tries.length) ? [] : [why[0] ?? ''];
        });
  const times = tries.flatMap(({ ms }) => ms ?? []);
  const output = first?.text ?? '';
  return {
    output,
    words: output.split(/\s+/).filter((word) => word !== '').length,
    checks: checks.length,
    checks_passed: Math.max(0, checks.length - failed.length),
    failed_checks: failed,
    cost_micros: tries.reduce((sum, { costMicros }) => sum + costMicros, 0),
    duration_ms:
      times.length === 0 ? null : Math.round(times.reduce((sum, ms) => sum + ms, 0) / times.length),
    run_id: null,
  };
}

/**
 * A judge reads each pair of tries and is not told which is which. The score is the share of the pairs in which it
 * would rather have the version, and a pair that is alike counts half.
 */
async function judge(
  ctx: JobContext,
  org_id: string,
  { one }: ToAnswer,
  mine: readonly Tried[],
  theirs: readonly Tried[],
  readAt: Date,
): Promise<{ readonly judge: Result['judge']; readonly costMicros: number }> {
  const rubric = one.graders.flatMap((grader) =>
    grader.kind === 'judge' && grader.rubric !== undefined
      ? [`A good answer does this: ${grader.rubric}`]
      : [],
  );
  const good = typeof one.expected.answer === 'string' ? [`A good answer to it: ${one.expected.answer}`] : [];
  // The case alone. With the rules of one side in it, the judge would know which side is which.
  const { messages, system } = callFor({ shape: undefined }, [], one, readAt);
  const request = {
    messages,
    system: [...system, ...[...rubric, ...good].map((text) => ({ text }))],
  };
  const votes: { readonly for: 'version' | 'against' | 'neither'; readonly reason: string }[] = [];
  let costMicros = 0;
  for (const [at, own] of mine.entries()) {
    const other = theirs[at];
    if (other === undefined || own.provider === null || other.provider === null) continue;
    // Whichever stands first has a small advantage, so they take turns.
    const versionFirst = at % 2 === 0;
    const compared = await compareBlind(ctx.ports.model, {
      request,
      first: (versionFirst ? own : other).text,
      second: (versionFirst ? other : own).text,
      writers: [...new Set([own.provider, other.provider])],
      readAt,
      owner: { orgId: org_id },
    });
    costMicros += compared.costMicros;
    const isVersion = (compared.grade === 'first') === versionFirst;
    votes.push({
      for: compared.grade === 'same' ? 'neither' : isVersion ? 'version' : 'against',
      reason: compared.reason,
    });
  }
  if (votes.length === 0) return { judge: null, costMicros };
  const count = (word: string) => votes.filter((vote) => vote.for === word).length;
  const [version, against] = [count('version'), count('against')];
  const prefers = version > against ? 'version' : against > version ? 'against' : 'neither';
  const reason = (votes.find((vote) => vote.for === prefers) ?? votes[0])?.reason ?? '';
  const score = (version + count('neither') / 2) / votes.length;
  return { judge: { prefers, score, reason }, costMicros };
}

/** Runs the cases that have no result yet, each kept as it ends. */
export async function runBench(ctx: JobContext, bench: Bench, prompts: Prompts): Promise<void> {
  const { org_id } = bench;
  const test = await ctx.inOrg(org_id, ({ trx }) => readTest(trx, bench));
  if (test === null) return;
  const readAt = new Date(test.started_at);
  const known = new Set(test.results.map(({ case_id }) => case_id));
  for (const saved of test.cases) {
    if (known.has(saved.id)) continue;
    ctx.signal.throwIfAborted();
    const ready = await prepareCase(ctx, bench, test, prompts, saved);
    if (ready === null) continue;
    const checks = ready.one.graders.flatMap((grader) =>
      grader.kind === 'code' && grader.check !== 'named' ? [grader] : [],
    );
    const tries = (call: ModelCall) =>
      Promise.all(Array.from({ length: test.repeats }, () => answer(ctx, call, checks)));
    const mine = await tries(ready.call);
    const theirs = ready.against === null ? null : await tries(ready.against);
    const judged =
      theirs === null
        ? { judge: null, costMicros: 0 }
        : await judge(ctx, org_id, ready, mine, theirs, readAt);
    const version = sideOf(mine, checks);
    const against = theirs === null ? null : sideOf(theirs, checks);
    const result: Result = {
      case_id: saved.id,
      version,
      against,
      passed: version.failed_checks.length === 0,
      judge: judged.judge,
    };
    const spent = version.cost_micros + (against?.cost_micros ?? 0) + judged.costMicros;
    const isKept = await change(ctx, bench, test.started_at, (now) => ({
      ...now,
      results: [...now.results, result],
      cost_micros: (now.cost_micros ?? 0) + spent,
    }));
    if (!isKept) return;
  }
  await change(ctx, bench, test.started_at, (now) => {
    const finished = ctx.clock.now();
    return {
      ...now,
      state: 'done',
      finished_at: finished.toISOString(),
      cost_micros: now.cost_micros ?? 0,
      duration_ms: finished.getTime() - Date.parse(now.started_at),
    };
  });
}

/** After the last try: it is not shown as running for ever, and may be asked for again. */
export async function failBench(ctx: JobContext, bench: Bench, why: string): Promise<void> {
  const test = await ctx.inOrg(bench.org_id, ({ trx }) => readTest(trx, bench));
  if (test === null) return;
  await change(ctx, bench, test.started_at, (now) => ({
    ...now,
    state: 'failed',
    finished_at: ctx.clock.now().toISOString(),
    failed_reason: why.slice(0, 1000),
  }));
}
