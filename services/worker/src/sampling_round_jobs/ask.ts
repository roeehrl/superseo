/**
 * One run of a round: what lets it start, the conversation, and what it leaves. Chapter 10 sections 4.2 and 4.3.
 *
 * The start and the end are a transaction each, and between them nothing is held. Whatever keeps a run from starting
 * is looked at when it starts, and not only when the round was planned.
 */
import { budgetsOver } from '@superseo/api/domain/samples/cost';
import { isRunning, isSignedIn, pacingOf, readPrices, settingOf } from '@superseo/api/samples';
import { answerSampling } from '@superseo/api-contract/manifest/metrics';
import { orgFileKey } from '@superseo/api-contract/ports';
import { ConnectorError } from '@superseo/connectors';
import { json, type Samples } from '@superseo/db';
import { type Selectable, sql } from 'kysely';
import type { JobContext } from '../context.ts';
import { type Later, later } from '../define.ts';
import { HeldError, heldBy } from '../gate.ts';
import { contextFor } from '../operation-context.ts';
import { isLater, type SessionEnd, withSession } from '../reading/index.ts';
import type { AskedAnswer, FailedReason, KeptAnswer, Question } from '../sampling/engine.ts';
import { type Access, accessTo, canary, goalOf, type SetRow, triesMost } from './access.ts';
import {
  closesAtLatest,
  failRuns,
  holdRound,
  hour,
  leaveOut,
  type OrgCall,
  orgOf,
  type Round,
  type StopReason,
  settle,
  stopRound,
} from './rounds.ts';

export interface RunOf {
  readonly org_id: string;
  readonly round_id: string;
  readonly prompt_id: string;
  readonly sample_id: string;
}
type Run = Selectable<Samples>;

const kind = 'sample.answer';
/** A run that failed is tried again this long after, so that what stopped it has a chance to be over. */
const tryAgainAfterMs = hour;
/** An engine that says "too many" is left alone for so long, by every run. */
const limitedForMs = hour;
const challengesBeforePerson = 2;

const findRun = (call: OrgCall, { sample_id, round_id }: RunOf): Promise<Run | undefined> =>
  call.trx
    .selectFrom('samples')
    .selectAll()
    .where('org_id', '=', orgOf(call))
    .where('id', '=', sample_id)
    .where('round_id', '=', round_id)
    .where('kind', '=', 'ai_answer')
    .executeTakeFirst();

/* --------------------------------------------------------------------------------- before it starts */

interface Start {
  readonly run: Run;
  readonly set: SetRow;
  readonly access: Access;
  readonly venue_id: string | null;
  readonly question: Question;
  /** The engine has not read its canary in this round yet. */
  readonly needs_canary: boolean;
  /** The last runs of the engine all met a wall: a person is asked now. */
  readonly asks_person: boolean;
}

/**
 * The model of the round that `s` is a run of: the one that answered it, or, where another one did, the one that it
 * says it differs from. So an answer of a smaller model never passes for the model of its round.
 */
const roundModel = sql<string | null>`coalesce(s.setting ->> 'round_model', s.setting ->> 'model')`;

