/**
 * The run engine: code, not a model. It works a run from its first step to its end, and holds it to its tools,
 * its budget, its steps, its deadline and its safety profile. Chapter 22 sections 1.1 to 1.8.
 */
import {
  type AgentTypeKey,
  agentType,
  ownSubagentTypes,
  runLimits,
} from '@superseo/api-contract/manifest/agents';
import { planLimit, type Trx } from '@superseo/db';
import { type OutputShape, shapeOfJson } from '@superseo/llm';
import { z } from 'zod';
import { runChat } from './chat.ts';
import { afterFailure, isToldOf, tellPerson } from './children.ts';
import { converse, promptFor, recordResults, shapesOf, type Working } from './conversation.ts';
import { ownTypeBriefSchema, type RunAbout } from './define.ts';
import { fullReach, kitFor } from './kit.ts';
import { type OwnServerTool, readOwnType } from './own-type.ts';
import { pausedBy } from './pauses.ts';
import { baseOfRun, queueRun, type RunRequest, requestSchema } from './runs.ts';
import { offeredOperations, ownTypeReach, reachOf } from './safety.ts';
import {
  type EngineDeps,
  failRun,
  holdRun,
  Leave,
  openSession,
  releaseHold,
  type Session,
} from './session.ts';
import { hasEnded, type Piece, type RunRow, type RunState, readRun, readTrace } from './trace.ts';
import { closeTurn, runTurn } from './turns.ts';

/** How many runs of one organization work at the same time (21 section 15). */
const placesPerOrganization = 20;
const noPlaceAgainMs = 30_000;

export interface Worked {
  /** `held`: a pause lies over it, or there was no place. It keeps its state and goes on by itself. */
  readonly state: RunState | 'held';
  /** For a waiting run: when it is looked at again at the latest. */
  readonly until?: Date;
}
/** An ended run may still have something to tell the person. */
type Looked = Worked & { readonly tell?: RunRow };

export interface Engine {
  /** The job `run.step`: works the run until it ends, waits or is held. The same run is never worked twice at once. */
  work(run: {
    readonly orgId: string;
    readonly runId: string;
    readonly signal?: AbortSignal;
  }): Promise<Worked>;
}

interface Taken {
  readonly request: RunRequest;
  readonly stepsAre: 'steps' | 'actions';
}

