/** `run.list`, `run.get` and `run.step_get`. Chapter 18 section 6, chapter 03 section 8. */
import { refuse } from '@superseo/api-contract/ops';
import contracts, { type runSchema, type runStepFullSchema } from '@superseo/api-contract/ops/main/run';
import { type RawBuilder, sql } from 'kysely';
import { z } from 'zod';
import { actorsOf } from '../../../actors.ts';
import type { ReadContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import { type OwnRow, ownItems, visibleItems } from '../../../domain/knowledge/index.ts';
import { namesOf, recordsOf } from '../../../domain/runs/about.ts';
import { levelsOf } from '../../../domain/runs/level.ts';
import { shownReason, withoutModels } from '../../../domain/runs/models.ts';
import { takeOutside } from '../../../domain/runs/outside.ts';
import { findRun, isPrivateRun } from '../../../domain/runs/private.ts';
import {
  lastStop,
  type RunAgentType,
  type RunRecord,
  type RunState,
  readRequests,
  readRuns,
  type StoppedBy,
  showRuns,
  startedFrom,
} from '../../../domain/runs/rows.ts';
import { readStepContent, sees } from '../../../domain/runs/step-content.ts';
import { readSteps, type ShownStep, withoutContent } from '../../../domain/runs/steps.ts';
import { mustBeThere } from '../../../named.ts';
import { isAfter, readCursor, toPage } from '../../../page.ts';

type Run = z.infer<typeof runSchema>;
type FullStep = z.infer<typeof runStepFullSchema>;

const costPlaceSchema = z.tuple([z.int().min(0), z.uuid()]);

/** The place in a list by cost, where the newest-first cursor does not hold. */
function readCostCursor(cursor: string | undefined): z.infer<typeof costPlaceSchema> | undefined {
  if (cursor === undefined) return undefined;
  try {
    return costPlaceSchema.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')));
  } catch {
    throw refuse.invalid('cursor', 'Give next_cursor of the page before, as it came, with the same order.');
  }
}

const allOf = (conditions: readonly RawBuilder<unknown>[]): RawBuilder<unknown> =>
  conditions.length === 0 ? sql`true` : sql.join([...conditions], sql` and `);

const escaped = (words: string): string => words.replace(/[\\%_]/g, (sign) => `\\${sign}`);

/** The run that a hand-off or a list names, in the tree. */
async function treeOf(ctx: ReadContext, run: RunRecord) {
  const own = (await readSteps(ctx, [run.id])).get(run.id) ?? [];
  const childIds = own.flatMap(({ child_run_id }) => (child_run_id === null ? [] : [child_run_id]));
  const below = await readSteps(ctx, childIds);
  const shown = <Step extends ShownStep>(steps: Step[]): Step[] =>
    run.is_private ? steps.map(withoutContent) : steps;
  return shown(own).map((step) => ({ ...step, steps: shown(below.get(step.child_run_id ?? '') ?? []) }));
}

/** The trace id of an export: the one that a coding agent's own trace carries, or the run's. */
const traceIdOf = (run: RunRecord): string =>
  /^[0-9a-f]{2}-([0-9a-f]{32})-/.exec(run.trace_context ?? '')?.[1] ?? run.id.replaceAll('-', '');

async function usageOf(ctx: ReadContext, runId: string): Promise<Run['usage']> {
  const { rows } = await sql<{
    provider: string;
    tier: string | null;
    calls: string;
    cost: string;
    input: string;
    cached: string;
    output: string;
  }>`
    with recursive below as (
      select id from runs where org_id = ${ctx.orgId} and id = ${runId}
      union all
      select r.id from runs r join below b on r.parent_run_id = b.id where r.org_id = ${ctx.orgId}
    )
    select provider, tier, count(*) as calls, sum(cost_micros) as cost,
      sum(input_tokens + cache_read_tokens + cache_write_tokens) as input, sum(cache_read_tokens) as cached,
      sum(output_tokens + reasoning_tokens) as output
    from model_calls
    where org_id = ${ctx.orgId} and not is_shadow and run_id in (select id from below)
    group by provider, tier order by sum(cost_micros) desc, provider, tier`.execute(ctx.trx);
  const sum = (field: 'calls' | 'input' | 'cached' | 'output') =>
    rows.reduce((total, row) => total + Number(row[field]), 0);
  return {
    model_calls: sum('calls'),
    input_tokens: sum('input'),
    cached_tokens: sum('cached'),
    output_tokens: sum('output'),
    by_provider: rows.map(({ provider, tier, calls, cost }) => ({
      provider,
      tier,
      model_calls: Number(calls),
      cost_micros: Number(cost),
    })),
  };
}

async function versionsOf(ctx: ReadContext, run: RunRecord): Promise<Run['instruction_versions']> {
  if (run.instruction_version_ids.length === 0) return [];
  const rows = await ctx.trx
    .selectFrom('instruction_versions as v')
    .innerJoin('instructions as i', 'i.id', 'v.instruction_id')
    .select(['v.id', 'v.version', 'v.org_id', 'i.layer'])
    .where('v.id', 'in', [...run.instruction_version_ids])
    .execute();
  return run.instruction_version_ids.flatMap((id) => {
    const row = rows.find((found) => found.id === id);
    return row === undefined
      ? []
      : [{ id, layer: row.layer, version: row.version, is_platform: row.org_id === null }];
  });
}

const itemVersionsSchema = z.array(z.looseObject({ item_id: z.uuid(), version: z.int() })).catch([]);

async function knowledgeOf(ctx: ReadContext, run: RunRecord): Promise<Run['knowledge_items']> {
  const items = itemVersionsSchema.parse(run.knowledge_item_versions);
  if (items.length === 0) return [];
  const ids = items.map(({ item_id }) => item_id);
  const visible = await visibleItems(ctx);
  const { rows } = await sql<Pick<OwnRow, 'id' | 'title' | 'fits' | 'plan_items' | 'has_say'>>`
    select o.id, o.title, o.fits, o.plan_items, o.has_say
    from ${ownItems(ctx, run.product_id)} o
    where o.id = any (${ids}::uuid[])`.execute(ctx.trx);
  const titles = new Map(rows.map((row) => [row.id, visible.shows(row) ? row.title : null] as const));
  return items.map(({ item_id: id, version }) => ({ id, version, title: titles.get(id) ?? null }));
}

/** What a run brought: the last piece of its content. */
async function resultsOf(ctx: ReadContext, runIds: readonly string[]) {
  if (runIds.length === 0) return new Map<string, { value: unknown; recorded: unknown[] }>();
  const rows = await ctx.trx
    .selectFrom('run_content')
    .select(['run_id', 'content'])
    .where('org_id', '=', ctx.orgId)
    .where('run_id', 'in', [...runIds])
    .where('step_id', 'is', null)
    .where('kind', '=', 'result')
    .where('is_shadow', '=', false)
    .orderBy('created_at')
    .execute();
  return new Map(
    rows.map(({ run_id, content }) => {
      const { value = null, recorded } = content as { value?: unknown; recorded?: unknown };
      return [run_id, { value, recorded: Array.isArray(recorded) ? recorded : [] }] as const;
    }),
  );
}

/** The value of a stored text, with what came from outside named in it and given apart. */
function ours(ctx: ReadContext, value: unknown): unknown {
  const taken = takeOutside(value);
  for (const text of taken.outside) ctx.outside(text);
  return taken.value;
}

export const read = mainPart(contracts, {
  'run.list': {
    async run(ctx, input) {
      await mustBeThere(ctx, input);
      const { orgId } = ctx;
      const productId = input.product_id ?? ctx.productId;
      const hidden = await isPrivateRun(ctx);
      const filters: RawBuilder<unknown>[] = [];
      if (productId !== null) filters.push(sql`r.product_id = ${productId}`);
      if (input.agent_types !== undefined)
        filters.push(sql`r.agent_type = any(${input.agent_types}::text[])`);
      if (input.agent_id !== undefined) filters.push(sql`r.agent_id = ${input.agent_id}`);
      if (input.started_from !== undefined) filters.push(startedFrom(input.started_from));
      if (input.started_after !== undefined) {
        filters.push(sql`r.created_at >= ${input.started_after}::timestamptz`);
      }
      if (input.started_before !== undefined) {
        filters.push(sql`r.created_at < ${input.started_before}::timestamptz`);
      }
      if (input.parent_run_id !== undefined) filters.push(sql`r.parent_run_id = ${input.parent_run_id}`);
      if (input.top_level === true) filters.push(sql`r.parent_run_id is null`);
      if (input.min_cost_micros !== undefined) filters.push(sql`r.spent_micros >= ${input.min_cost_micros}`);
      const stoppedBy: readonly StoppedBy[] = input.stopped_by ?? ['breakpoint', 'budget'];
      const stoppedAt = lastStop(ctx, stoppedBy);
      if (input.stopped_by !== undefined || input.order === 'last_stop') {
        filters.push(sql`${stoppedAt} is not null`);
      }
      if (input.search !== undefined) {
        const words = `%${escaped(input.search)}%`;
        // What a private chat is about must not be found by trying words.
        filters.push(sql`(r.id::text like ${`${escaped(input.search.toLowerCase())}%`} or (not ${hidden} and (
          ${shownReason(ctx)} ilike ${words} or exists (select 1 from run_content c where c.org_id = ${orgId}
            and c.run_id = r.id and c.step_id is null and c.kind = 'job' and not c.is_shadow
            and (c.content#>>'{request,brief}' ilike ${words} or c.content#>>'{request,becomes}' ilike ${words})))))`);
      }
      const inStates = input.states === undefined ? [] : [sql`r.state = any(${input.states}::text[])`];
      const counted = await sql<{ state: RunState; runs: string; cost: string }>`
        select r.state, count(*) as runs, sum(r.spent_micros) as cost from runs r
          where r.org_id = ${orgId} and ${allOf(filters)} group by r.state`.execute(ctx.trx);
      const countOf = (state: RunState) => Number(counted.rows.find((row) => row.state === state)?.runs ?? 0);
      const inTotal = counted.rows.filter(({ state }) => input.states?.includes(state) ?? true);

      const wanted = [...filters, ...inStates];
      let page: { items: RunRecord[]; next_cursor: string | null };
      if (input.order === 'cost') {
        const place = readCostCursor(input.cursor);
        if (place !== undefined) wanted.push(sql`(r.spent_micros, r.id) < (${place[0]}, ${place[1]}::uuid)`);
        const rows = await readRuns(
          ctx,
          allOf(wanted),
          sql`order by r.spent_micros desc, r.id desc limit ${input.limit + 1}`,
        );
        const items = rows.slice(0, input.limit);
        const last = rows.length > input.limit ? items.at(-1) : undefined;
        page = {
          items,
          next_cursor:
            last === undefined
              ? null
              : Buffer.from(JSON.stringify([last.spent_micros, last.id])).toString('base64url'),
        };
      } else if (input.order === 'last_stop') {
        const place = readCursor(input.cursor);
        if (place !== undefined) {
          wanted.push(sql`(${stoppedAt}, r.id) < (${place[0]}::timestamptz, ${place[1]}::uuid)`);
        }
        const rows = await readRuns(
          ctx,
          allOf(wanted),
          sql`order by ${stoppedAt} desc, r.id desc limit ${input.limit + 1}`,
        );
        const ids = rows.map(({ id }) => id);
        const stops = await sql<{ id: string; at: Date }>`
          select r.id, ${stoppedAt} as at from runs r
            where r.org_id = ${orgId} and r.id = any(${ids}::uuid[])`.execute(ctx.trx);
        const atOf = new Map(stops.rows.map(({ id, at }) => [id, at]));
        page = toPage(
          rows,
          input.limit,
          (row) => [atOf.get(row.id) ?? row.created_at, row.id],
          (row) => row,
        );
      } else {
        const rows = await readRuns(
          ctx,
          allOf([...wanted, isAfter('r.created_at', 'r.id', readCursor(input.cursor))]),
          sql`order by r.created_at desc, r.id desc limit ${input.limit + 1}`,
        );
        page = toPage(
          rows,
          input.limit,
          (row) => [row.created_at, row.id],
          (row) => row,
        );
      }
      return {
        items: await showRuns(ctx, page.items),
        next_cursor: page.next_cursor,
        counts: {
          queued: countOf('queued'),
          running: countOf('running'),
          waiting: countOf('waiting'),
          done: countOf('done'),
          failed: countOf('failed'),
          stopped_budget: countOf('stopped_budget'),
          stopped: countOf('stopped'),
        },
        total: {
          runs: inTotal.reduce((sum, { runs }) => sum + Number(runs), 0),
          cost_micros: inTotal.reduce((sum, { cost }) => sum + Number(cost), 0),
        },
      };
    },
  },

  'run.get': {
    async run(ctx, { run_id: runId }): Promise<Run> {
      const { trx, orgId } = ctx;
      await findRun(ctx, runId);
      const [run] = await readRuns(ctx, sql`r.id = ${runId}`);
      const [row] = await showRuns(ctx, run === undefined ? [] : [run]);
      if (run === undefined || row === undefined) throw refuse.notFound('run');
      const request = (await readRequests(ctx, [runId])).get(runId);
      const content = run.is_private ? 'private' : request === undefined ? 'no_longer_kept' : 'kept';
      const result = run.is_private ? undefined : (await resultsOf(ctx, [runId])).get(runId);
      const steps = await treeOf(ctx, run);
      const parents = run.parent_run_id === null ? [] : await readRuns(ctx, sql`r.id = ${run.parent_run_id}`);
      const [parent] = await showRuns(ctx, parents);
      const copies = await trx
        .selectFrom('runs')
        .select(['id', 'source_kind', 'state', 'created_at'])
        .where('org_id', '=', orgId)
        .where('source_run_id', '=', runId)
        .orderBy('created_at')
        .orderBy('id')
        .execute();
      const approvals = await trx
        .selectFrom('approvals')
        .select(['id', 'operation', 'state', 'standing_approval_id', 'created_at', 'expires_at'])
        .where('org_id', '=', orgId)
        .where('asked_run_id', '=', runId)
        .orderBy('created_at')
        .orderBy('id')
        .execute();
      const audited = await trx
        .selectFrom('audit_log')
        .select((eb) => eb.fn.countAll().as('rows'))
        .where('org_id', '=', orgId)
        .where('run_id', '=', runId)
        .executeTakeFirstOrThrow();
      const records = run.is_private || request === undefined ? [] : recordsOf(request);
      const names = await namesOf(trx, orgId, records);
      const stoppedBy = { by: run.stopped_by, via: run.stopped_via_login_id };
      const named = await actorsOf(ctx, [stoppedBy]);
      const inState = (state: ShownStep['state']) => steps.filter((step) => step.state === state).length;
      return {
        ...row,
        content,
        request:
          run.is_private || request === undefined
            ? null
            : {
                kind: request.kind,
                brief: ours(ctx, request.brief ?? null),
                mode: request.mode,
                becomes: request.becomes,
                campaign_id: request.campaign_id,
              },
        result: ours(ctx, result?.value ?? null),
        recorded: ours(ctx, result?.recorded ?? []) as unknown[],
        steps,
        steps_by_state: {
          running: inState('running'),
          done: inState('done'),
          failed: inState('failed'),
          waiting: inState('waiting'),
        },
        usage: await usageOf(ctx, runId),
        deadline_at: run.deadline_at?.toISOString() ?? null,
        waited_ms: run.waited_seconds * 1000,
        stopped_by: named(stoppedBy),
        instruction_versions: await versionsOf(ctx, run),
        knowledge_items: await knowledgeOf(ctx, run),
        serves: records.map(({ kind, id }) => ({ kind, id, name: names.get(`${kind}:${id}`) ?? null })),
        parent:
          parent === undefined
            ? null
            : {
                run_id: parent.id,
                agent_type: parent.agent_type,
                agent_name: parent.agent_name,
                state: parent.state,
              },
        copies: copies.map(({ id, source_kind, state, created_at }) => ({
          run_id: id,
          kind: source_kind as Run['copies'][number]['kind'],
          state: state as RunState,
          created_at: created_at.toISOString(),
        })),
        approvals: approvals.map((approval) => ({
          ...approval,
          created_at: approval.created_at.toISOString(),
          expires_at: approval.expires_at?.toISOString() ?? null,
        })),
        audit_rows: Number(audited.rows),
        trace_id: traceIdOf(run),
      };
    },
  },

  'run.step_get': {
    async run(ctx, { run_id: runId, seq }): Promise<FullStep> {
      const found = await findRun(ctx, runId);
      const [run] = await readRuns(ctx, sql`r.id = ${runId}`);
      const step = run === undefined ? undefined : (await treeOf(ctx, run)).find((one) => one.seq === seq);
      if (step === undefined) throw refuse.notFound('step');
      ctx.show({ step: String(seq) });
      const clean = await withoutModels(ctx, [runId]);
      const isKept = (await readRequests(ctx, [runId])).has(runId);
      const stepIds = await ctx.trx
        .selectFrom('run_steps')
        .select('id')
        .where('org_id', '=', ctx.orgId)
        .where('run_id', '=', runId)
        .where('seq', '=', seq)
        .execute();
      const calls = await ctx.trx
        .selectFrom('model_calls')
        .select([
          'provider',
          'tier',
          'outcome',
          'created_at',
          'input_tokens',
          'cache_read_tokens',
          'cache_write_tokens',
          'output_tokens',
          'reasoning_tokens',
          'cost_micros',
        ])
        .where('org_id', '=', ctx.orgId)
        .where('run_id', '=', runId)
        .where(
          'run_step_id',
          'in',
          stepIds.map(({ id }) => id),
        )
        .where('is_shadow', '=', false)
        .orderBy('created_at')
        .orderBy('id')
        .execute();
      const sum = (amount: (call: (typeof calls)[number]) => number) =>
        calls.reduce((total, call) => total + amount(call), 0);
      const parts = found.is_private
        ? { input: null, output: null, knowledge: null, withheld: null, prompt: [], route: null, facts: [] }
        : await readStepContent(ctx, runId, step, clean);
      const [child] = step.child_run_id === null ? [] : await readRuns(ctx, sql`r.id = ${step.child_run_id}`);
      const handed =
        child === undefined || child.is_private || found.is_private
          ? undefined
          : (await resultsOf(ctx, [child.id])).get(child.id);
      return {
        ...step,
        run_id: runId,
        content: found.is_private ? 'private' : isKept ? 'kept' : 'no_longer_kept',
        input: parts.input,
        output: parts.output,
        knowledge: parts.knowledge,
        withheld: parts.withheld,
        prompt: parts.prompt,
        route: parts.route,
        facts: parts.facts,
        handed_back:
          child === undefined
            ? null
            : {
                run_id: child.id,
                agent_type: child.agent_type as RunAgentType,
                state: child.state as RunState,
                partial: child.partial,
                result: await handedBack(ctx, handed?.value ?? null),
              },
        usage:
          step.kind !== 'model_call'
            ? null
            : {
                input_tokens: sum((c) => c.input_tokens + c.cache_read_tokens + c.cache_write_tokens),
                cached_tokens: sum((c) => c.cache_read_tokens),
                output_tokens: sum((c) => c.output_tokens + c.reasoning_tokens),
                cost_micros: sum((c) => c.cost_micros),
              },
        tries: calls
          .filter(({ outcome }) => outcome !== 'ok')
          .map(({ provider, tier, outcome, created_at }) => ({
            provider,
            tier,
            outcome,
            at: created_at.toISOString(),
          })),
      };
    },
  },
});

/** The result of a subagent, of which the quotes are shown where the trace is. */
async function handedBack(ctx: ReadContext, value: unknown): Promise<unknown> {
  const levels = await levelsOf(ctx);
  return sees(levels, 'run_trace', 'summaries') ? ours(ctx, value) : takeOutside(value).value;
}