/** What the engine did in this round and in the last hour, over all the products of the organization. */
async function engineSoFar(call: OrgCall, run: Run, gapMs: number) {
  const now = call.clock.now();
  const org_id = orgOf(call);
  const anHourAgo = new Date(now.getTime() - hour);
  const { rows } = await sql<{
    last_hour: number;
    oldest: Date | null;
    limited_at: Date | null;
    same_prompt_at: Date | null;
    has_begun: boolean;
    model_name: string | null;
    has_own_answer: boolean;
  }>`
    select count(*) filter (where s.asked_at > ${anHourAgo})::integer as last_hour,
      min(s.asked_at) filter (where s.asked_at > ${anHourAgo}) as oldest,
      max(s.asked_at) filter (where s.failed_reason = 'rate_limited') as limited_at,
      max(s.asked_at) filter (where s.round_id = ${run.round_id} and s.prompt_id = ${run.prompt_id}
        and s.id <> ${run.id} and s.asked_at > ${new Date(now.getTime() - gapMs)}) as same_prompt_at,
      coalesce(bool_or(s.round_id = ${run.round_id} and s.adapter_version is not null
        and s.setting -> 'at_canary' is null), false) as has_begun,
      (array_agg(${roundModel} order by s.asked_at)
        filter (where s.round_id = ${run.round_id} and ${roundModel} is not null))[1] as model_name,
      coalesce(bool_or(s.round_id = ${run.round_id} and s.state = 'ok' and s.setting ->> 'model' is not null
        and s.setting -> 'round_model' is null), false) as has_own_answer
    from samples s where s.org_id = ${org_id} and s.kind = 'ai_answer' and s.engine = ${run.engine}
      and s.interface = ${run.interface} and s.asked_at is not null
      and (s.round_id = ${run.round_id} or s.asked_at > ${anHourAgo})`.execute(call.trx);
  const [row] = rows;
  if (row === undefined) throw new Error('A count has no row');
  return row;
}

/** The last runs that the engine was asked with this account all met a wall. */
async function isWalled(call: OrgCall, { engine, account_id }: Access): Promise<boolean> {
  const last = await call.trx
    .selectFrom('samples as s')
    .innerJoin('browser_sessions as b', (join) =>
      join.onRef('b.org_id', '=', 's.org_id').onRef('b.id', '=', 's.browser_session_id'),
    )
    .select('s.failed_reason')
    .where('s.org_id', '=', orgOf(call))
    .where('s.kind', '=', 'ai_answer')
    .where('s.engine', '=', engine)
    .where('s.interface', '=', 'consumer')
    .where('b.account_id', 'is not distinct from', account_id)
    .where('s.asked_at', 'is not', null)
    .orderBy('s.asked_at', 'desc')
    .orderBy('s.id', 'desc')
    .limit(challengesBeforePerson)
    .execute();
  return (
    last.length === challengesBeforePerson &&
    last.every(({ failed_reason }) => failed_reason === 'challenged' || failed_reason === 'signed_out')
  );
}

