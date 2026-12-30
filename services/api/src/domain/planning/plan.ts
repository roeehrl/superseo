/** The whole plan of a product, for its screen and for the agents. Chapter 18a section 9.3. */
import type { ProductState } from '@superseo/api-contract/manifest/machines/product';
import type { RunState } from '@superseo/api-contract/manifest/machines/run';
import type { InputOf, OutputOf } from '@superseo/api-contract/ops';
import { type KnowledgeSurface, knowledgeSurfaceSchema } from '@superseo/api-contract/ops/main/knowledge';
import type contracts from '@superseo/api-contract/ops/main/plan';
import { actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { decisionsPaused } from '../machines/guards.ts';
import { findProduct } from '../products/index.ts';
import { agentNameOf } from '../runs/about.ts';
import { readSteps } from '../runs/steps.ts';
import { type ItemRow, type ShownItem, showItems, showKnowledge } from './items.ts';
import { currentVersion, findPlan, leftOutOf, makerOf, showVersion } from './plan-row.ts';

type Operation = (typeof contracts)['operations']['plan.get'];
type Shown = OutputOf<Operation>;

/** How many withdrawn items the plan shows under it. */
const mostEarlier = 50;
const surfaces: readonly KnowledgeSurface[] = knowledgeSurfaceSchema.options;
const openItems: readonly string[] = ['proposed', 'accepted', 'running'];
const atWork: readonly string[] = ['queued', 'running', 'waiting'];

async function newestPlannerRun(ctx: ReadContext, productId: string, since: Date | null) {
  let query = ctx.trx
    .selectFrom('runs')
    .select(['id', 'state', 'state_reason', 'created_at', 'finished_at'])
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', productId)
    .where('agent_type', '=', 'planner');
  if (since !== null) query = query.where('created_at', '>=', since);
  const run = await query.orderBy('created_at', 'desc').orderBy('id', 'desc').limit(1).executeTakeFirst();
  if (run === undefined) return null;
  return {
    id: run.id,
    state: run.state as RunState,
    state_reason: run.state_reason,
    created_at: run.created_at.toISOString(),
    ended_at: run.finished_at?.toISOString() ?? null,
  };
}

const stripMarkdown = (text: string): string =>
  text
    .replaceAll(/\*\*([^*]+)\*\*/g, '$1')
    .replaceAll(/__([^_]+)__/g, '$1')
    .replaceAll(/`([^`]+)`/g, '$1')
    .replaceAll(/\s+/g, ' ')
    .trim();

const shortSourceLabel = (url: string | null, repository: string | null): string | null => {
  if (repository !== null && repository.trim() !== '') return repository.trim();
  if (url === null || url.trim() === '') return null;
  try {
    const parsed = new URL(url);
    const path = parsed.pathname.replace(/\/+$/, '');
    return `${parsed.host.replace(/^www\./i, '')}${path}`;
  } catch {
    return url.trim();
  }
};

const engineLabel = (engine: string | null, kind: string | null): string => {
  if (engine === 'site' || kind === 'site') return 'Website';
  if (engine === 'oss' || kind === 'repository') return 'Open-source repository';
  if (engine === 'stores' || kind === 'store_listing') return 'App store listing';
  return 'Source';
};

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

function summarizeResearchResult(value: unknown): { summary: string | null; highlights: string[] } {
  const root = asRecord(value);
  if (root === null) return { summary: null, highlights: [] };
  const inner = asRecord(root.result) ?? asRecord(root.report) ?? asRecord(root.value) ?? root;
  const textCandidate =
    typeof inner.summary === 'string'
      ? inner.summary
      : typeof inner.answer === 'string'
        ? inner.answer
        : typeof inner.text === 'string'
          ? inner.text
          : typeof root.value === 'string'
            ? root.value
            : null;
  let summary = textCandidate !== null ? stripMarkdown(textCandidate).slice(0, 260) : null;
  const highlights: string[] = [];
  for (const key of ['findings', 'takeaways', 'highlights', 'channels', 'audiences', 'competitors']) {
    const list = inner[key];
    if (!Array.isArray(list)) continue;
    for (const entry of list) {
      if (highlights.length >= 4) break;
      const line =
        typeof entry === 'string'
          ? entry
          : (() => {
              const obj = asRecord(entry);
              if (obj === null) return null;
              const raw =
                obj.finding ?? obj.summary ?? obj.what ?? obj.name ?? obj.title ?? obj.text ?? obj.claim;
              return typeof raw === 'string' ? raw : null;
            })();
      if (line !== null) {
        const cleaned = stripMarkdown(line).slice(0, 160);
        if (cleaned !== '' && !highlights.includes(cleaned)) highlights.push(cleaned);
      }
    }
    if (highlights.length >= 4) break;
  }
  if (summary === null && Array.isArray(inner.findings) && inner.findings.length > 0) {
    summary = `${inner.findings.length} market & channel ${inner.findings.length === 1 ? 'finding' : 'findings'}`;
  }
  return { summary, highlights };
}

async function recentPlanningRuns(
  ctx: ReadContext,
  productId: string,
  since: Date | null,
): Promise<NonNullable<Shown['planning_runs']>> {
  let query = ctx.trx
    .selectFrom('runs')
    .select([
      'id',
      'agent_type',
      'state',
      'state_reason',
      'steps_used',
      'max_steps',
      'spent_micros',
      'budget_micros',
      'created_at',
      'started_at',
      'finished_at',
    ])
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', productId)
    .where('agent_type', 'in', ['auditor', 'researcher', 'planner']);
  if (since !== null) query = query.where('created_at', '>=', since);
  const rawRows = await query.orderBy('created_at', 'asc').orderBy('id', 'asc').limit(30).execute();
  if (rawRows.length === 0) return [];

  const runIds = rawRows.map((r) => r.id);
  const [contentRows, sources, audits, findings, stepsByRun] = await Promise.all([
    ctx.trx
      .selectFrom('run_content')
      .select(['run_id', 'kind', 'content'])
      .where('org_id', '=', ctx.orgId)
      .where('run_id', 'in', runIds)
      .where('kind', 'in', ['job', 'result'])
      .execute(),
    ctx.trx
      .selectFrom('product_sources')
      .select(['id', 'kind', 'url', 'repository'])
      .where('org_id', '=', ctx.orgId)
      .where('product_id', '=', productId)
      .execute(),
    ctx.trx
      .selectFrom('audits')
      .select(['id', 'run_id', 'source_id', 'engine'])
      .where('org_id', '=', ctx.orgId)
      .where('product_id', '=', productId)
      .execute(),
    ctx.trx
      .selectFrom('audit_findings')
      .select(['audit_id', 'result', 'severity', 'check', 'result_reason', 'evidence'])
      .where('org_id', '=', ctx.orgId)
      .where('product_id', '=', productId)
      .execute(),
    readSteps(ctx, runIds),
  ]);

  const sourceById = new Map(sources.map((s) => [s.id, s]));
  const auditByRun = new Map(audits.filter((a) => a.run_id !== null).map((a) => [a.run_id as string, a]));
  const findingsByAudit = new Map<string, typeof findings>();
  for (const finding of findings) {
    const bucket = findingsByAudit.get(finding.audit_id) ?? [];
    bucket.push(finding);
    findingsByAudit.set(finding.audit_id, bucket);
  }
  const briefByRun = new Map<string, Record<string, unknown>>();
  const resultByRun = new Map<string, unknown>();
  for (const row of contentRows) {
    if (row.kind === 'job' && !briefByRun.has(row.run_id)) {
      const content = asRecord(row.content);
      const req = asRecord(content?.request);
      const brief = asRecord(req?.brief);
      if (brief !== null) briefByRun.set(row.run_id, brief);
    } else if (row.kind === 'result') {
      resultByRun.set(row.run_id, row.content);
    }
  }

  const slotKeyOf = (row: (typeof rawRows)[number]): string => {
    if (row.agent_type !== 'auditor') return row.agent_type;
    const brief = briefByRun.get(row.id);
    const audit = auditByRun.get(row.id);
    const sourceId = typeof brief?.source_id === 'string' ? brief.source_id : (audit?.source_id ?? null);
    const engine = typeof brief?.engine === 'string' ? brief.engine : (audit?.engine ?? null);
    return `auditor:${sourceId ?? engine ?? row.id}`;
  };

  // Deduplicate superseded failed/stopped runs when a newer run exists for the same slot.
  const latestBySlot = new Map<string, string>();
  for (const row of rawRows) latestBySlot.set(slotKeyOf(row), row.id);
  const rows = rawRows.filter((row) => {
    if (row.state !== 'failed' && row.state !== 'stopped_budget' && row.state !== 'stopped') return true;
    return latestBySlot.get(slotKeyOf(row)) === row.id;
  });

  const totalAuditors = rows.filter((r) => r.agent_type === 'auditor').length;
  let auditorIndex = 0;
  const nowMs = ctx.now.getTime();
  return rows.map((row) => {
    const startMs = row.started_at?.getTime() ?? null;
    const endMs = row.finished_at?.getTime() ?? nowMs;
    const activeMs = startMs === null ? 0 : Math.max(0, endMs - startMs);
    const steps = (stepsByRun.get(row.id) ?? []).map((step) => ({
      seq: step.seq,
      kind: step.kind,
      state: step.state,
      name: step.name,
      operation: step.operation,
      task: step.task,
      summary: typeof step.summary === 'string' ? stripMarkdown(step.summary) : null,
      duration_ms: step.duration_ms,
      cost_micros: step.cost_micros,
      ...(step.is_error === true ? { is_error: true } : {}),
    }));

    let agent_name = agentNameOf(row.agent_type, null);
    let target_label: string | null = null;
    let result_summary: string | null = null;
    let highlights: string[] = [];

    if (row.agent_type === 'auditor') {
      auditorIndex += 1;
      const brief = briefByRun.get(row.id);
      const audit = auditByRun.get(row.id);
      const sourceId = typeof brief?.source_id === 'string' ? brief.source_id : (audit?.source_id ?? null);
      const source = sourceId !== null ? sourceById.get(sourceId) : undefined;
      const engine = typeof brief?.engine === 'string' ? brief.engine : (audit?.engine ?? null);
      const surface = engineLabel(engine, source?.kind ?? null);
      agent_name = totalAuditors > 1 ? `Auditor ${auditorIndex} · ${surface}` : `Auditor · ${surface}`;
      target_label = shortSourceLabel(source?.url ?? null, source?.repository ?? null);

      if (row.state === 'done') {
        const auditFindings = audit !== undefined ? (findingsByAudit.get(audit.id) ?? []) : [];
        if (auditFindings.length > 0) {
          const issues = auditFindings.filter((f) => f.result !== 'pass');
          const passed = auditFindings.length - issues.length;
          result_summary = `${issues.length} findings to address · ${passed} passing checks`;
          const severityRank = (s: string) => (s === 'high' ? 0 : s === 'medium' ? 1 : 2);
          highlights = [...issues]
            .sort((a, b) => severityRank(a.severity) - severityRank(b.severity))
            .slice(0, 4)
            .map((f) => {
              const evidenceWhat =
                typeof asRecord(f.evidence)?.what === 'string'
                  ? (asRecord(f.evidence)?.what as string)
                  : null;
              const label = f.result_reason ?? evidenceWhat ?? f.check.replaceAll('_', ' ');
              return stripMarkdown(label).slice(0, 160);
            });
        } else {
          const parsed = summarizeResearchResult(resultByRun.get(row.id));
          result_summary = parsed.summary ?? 'Audit finished.';
          highlights = parsed.highlights;
        }
      }
    } else if (row.agent_type === 'researcher') {
      agent_name = 'Researcher · Market & channels';
      if (row.state === 'done') {
        const parsed = summarizeResearchResult(resultByRun.get(row.id));
        result_summary = parsed.summary;
        highlights = parsed.highlights;
      }
    } else if (row.agent_type === 'planner') {
      agent_name = 'Planner · First plan';
      if (row.state === 'done') {
        result_summary = 'Assembled the first plan.';
      }
    }

    return {
      id: row.id,
      agent_type: row.agent_type,
      agent_name,
      target_label,
      result_summary,
      highlights,
      state: row.state as RunState,
      state_reason: row.state_reason,
      steps_used: row.steps_used,
      max_steps: row.max_steps,
      cost_micros: Number(row.spent_micros),
      budget_micros: Number(row.budget_micros),
      active_ms: activeMs,
      created_at: row.created_at.toISOString(),
      started_at: row.started_at?.toISOString() ?? null,
      ended_at: row.finished_at?.toISOString() ?? null,
      steps,
    };
  });
}
function whyNoPlan(state: ProductState, run: Shown['planner_run']): NonNullable<Shown['no_plan']> {
  if (state === 'archived') return 'archived';
  if (state === 'registered' || state === 'learning') return 'not_learned';
  if (state === 'planning' || (run !== null && atWork.includes(run.state))) return 'planning';
  return state === 'profile_proposed' ? 'profile_waits' : 'not_started';
}

/** What the open items take of a person's time and of money. */
function totalsOf(rows: readonly ItemRow[], shown: readonly ShownItem[]): Shown['totals'] {
  const open = rows.filter(({ state }) => openItems.includes(state));
  const minutes = (of: readonly ItemRow[]) => of.reduce((sum, { effort_minutes }) => sum + effort_minutes, 0);
  const byHand = new Set(shown.filter(({ runs }) => runs.how === 'by_hand').map(({ id }) => id));
  return {
    weekly_minutes: minutes(open.filter(({ is_weekly }) => is_weekly)),
    once_minutes: minutes(open.filter(({ is_weekly }) => !is_weekly)),
    by_hand_minutes: minutes(open.filter(({ id }) => byHand.has(id))),
    cost_cents: open.reduce((sum, { cost_cents }) => sum + Number(cost_cents ?? 0), 0),
  };
}

export async function showPlan(ctx: ReadContext, input: InputOf<Operation>): Promise<Shown> {
  const product = await findProduct(ctx, input.product_id);
  const plan = await findPlan(ctx, product.id);
  const state = product.state as ProductState;
  const confirmed = await ctx.trx
    .selectFrom('product_profile')
    .select('confirmed_at')
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', product.id)
    .where('confirmed_at', 'is not', null)
    .orderBy('version', 'desc')
    .limit(1)
    .executeTakeFirst();
  const since = confirmed?.confirmed_at ?? null;
  const run = await newestPlannerRun(ctx, product.id, state === 'planning' ? since : null);
  const planningRuns = await recentPlanningRuns(ctx, product.id, since);
  const rows =
    plan === undefined
      ? []
      : await ctx.trx
          .selectFrom('plan_items')
          .selectAll()
          .where('org_id', '=', ctx.orgId)
          .where('plan_id', '=', plan.id)
          .orderBy('created_at')
          .orderBy('id')
          .execute();
  const placeOf = (surface: string) => surfaces.indexOf(surface as KnowledgeSurface);
  const kept = rows
    .filter((row) => row.state !== 'withdrawn')
    .sort((a, b) => placeOf(a.surface) - placeOf(b.surface));
  const earlier = rows
    .filter((row) => row.state === 'withdrawn')
    .sort((a, b) => (b.withdrawn_at?.getTime() ?? 0) - (a.withdrawn_at?.getTime() ?? 0));
  const shown = await showItems(ctx, kept);
  const isAsked = (item: { readonly state: string; readonly surface: string }) =>
    (input.states === undefined || (input.states as readonly string[]).includes(item.state)) &&
    (input.surface === undefined || item.surface === input.surface);
  const by_state: Shown['counts']['by_state'] = {
    proposed: 0,
    accepted: 0,
    running: 0,
    done: 0,
    disputed: 0,
    withdrawn: 0,
  };
  for (const row of rows) by_state[row.state as keyof typeof by_state] += 1;
  const version = plan === undefined ? null : currentVersion(plan);
  const named = await actorsOf(ctx, version === null ? [] : [makerOf(version)]);
  return {
    product_id: product.id,
    product_state: state,
    plan:
      plan === undefined || version === null
        ? null
        : { id: plan.id, ...showVersion(version, named(makerOf(version))) },
    no_plan: plan === undefined ? whyNoPlan(state, run) : null,
    // An archived product is no paused one: its state says it.
    is_paused: state !== 'archived' && (await decisionsPaused(ctx.port, product.id, ctx.hard)),
    planner_run: run,
    planning_runs: planningRuns,
    items: shown.filter(isAsked),
    earlier_items: await showItems(ctx, earlier.filter(isAsked).slice(0, mostEarlier)),
    counts: {
      by_state,
      by_surface: surfaces.flatMap((surface) => {
        const of = kept.filter((row) => row.surface === surface);
        const done = of.filter((row) => row.state === 'done').length;
        return of.length === 0 ? [] : [{ surface, total: of.length, done }];
      }),
    },
    totals: totalsOf(kept, shown),
    left_out: leftOutOf(plan),
    rests_on: (await showKnowledge(ctx, product.id, rows)).filter(({ items }) => items > 0),
  };
}