export function createEngine(deps: EngineDeps): Engine {
  const { clock, machines, hooks } = deps;

  /** Takes the run: gives it its place, its deadline and the state `running`. */
  async function take(orgId: string, runId: string): Promise<Taken | Looked> {
    return deps.asJob({ orgId, jobKind: 'run.step' }, async (call) => {
      const { trx } = call;
      const run = await readRun(trx, orgId, runId, true);
      if (run === null) return { state: 'stopped' };
      if (hasEnded(run.state)) {
        const ended = run.state === 'failed' ? await readTrace(trx, orgId, runId) : null;
        return { state: run.state, ...(ended !== null && isToldOf(ended) ? { tell: run } : {}) };
      }
      const base = await baseOf(trx, run);
      const later = (ms: number) => queueRun(call, run, new Date(clock.now().getTime() + ms));
      if ((await pausedBy(trx, run, deps.agentsOn)) !== null) {
        await holdRun(call, run);
        return { state: 'held' };
      }
      if (run.state === 'queued') {
        if (!(await hasPlace(trx, run))) {
          await later(noPlaceAgainMs);
          return { state: 'held' };
        }
        const now = clock.now();
        await machines.transition(call, {
          table: 'runs',
          id: runId,
          to: 'running',
          set: {
            started_at: now,
            deadline_at: new Date(now.getTime() + agentType(base).budget.deadline_seconds * 1000),
          },
        });
      } else await releaseHold(call, run);
      const trace = await readTrace(trx, orgId, runId);
      const stored = trace?.pieces.find(({ kind, content }) => kind === 'job' && 'request' in content);
      return {
        request: requestSchema.parse(stored?.content.request),
        stepsAre: agentType(base).budget.steps_are,
      };
    });
  }

  /** One of the organization's 20 places, or of the fewer that its plan gives it, and for a turn: no other turn of the same agent under way. */
  async function hasPlace(trx: Trx, run: RunRow): Promise<boolean> {
    // Two workers that count at the same time would both take the last place.
    await trx
      .selectFrom('org_settings')
      .select('org_id')
      .where('org_id', '=', run.orgId)
      .forUpdate()
      .execute();
    const active = await trx
      .selectFrom('runs')
      .select(['agent_id', 'state', 'trigger_detail'])
      .where('org_id', '=', run.orgId)
      .where('state', 'in', ['running', 'waiting'])
      .execute();
    const places = Math.min(
      placesPerOrganization,
      (await planLimit(trx, run.orgId, 'runs_at_once')) ?? placesPerOrganization,
    );
    if (active.filter(({ state }) => state === 'running').length >= places) return false;
    const isTurn = (detail: unknown) => (detail as { kind?: unknown } | null)?.kind === 'turn';
    if (!isTurn(run.triggerDetail)) return true;
    return !active.some((other) => other.agent_id === run.agentId && isTurn(other.trigger_detail));
  }

  async function open(session: Session): Promise<Working> {
    const { run, request } = session;
    const own =
      run.agentType === 'custom'
        ? await session.job((call) => readOwnType(call.trx, run.orgId, run.agentId ?? ''))
        : null;
    if (run.agentType === 'custom' && own === null) throw failRun('This subagent type is gone');
    const base = own?.base ?? (run.agentType as AgentTypeKey);
    const about: RunAbout = {
      runId: run.id,
      orgId: run.orgId,
      productId: run.productId,
      campaignId: request.campaign_id,
      parentRunId: run.parentRunId,
      mode: request.mode,
      becomes: request.becomes,
      brief: request.brief ?? null,
    };
    const ownServerUrl = own?.mcpServerUrl ?? null;
    const language = await languageOf(session);
    const operations =
      own === null
        ? reachOf(base, request.mode).operations
        : ownTypeReach(own.base, ownServerUrl !== null).operations;
    return {
      deps,
      session,
      key: run.agentType,
      base,
      about,
      // The profile stored with the run holds, whatever the manifest says by now.
      offered: offeredOperations(run.safety, operations, { custom: own !== null }),
      ownTools: await ownToolsOf(session, ownServerUrl),
      ownServerUrl,
      ...(language === null ? {} : { language }),
    };
  }

  /** The language of what the run writes: the one its brief names, or its campaign's. */
  async function languageOf(session: Session): Promise<string | null> {
    const { brief, campaign_id: campaignId } = session.request;
    const named = z.looseObject({ language: z.string().min(1) }).safeParse(brief);
    if (named.success) return named.data.language;
    if (campaignId === null) return null;
    const row = await session.job(({ trx }) =>
      trx
        .selectFrom('campaigns')
        .select('language')
        .where('org_id', '=', session.orgId)
        .where('id', '=', campaignId)
        .executeTakeFirst(),
    );
    return row?.language ?? null;
  }

  async function ownToolsOf(session: Session, url: string | null): Promise<readonly OwnServerTool[]> {
    const { ownServer } = deps;
    if (url === null || ownServer === null) return [];
    const { run, orgId } = session;
    const listOf = (pieces: readonly Piece[]) => pieces.find(({ content }) => content.once === 'own_tools');
    let found: readonly OwnServerTool[] = [];
    if (listOf(session.pieces) !== undefined) {
      // Read before. `once` answers it.
    } else if (run.sourceKind === 'replay') {
      // A replay reaches nothing outside: it has the tools that the run before was given.
      const source = await session.job((call) => readTrace(call.trx, orgId, run.sourceRunId ?? ''));
      found = (listOf(source?.pieces ?? [])?.content.value ?? []) as readonly OwnServerTool[];
    } else {
      try {
        found = await ownServer.tools(url);
      } catch (error) {
        throw failRun(`The organization's own MCP server did not answer: ${(error as Error).message}`);
      }
    }
    return session.once('own_tools', async () => ({ value: found }));
  }

  /** One subagent's job, from its brief to its recorded result. */
  async function runJob(working: Working): Promise<void> {
    const { session, key, about } = working;
    const { request } = session;
    if (key === 'custom') {
      const own = await session.job((call) => readOwnType(call.trx, about.orgId, session.run.agentId ?? ''));
      const { job, records } = ownTypeBriefSchema.parse(request.brief);
      const listed = records.map((record) => `- ${record.kind} ${record.id}`);
      const text = listed.length === 0 ? job : [job, '', 'Records it is about:', ...listed].join('\n');
      const shape = shapeOfJson(own?.resultSchema ?? { type: 'object' });
      const results = await converse(working, {
        prompt: await promptFor(working, text, {}),
        phases: [{ task: ownSubagentTypes.model_task, result: 'result' }],
        shapes: { result: ceilingOver(shape, runLimits.result_tokens) },
      });
      await session.finish('done', { result: { value: results.values.result ?? null, recorded: [] } });
      return;
    }
    const definition = deps.catalog.get(key);
    const gatherKit = kitFor(
      session,
      'gather',
      { ...fullReach(key, about.runId), operations: working.offered },
      false,
    );
    const gathered = (await definition.gather?.(request.brief, about, gatherKit)) ?? {};
    const { settled, withoutModel, check, notProviders } = gathered;
    const { results } = definition;
    if (settled !== undefined) return finishWith(settled);
    // The prompt is stored first, so that the trace shows it also where every model is down.
    const prompt = await promptFor(working, definition.job(request.brief, about), gathered);
    let values: Readonly<Record<string, unknown>>;
    let last: string | null;
    try {
      ({ values, last } = await converse(working, {
        prompt,
        ...(notProviders === undefined ? {} : { notProviders }),
        ...(check === undefined ? {} : { check }),
        phases: gathered.phases ?? definition.phases(request.brief, about),
        shapes: shapesOf(results),
        waitAfter: definition.waitAfter,
        ...(definition.noProgressSeconds === undefined
          ? {}
          : { noProgressSeconds: definition.noProgressSeconds }),
      }));
    } catch (error) {
      const failed = error instanceof Leave && error.how.kind === 'end' && error.how.state === 'failed';
      if (withoutModel === undefined || !failed) throw error;
      return finishWith(withoutModel, error.how.reason);
    }
    const recorded = await recordResults(working, results, values);
    await session.finish('done', {
      result: { value: last === null ? null : values[last], values, recorded },
    });

    /** Ends the run with what code found, in the shapes that a model's results have. */
    async function finishWith(found: Readonly<Record<string, unknown>>, reason?: string): Promise<void> {
      const checked = Object.fromEntries(
        Object.entries(found).map(([name, value]) => {
          const shape = results[name];
          if (shape === undefined) throw new Error(`${key} has no result ${name}`);
          return [name, shape.schema.parse(value)];
        }),
      );
      const recorded = await recordResults(working, results, checked);
      await session.finish('done', {
        result: { value: Object.values(checked).at(-1) ?? null, values: checked, recorded },
        ...(reason === undefined ? {} : { partial: true, reason }),
      });
    }
  }

  /** Ends a run that did not come to its result, with what it has. */
  async function endEarly(
    session: Session,
    state: 'failed' | 'stopped_budget',
    reason: string,
  ): Promise<RunState> {
    const { kind } = session.request;
    const answers = session.steps().filter(({ kind: of, state: at }) => of === 'model_call' && at === 'done');
    const said = answers.findLast(({ output }) => output?.output != null || output?.text)?.output;
    const value = said?.output ?? said?.text ?? null;
    return session.finish(
      state,
      value === null ? { reason } : { reason, partial: true, result: { value, recorded: [] } },
      async (call, run) => {
        if (kind === 'turn') await closeTurn(call, deps, run, { failed: true, reason });
        else if (state === 'failed') await afterFailure(call, deps, { ...run, stateReason: reason });
      },
    );
  }

  return {
    async work({ orgId, runId, signal }) {
      const taken = await take(orgId, runId);
      if ('state' in taken) {
        const { tell, ...worked } = taken;
        if (tell !== undefined) await tellPerson(deps, tell);
        return worked;
      }
      const { request, stepsAre } = taken;
      const session = await openSession(deps, {
        orgId,
        runId,
        request,
        stepsAre,
        ...(signal === undefined ? {} : { signal }),
      });
      try {
        const working = await open(session);
        if (request.kind === 'chat') await runChat(working);
        else if (request.kind === 'turn') await runTurn(working);
        else await runJob(working);
        return { state: 'done' };
      } catch (error) {
        if (!(error instanceof Leave)) throw error;
        const { how } = error;
        switch (how.kind) {
          case 'waiting':
            return { state: 'waiting', until: how.until };
          case 'held':
            return { state: 'held' };
          case 'gone': {
            const now = await session.job((call) => readRun(call.trx, orgId, runId));
            return { state: now?.state ?? 'stopped' };
          }
          case 'end': {
            const state = await endEarly(session, how.state, how.reason);
            if (how.state === 'failed') {
              hooks.alert({
                kind: 'failed_run',
                orgId,
                runId,
                agentId: session.run.agentId,
                detail: how.reason,
              });
            }
            return { state };
          }
        }
      }
    },
  };
}

async function baseOf(trx: Trx, run: RunRow): Promise<AgentTypeKey> {
  // Its row is never deleted while a run names it, and a run without one ends at its first step.
  return (await baseOfRun(trx, run)) ?? 'analyst';
}

const ceilingOver = (shape: OutputShape, tokens: number): OutputShape => ({
  schema: shape.schema,
  check(value) {
    const checked = shape.check(value);
    if (!checked.ok || JSON.stringify(checked.value).length / 4 <= tokens) return checked;
    return { ok: false, error: `The result is longer than ${tokens} tokens. Keep what decides.` };
  },
});