/** The run with all that it needs, a wait, or null when there is nothing to ask any more. */
async function begin(ctx: JobContext, call: OrgCall, of: RunOf): Promise<Start | Later | null> {
  const { trx } = call;
  const org_id = orgOf(call);
  const own = contextFor(call, ctx);
  const now = call.clock.now();
  const round = await holdRound(call, of.round_id);
  const run = await findRun(call, of);
  if (round?.state !== 'open' || run === undefined || (run.state !== 'planned' && run.state !== 'retrying')) {
    return null;
  }
  // The round is about to be closed over it.
  if (closesAtLatest(round) <= now) return null;
  const set = await trx
    .selectFrom('prompt_sets')
    .selectAll()
    .where('org_id', '=', org_id)
    .where('id', '=', round.prompt_set_id)
    .executeTakeFirstOrThrow();
  const product = await trx
    .selectFrom('products')
    .select(['state', 'paused'])
    .where('org_id', '=', org_id)
    .where('id', '=', round.product_id)
    .executeTakeFirstOrThrow();

  const held = await heldBy(trx, org_id, ctx.hard, { browser: run.interface === 'consumer' });
  if (held !== null && held !== 'kill.browser') throw new HeldError(held);
  const by = run.interface === 'api' ? 'api' : 'consumer';
  const price = (await readPrices(own))(run.engine, by).micros;
  const stops = async (): Promise<StopReason | null> => {
    if (held !== null) return 'browser_off';
    if (product.state === 'archived') return 'product_archived';
    if (product.paused) return 'product_paused';
    if (set.state !== 'released' || !set.prompt_ids.includes(of.prompt_id)) return 'not_released';
    if (!isRunning(set, now)) return 'set_ends';
    return (await budgetsOver(own, round.product_id, price)).every(({ fits }) => fits) ? null : 'budget';
  };
  const reason = await stops();
  if (reason !== null) {
    await stopRound(call, ctx, round, reason);
    ctx.log.warn({ round_id: round.id, reason }, 'A round is stopped');
    return null;
  }

  const [access] = await accessTo(own, set, run.engine);
  const venue = await trx
    .selectFrom('venues')
    .select('id')
    .where('network', '=', run.engine)
    .orderBy('created_at')
    .limit(1)
    .executeTakeFirst();
  const isGone =
    access === undefined || access.by !== by
      ? 'not_released'
      : access.why_not === 'not_connected' ||
          access.why_not === 'no_adapter' ||
          access.why_not === 'language_not_read'
        ? access.why_not
        : by === 'consumer' && venue === undefined
          ? 'no_place'
          : null;
  if (isGone !== null || access === undefined) {
    await leaveOut(call, ctx, round, run.engine, {
      reason: isGone ?? 'not_released',
      failed: isGone === 'not_connected' ? 'signed_out' : 'interface_changed',
    });
    await settle(call, round);
    return null;
  }
  // The account is paused or signed out. No page is opened, and a person has until the next try.
  if (access.why_not !== null) return await endTry(ctx, call, { round, run, failed: 'signed_out' });

  const pacing = pacingOf(set);
  const gapMs = pacing.hours_between_runs_of_a_prompt * hour;
  const so_far = await engineSoFar(call, run, gapMs);
  const { oldest, limited_at, same_prompt_at } = so_far;
  if (limited_at !== null && limited_at.getTime() + limitedForMs > now.getTime()) {
    return later(new Date(limited_at.getTime() + limitedForMs), 'The engine said that it was asked too much');
  }
  if (same_prompt_at !== null) {
    return later(new Date(same_prompt_at.getTime() + gapMs), 'The same prompt was asked a short time ago');
  }
  if (oldest !== null && so_far.last_hour >= pacing.conversations_per_account_per_hour) {
    return later(new Date(oldest.getTime() + hour), 'The account has had its conversations of this hour');
  }
  const prompt = await trx
    .selectFrom('prompts')
    .select('text')
    .where('org_id', '=', org_id)
    .where('id', '=', of.prompt_id)
    .executeTakeFirstOrThrow();
  const { language, country } = settingOf(set);
  return {
    run,
    set,
    access,
    venue_id: venue?.id ?? null,
    question: {
      prompt: prompt.text,
      language: language ?? '',
      country: country ?? '',
      // What the second try finds is what the engine has now, and is kept out of the headline when it differs.
      model_name: run.failed_reason === 'setting_mismatch' ? null : so_far.model_name,
      key: `${kind}:${run.id}:${run.state}`,
    },
    needs_canary: !so_far.has_begun,
    asks_person: by === 'consumer' && (await isWalled(call, access)),
  };
}

/* ----------------------------------------------------------------------------------- the conversation */

interface Came {
  readonly answer: AskedAnswer;
  /** It was the canary that failed, so the prompt was never asked. */
  readonly at_canary: boolean;
  readonly session_id: string | null;
  readonly cost_micros: number;
  readonly asked_at: Date;
  /** The model that the round has, by its answers or by its canary. */
  readonly round_model: string | null;
}
/** The engine cannot be read in this round at all. */
interface Gone {
  readonly gone: string;
  readonly failed: FailedReason;
  /** What was paid before it was known. */
  readonly cost_micros?: number;
}

type AskOnce = (question: Question, isCanary: boolean) => Promise<AskedAnswer>;

/**
 * The canary first, where the engine has not read it yet, and then the prompt in a conversation of its own. The model
 * that answers the canary is the round's until an answer says so, so that a round never begins with a smaller one.
 */
async function askInOrder(
  { question, needs_canary, access }: Start,
  ask: AskOnce,
): Promise<Pick<Came, 'answer' | 'at_canary' | 'round_model'>> {
  let round_model = question.model_name;
  if (needs_canary) {
    const read = await ask(
      { ...question, prompt: canary.prompt, model_name: null, key: `${question.key}:canary` },
      true,
    );
    if ('failed' in read) return { answer: read, at_canary: true, round_model };
    // A results page may have no overview for it. That the page was told apart is what is asked there.
    if (access.engine !== 'ai_overviews' && !canary.answer.test(read.text)) {
      const detail = 'The canary question was not answered where the adapter reads';
      return { answer: { failed: 'interface_changed', detail }, at_canary: true, round_model };
    }
    round_model ??= read.model_name;
  }
  return {
    answer: await ask({ ...question, model_name: round_model }, false),
    at_canary: false,
    round_model,
  };
}

const endedAs: Readonly<Record<Exclude<SessionEnd['reason'], 'not_allowed' | 'nobody_came'>, FailedReason>> =
  {
    signed_out: 'signed_out',
    no_place: 'timeout',
    stopped: 'timeout',
    failed: 'timeout',
  };

type ConnectorErrorKind = ConnectorError['kind'];
/**
 * What a refusal of the connector is for the round. No entry: it is no refusal of the reading, and the job is tried
 * again. The words are those beside the engine's name in the round.
 */
const refusals: Readonly<Partial<Record<ConnectorErrorKind, Gone>>> = {
  credential_refused: { gone: 'not_connected', failed: 'signed_out' },
  connection_lost: { gone: 'not_connected', failed: 'signed_out' },
  not_connected: { gone: 'not_connected', failed: 'signed_out' },
  app_refused: { gone: 'app_refused', failed: 'signed_out' },
  forbidden: { gone: 'forbidden', failed: 'signed_out' },
  not_selected: { gone: 'not_selected', failed: 'signed_out' },
  paused: { gone: 'paused', failed: 'signed_out' },
  connector_off: { gone: 'connector_off', failed: 'signed_out' },
  budget_spent: { gone: 'budget_spent', failed: 'rate_limited' },
};
/** The provider refuses this one request. The next prompt may be taken. */
const refusesOne: ReadonlySet<ConnectorErrorKind> = new Set(['invalid', 'not_found']);

async function converse(ctx: JobContext, of: RunOf, start: Start): Promise<Came | Gone | Later> {
  const { run, access, question, venue_id } = start;
  const { adapter } = access;
  if (adapter === null) throw new Error(`${access.engine} has no adapter`);
  const asked_at = ctx.clock.now();
  const keepFor =
    (isCanary: boolean) =>
    async (name: string, body: string, content_type: string): Promise<string> => {
      const key = orgFileKey(of.org_id, `samples/${run.id}`, `${run.state}-${name}`);
      // Nothing points to what the canary said, so it is not kept.
      if (!isCanary) await ctx.ports.files.put({ key, body: Buffer.from(body), content_type });
      return key;
    };
  const { clock, signal } = ctx;

  if (adapter.access === 'api') {
    let cost_micros = 0;
    try {
      const askOnce: AskOnce = async (one, isCanary) => {
        try {
          return await adapter.ask(one, {
            clock,
            signal,
            keep: keepFor(isCanary),
            async call(method, args) {
              const read = await ctx.ports.connectors.host.read(of.org_id, {
                provider: access.engine,
                connection_id: access.connection_id,
                method,
                args,
                keep_raw: false,
                signal,
              });
              cost_micros += read.cost_micros;
              return read.answer;
            },
          });
        } catch (error) {
          if (!(error instanceof ConnectorError) || !refusesOne.has(error.kind)) throw error;
          return { failed: 'interface_changed', detail: error.message };
        }
      };
      const came = await askInOrder(start, askOnce);
      return { ...came, session_id: null, cost_micros, asked_at };
    } catch (error) {
      if (
        error instanceof ConnectorError &&
        (error.kind === 'rate_limited' || error.kind === 'quota_spent')
      ) {
        const at =
          error.retry_at !== null && error.retry_at > clock.now()
            ? error.retry_at
            : new Date(clock.now().getTime() + limitedForMs);
        return later(at, error.message);
      }
      const refused = error instanceof ConnectorError ? refusals[error.kind] : undefined;
      if (refused === undefined) throw error;
      // A refused key is written on its connection by the host. It is not asked again in this round.
      ctx.log.warn({ engine: access.engine, reason: refused.gone }, 'The API of an engine refuses the round');
      return { ...refused, cost_micros };
    }
  }

  const worked = await withSession(
    ctx,
    {
      org_id: of.org_id,
      product_id: run.product_id,
      account_id: access.account_id,
      venue_id,
      goal: goalOf(access.engine),
      key: question.key,
    },
    async (session): Promise<Came> => {
      const handed = await ctx.inOrg(of.org_id, ({ trx }) =>
        trx
          .selectFrom('handoffs')
          .select('id')
          .where('org_id', '=', of.org_id)
          .where('session_id', '=', session.id)
          .execute(),
      );
      // After a person was in it the page begins anew, and so does what is typed only once.
      const key = `${question.key}:${handed.length}`;
      const came = await askInOrder({ ...start, question: { ...question, key } }, (one, isCanary) =>
        adapter.ask(one, {
          clock,
          signal,
          keep: keepFor(isCanary),
          session: isCanary ? { ...session, capture: async (name) => name } : session,
        }),
      );
      const { answer } = came;
      if (
        'failed' in answer &&
        start.asks_person &&
        handed.length === 0 &&
        (answer.failed === 'challenged' || answer.failed === 'signed_out')
      ) {
        await session.askPerson({
          reason: answer.failed === 'signed_out' ? 'sign_in' : 'captcha',
          detail: `${answer.detail}, for the third time in a row.`,
        });
      }
      return { ...came, session_id: session.id, cost_micros: 0, asked_at };
    },
  );
  if (isLater(worked)) return worked;
  if ('done' in worked) return worked.done;
  const { reason, detail, session_id } = worked.ended;
  ctx.log.warn({ engine: access.engine, reason, detail }, 'A session of a round gave no answer');
  if (reason === 'not_allowed') return { gone: 'not_allowed', failed: 'interface_changed' };
  if (reason === 'nobody_came') return { gone: 'challenged', failed: 'challenged' };
  const answer = { failed: endedAs[reason], detail };
  return {
    answer,
    // No page was read, the canary's as little as the prompt's.
    at_canary: start.needs_canary,
    session_id,
    cost_micros: 0,
    asked_at,
    round_model: question.model_name,
  };
}

/* ---------------------------------------------------------------------------------------- what it leaves */

interface Ended {
  readonly round: Round;
  readonly run: Run;
  readonly failed: FailedReason;
  /** What is known of the try. Left out: no page was opened. */
  readonly set?: Readonly<Record<string, unknown>>;
}

/** A try that gave no answer: the run is tried once more, or it has failed for good. */
async function endTry(
  ctx: JobContext,
  call: OrgCall,
  { round, run, failed, set = {} }: Ended,
): Promise<Later | null> {
  if (run.state === 'planned' && triesMost > 1) {
    await ctx.ports.machines.transition(call, {
      table: 'samples',
      id: run.id,
      to: 'retrying',
      set: { ...set, failed_reason: failed },
    });
    return later(new Date(call.clock.now().getTime() + tryAgainAfterMs), `The run failed: ${failed}`);
  }
  await failRuns(call, ctx, [run], failed, set);
  await settle(call, round);
  return null;
}

/**
 * An engine whose round has another model than the round before it has a mark on its figures from that day on. Only
 * the models of rounds are compared: an answer that was kept out of the headline says nothing of a new model.
 */
async function markNewModel(call: OrgCall, run: Run, model: string, at: Date): Promise<void> {
  const org_id = orgOf(call);
  const { rows } = await sql<{ model: string }>`
    select (array_agg(${roundModel} order by s.asked_at))[1] as model from samples s
    where s.org_id = ${org_id} and s.kind = 'ai_answer' and s.engine = ${run.engine} and s.interface = ${run.interface}
      and s.state = 'ok' and s.round_id <> ${run.round_id} and ${roundModel} is not null
    group by s.round_id order by min(s.asked_at) desc limit 1`.execute(call.trx);
  const [before] = rows;
  if (before === undefined || before.model === model) return;
  const today = at.toISOString().slice(0, 10);
  const marked = await call.trx
    .selectFrom('annotations')
    .select('id')
    .where('kind', '=', answerSampling.new_model_annotation)
    .where('subject', 'in', ['', run.engine])
    .where((eb) => eb.or([eb('org_id', '=', org_id), eb('org_id', 'is', null)]))
    .where('starts_on', '=', today)
    .executeTakeFirst();
  if (marked !== undefined) return;
  await call.trx
    .insertInto('annotations')
    .values({
      org_id,
      product_id: null,
      kind: answerSampling.new_model_annotation,
      subject: run.engine,
      starts_on: today,
      source: kind,
      note: `${model} answers now, where ${before.model} did before`,
    })
    .execute();
}

/** The setting of the set, with the place that the session had: an answer of the cloud is no answer of the runner. */
async function settingAsRead(call: OrgCall, { setting }: SetRow, sessionId: string | null) {
  const session =
    sessionId === null
      ? undefined
      : await call.trx
          .selectFrom('browser_sessions')
          .select('place')
          .where('org_id', '=', orgOf(call))
          .where('id', '=', sessionId)
          .executeTakeFirst();
  return { ...(setting as Record<string, unknown>), ...(session?.place ? { place: session.place } : {}) };
}

async function keepAnswer(
  ctx: JobContext,
  call: OrgCall,
  {
    start,
    round,
    run,
    came,
    answer,
  }: {
    readonly start: Start;
    readonly round: Round;
    readonly run: Run;
    readonly came: Came;
    readonly answer: KeptAnswer;
  },
): Promise<void> {
  const org_id = orgOf(call);
  const { access, set } = start;
  const so_far = await engineSoFar(call, run, 0);
  const isOther =
    so_far.model_name !== null && answer.model_name !== null && so_far.model_name !== answer.model_name;
  if (answer.model_name !== null && !isOther && !so_far.has_own_answer) {
    await markNewModel(call, run, answer.model_name, came.asked_at);
  }
  const baseSetting = await settingAsRead(call, set, came.session_id);
  const rawPlan = (baseSetting as Record<string, unknown>).plan;
  const plan =
    typeof rawPlan === 'string' && rawPlan.trim() !== ''
      ? rawPlan.trim()
      : access.by === 'api'
        ? 'api'
        : null;
  await ctx.ports.machines.transition(call, {
    table: 'samples',
    id: run.id,
    to: 'ok',
    set: {
      failed_reason: null,
      asked_at: came.asked_at,
      sampled_at: came.asked_at,
      setting: json({
        ...baseSetting,
        plan,
        signed_in: access.by === 'consumer' && isSignedIn(access.engine),
        model: answer.model_name,
        ...(isOther ? { round_model: so_far.model_name } : {}),
      }),
      searched: answer.searched,
      fanout_queries: json(answer.fanout_queries),
      raw: answer.raw_key,
      tree_key: answer.tree_key,
      screenshot_key: answer.screenshot_key,
      browser_session_id: came.session_id,
      duration_ms: Math.round(answer.duration_ms),
      adapter_version: access.adapter?.version ?? null,
      cost_micros: Number(run.cost_micros) + came.cost_micros,
      // Another model than the round's, twice: it is shown, and no figure mixes the two.
      ...(isOther ? { in_headline: false } : {}),
    },
  });
  const cited = answer.sources.flatMap(({ url, title, position, cited: isCited }) => {
    const host = URL.parse(url)?.hostname ?? '';
    return isCited && host !== '' ? [{ url, title, position, host }] : [];
  });
  if (cited.length > 0) {
    await call.trx
      .insertInto('answer_citations')
      .values(
        cited.map((one) => ({
          ...one,
          org_id,
          product_id: run.product_id,
          sample_id: run.id,
          sampled_at: came.asked_at,
        })),
      )
      .execute();
  }
  await call.enqueue({
    kind: 'sample.read_answer',
    payload: { sample_id: run.id },
    key: `sample.read_answer:${run.id}`,
  });
  await settle(call, round);
}

async function finish(ctx: JobContext, of: RunOf, start: Start, came: Came | Gone): Promise<Later | null> {
  return await ctx.inOrg(of.org_id, async (call) => {
    const round = await holdRound(call, of.round_id);
    const run = await findRun(call, of);
    // It was closed over in the meantime, or an earlier try of this job wrote it.
    if (round === undefined || run === undefined || run.state !== start.run.state) return null;
    if ('gone' in came) {
      const { cost_micros = 0 } = came;
      if (cost_micros > 0) {
        await failRuns(call, ctx, [run], came.failed, { cost_micros: Number(run.cost_micros) + cost_micros });
      }
      await leaveOut(call, ctx, round, run.engine, { reason: came.gone, failed: came.failed });
      await settle(call, round);
      return null;
    }
    const { answer, at_canary, session_id, cost_micros, asked_at, round_model } = came;
    if (!('failed' in answer)) {
      await keepAnswer(ctx, call, { start, round, run, came, answer });
      return null;
    }
    const set = {
      asked_at,
      browser_session_id: session_id,
      cost_micros: Number(run.cost_micros) + cost_micros,
      adapter_version: start.access.adapter?.version ?? null,
      setting: json({
        ...(await settingAsRead(call, start.set, session_id)),
        // Told apart from a prompt that failed: by these the failures of an adapter are counted.
        ...(at_canary ? { at_canary: true } : {}),
        ...(answer.failed === 'setting_mismatch' && round_model !== null ? { round_model } : {}),
      }),
    };
    ctx.log.warn(
      { round_id: round.id, engine: run.engine, reason: answer.failed, detail: answer.detail, at_canary },
      'A run gave no answer',
    );
    if (at_canary && answer.failed === 'interface_changed') {
      await failRuns(call, ctx, [run], 'interface_changed', set);
      await leaveOut(call, ctx, round, run.engine, {
        reason: 'interface_changed',
        failed: 'interface_changed',
      });
      await settle(call, round);
      return null;
    }
    return await endTry(ctx, call, { round, run, failed: answer.failed, set });
  });
}

export async function askRun(ctx: JobContext, of: RunOf): Promise<Later | undefined> {
  const start = await ctx.inOrg(of.org_id, (call) => begin(ctx, call, of));
  if (start === null) return undefined;
  if (isLater(start)) return start;
  const came = await converse(ctx, of, start);
  if (isLater(came)) return came;
  return (await finish(ctx, of, start, came)) ?? undefined;
}

/** After the last try of the job itself: the run has failed, and the round goes on without it. */
export async function giveUpRun(ctx: JobContext, of: RunOf): Promise<void> {
  await ctx.inOrg(of.org_id, async (call) => {
    const round = await holdRound(call, of.round_id);
    const run = await findRun(call, of);
    if (round === undefined || run === undefined || (run.state !== 'planned' && run.state !== 'retrying'))
      return;
    await failRuns(call, ctx, [run], 'timeout');
    await settle(call, round);
  });
}
