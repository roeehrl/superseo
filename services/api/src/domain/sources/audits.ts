/**
 * Audits and their findings: how both are shown, and how the supervisor records what an Auditor returns.
 * Chapter 09 section 5.1, chapter 21 section 25, chapter 22 section 6.
 */
import { normalizePageKey } from '@superseo/agents/types/auditor';
import type { AuditFindingState } from '@superseo/api-contract/manifest/machines/audit_finding';
import { refuse } from '@superseo/api-contract/ops';
import {
  type AuditEngine,
  auditEngineSchema,
  type FindingResult,
  findingFixSchema,
  findingResultSchema,
} from '@superseo/api-contract/ops/main/source';
import type { MachinePort, PlatformAgentCaller, PortCall } from '@superseo/api-contract/ports';
import { type AuditFindings, type Audits, type JsonObject, json, type Trx } from '@superseo/db';
import { type RawBuilder, type Selectable, sql } from 'kysely';
import { z } from 'zod';
import { actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';

export type Audit = Selectable<Audits>;
export type Finding = Selectable<AuditFindings>;

/**
 * What an audit is of, by the kind of its source. The first is the one that nobody has to name. Documents are read
 * for facts: they are none of the surfaces that chapter 22 section 6 has the Auditor look at.
 */
export const enginesOf: Readonly<Record<string, readonly AuditEngine[]>> = {
  site: ['search', 'answers'],
  repository: ['oss', 'answers'],
  store_listing: ['stores'],
  documents: [],
};

/** Results that leave something to do. What could not be checked did not fail: it says nothing of the surface. */
const failing: readonly string[] = ['fail', 'warn'];
const failed = (result: string): boolean => failing.includes(result);
const passed = (result: string): boolean => result === 'pass' || result === 'not_applicable';

/** A check that never failed is no finding, though the column of its state says open. */
export const everFailed = (finding: Pick<Finding, 'first_failed_at' | 'result'>): boolean =>
  finding.first_failed_at !== null || failed(finding.result);
/** The same in the database, with the name of the table there. */
export const everFailedInSql = (table: string): RawBuilder<boolean> =>
  sql<boolean>`(${sql.ref(`${table}.first_failed_at`)} is not null
    or ${sql.ref(`${table}.result`)} in ('fail', 'warn'))`;
/** Its source is still one of the product. After a removal no audit can fix a finding, so it is no open work. */
export const hasSourceInSql = (table: string): RawBuilder<boolean> =>
  sql<boolean>`not exists (select 1 from audits a join product_sources s on s.org_id = a.org_id and s.id = a.source_id
    where a.org_id = ${sql.ref(`${table}.org_id`)} and a.id = ${sql.ref(`${table}.audit_id`)}
      and s.removed_at is not null)`;

const ended = ['done', 'failed', 'stopped_budget', 'stopped'];

const resultSchema = z.object({ finding_id: z.string(), result: z.string() });
/** What each finding was when the audit ended. */
export const resultsOf = (audit: Pick<Audit, 'results'>): Map<string, FindingResult> =>
  new Map(
    z
      .array(resultSchema)
      .parse(audit.results)
      .map(({ finding_id: id, result }) => [id, result as FindingResult]),
  );

/** The findings of one audit, with the results that they had in it. */
export async function findingsOf(trx: Trx, orgId: string, audit: Audit): Promise<Finding[]> {
  const results = resultsOf(audit);
  const ids = [...results.keys()];
  const rows = await trx
    .selectFrom('audit_findings')
    .selectAll()
    .where('org_id', '=', orgId)
    .where((eb) => (ids.length === 0 ? eb('audit_id', '=', audit.id) : eb('id', 'in', ids)))
    .execute();
  const order = ['fail', 'warn', 'could_not_check', 'not_applicable', 'pass'];
  return rows
    .map((row) => ({ ...row, result: results.get(row.id) ?? row.result }))
    .sort(
      (a, b) =>
        order.indexOf(a.result) - order.indexOf(b.result) ||
        a.check.localeCompare(b.check) ||
        a.id.localeCompare(b.id),
    );
}

export async function showAudit(ctx: ReadContext, audit: Audit, findings: readonly Finding[]) {
  const run =
    audit.run_id === null
      ? undefined
      : await ctx.trx
          .selectFrom('runs')
          .select(['state', 'state_reason', 'spent_micros', 'finished_at'])
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', audit.run_id)
          .executeTakeFirst();
  const isRunning = audit.finished_at === null && run !== undefined && !ended.includes(run.state);
  const isWhole = audit.finished_at !== null && audit.stopped_reason === null;
  const count = (result: FindingResult) => findings.filter((finding) => finding.result === result).length;
  return {
    id: audit.id,
    product_id: audit.product_id,
    source_id: audit.source_id,
    engine: audit.engine as AuditEngine,
    run_id: audit.run_id,
    state: isRunning ? ('running' as const) : isWhole ? ('finished' as const) : ('stopped' as const),
    stopped_reason:
      isRunning || isWhole
        ? null
        : (audit.stopped_reason ?? run?.state_reason ?? 'The run ended and gave no result.'),
    started_at: audit.started_at,
    finished_at: audit.finished_at ?? (isRunning ? null : (run?.finished_at ?? null)),
    pages_read: audit.pages_read,
    cost_micros: Number(run?.spent_micros ?? 0),
    counts: {
      pass: count('pass'),
      fail: count('fail'),
      warn: count('warn'),
      not_applicable: count('not_applicable'),
      could_not_check: count('could_not_check'),
    },
  };
}

const briefSchema = z.object({ source_id: z.uuid(), engine: auditEngineSchema });

/**
 * A run of the Auditor on this source and engine that has not ended. The supervisor may have started it with
 * `run.start`. Such a run has no row of `audits` until its result is recorded, so its brief says what it is of.
 */
export async function runningAudit(
  trx: Trx,
  orgId: string,
  sourceId: string,
  engine: AuditEngine,
): Promise<{ audit_id: string | null; run_id: string } | undefined> {
  const { rows } = await sql<{ audit_id: string | null; run_id: string }>`
    select a.id as audit_id, r.id as run_id from runs r
      left join audits a on a.org_id = r.org_id and a.run_id = r.id
    where r.org_id = ${orgId} and r.state <> all(${ended}::text[]) and (
      (a.source_id = ${sourceId} and a.engine = ${engine} and a.finished_at is null)
      or (a.id is null and r.agent_type = 'auditor' and exists (
        select 1 from run_content c where c.org_id = r.org_id and c.run_id = r.id and c.step_id is null
          and c.kind = 'job' and not c.is_shadow
          and c.content->'request'->'brief'->>'source_id' = ${sourceId}
          and c.content->'request'->'brief'->>'engine' = ${engine})))
    order by r.created_at limit 1`.execute(trx);
  return rows[0];
}

const evidenceSchema = z.object({
  address: z.string().nullable().catch(null),
  what: z.string().catch(''),
  screenshot_file_id: z.uuid().nullable().catch(null),
  passage: z
    .object({ quote: z.string(), from: z.string(), source: z.string(), read_at: z.string() })
    .nullable()
    .catch(null),
});

/** Findings as every answer shows them. The passage of each is text from outside. */
export async function showFindings(ctx: ReadContext, findings: readonly Finding[]) {
  if (findings.length === 0) return [];
  const ids = (values: readonly (string | null)[]) => [
    ...new Set(values.filter((value): value is string => value !== null)),
  ];
  const pageIds = ids(findings.map(({ page_id: id }) => id));
  const pages =
    pageIds.length === 0
      ? []
      : await ctx.trx
          .selectFrom('site_pages')
          .select(['id', 'url', 'title'])
          .where('org_id', '=', ctx.orgId)
          .where('id', 'in', pageIds)
          .execute();
  const taskIds = ids(findings.map(({ task_id: id }) => id));
  const pulls =
    taskIds.length === 0
      ? []
      : await ctx.trx
          .selectFrom('placements')
          .distinctOn('task_id')
          .select(['id', 'task_id', 'pr_number', 'pr_state', 'url'])
          .where('org_id', '=', ctx.orgId)
          .where('task_id', 'in', taskIds)
          .where('pr_number', 'is not', null)
          .orderBy('task_id')
          .orderBy('posted_at', 'desc')
          .orderBy('id', 'desc')
          .execute();
  const pageOf = new Map(pages.map((page) => [page.id, page]));
  const pullOf = new Map(pulls.map((pull) => [pull.task_id, pull]));
  const dismissedBy = (finding: Finding) => ({
    by: finding.dismissed_by,
    via: finding.dismissed_via_login_id,
  });
  const named = await actorsOf(ctx, findings.map(dismissedBy));
  return findings.map((finding) => {
    const evidence = evidenceSchema.parse(finding.evidence);
    const pull = finding.task_id === null ? undefined : pullOf.get(finding.task_id);
    if (evidence.passage !== null) {
      const { quote, from, source, read_at: readAt } = evidence.passage;
      ctx.outside({ from, source: `finding ${finding.id}, ${source}`, read_at: readAt, text: quote });
    }
    return {
      id: finding.id,
      product_id: finding.product_id,
      audit_id: finding.audit_id,
      engine: finding.engine as AuditEngine,
      check: finding.check,
      result: finding.result as FindingResult,
      result_reason: finding.result_reason,
      state: everFailed(finding) ? (finding.state as AuditFindingState) : null,
      severity: finding.severity,
      what: evidence.what,
      address: evidence.address,
      screenshot_file_id: evidence.screenshot_file_id,
      page: finding.page_id === null ? null : (pageOf.get(finding.page_id) ?? null),
      // Where no page is known the column holds the address, which keeps two places apart.
      template: finding.template === evidence.address ? null : finding.template,
      fix: finding.fix as 'pull_request' | 'person' | 'listing_edit' | null,
      first_failed_at: finding.first_failed_at,
      task_id: finding.task_id,
      pull_request:
        pull === undefined || pull.pr_number === null
          ? null
          : {
              placement_id: pull.id,
              number: pull.pr_number,
              state: (pull.pr_state ?? 'open') as 'open' | 'merged' | 'closed',
              url: pull.url,
            },
      dismissed:
        finding.state !== 'dismissed' || finding.dismissed_at === null
          ? null
          : {
              by: named(dismissedBy(finding)),
              at: finding.dismissed_at,
              reason: finding.dismissed_reason ?? '',
            },
    };
  });
}

/**
 * One result of an Auditor. The `findingSchema` of `packages/agents/src/types/auditor` has the same fields, but for
 * `result_reason` and `template`, and has no `pass` and no `not_applicable`. An audit counts those that it is given.
 */
export interface ReturnedFinding {
  readonly check: string;
  readonly result: FindingResult;
  /** Why it could not be checked. Left out: `what` says it. */
  readonly result_reason?: string | null;
  readonly severity: string;
  readonly what: string;
  readonly evidence: {
    readonly address: string;
    readonly passage: { quote: string; from: string; source: string; read_at: string } | null;
    readonly screenshot_file_id: string | null;
  };
  /** The template that all these pages are built from. */
  readonly template?: string | null;
  readonly fix: 'pull_request' | 'person' | 'listing_edit' | null;
  /** The asset of the product that shows a screen as it was before a release (11 section 5.5). */
  readonly asset_id?: string | undefined;
}

export interface AuditToRecord {
  /** The run of the Auditor. It has a row of `audits` when `source.audit_start` started it, and gets one here when not. */
  readonly run_id: string;
  readonly product_id: string;
  readonly source_id: string;
  readonly engine: AuditEngine;
  readonly started_at?: Date;
  /**
   * It went through all of its checks. Then an open finding that it does not name has passed. After an audit
   * that stopped, nothing is taken as fixed.
   */
  readonly complete: boolean;
  /** Needed when it is not complete. */
  readonly stopped_reason?: string;
  readonly pages_read?: number | null;
  readonly findings: readonly ReturnedFinding[];
}

export interface RecordedAudit {
  readonly audit_id: string;
  /** Findings that are new or fail again. */
  readonly opened: readonly string[];
  readonly fixed: readonly string[];
}

const findingKey = (check: string, pageId: string | null, template: string | null): string =>
  JSON.stringify([
    check,
    pageId,
    pageId === null && template !== null ? normalizePageKey(template) : template,
  ]);

/** The worst of the results for one place stands, and the sentences of all of them. */
function together(a: ReturnedFinding, b: ReturnedFinding): ReturnedFinding {
  const order = ['fail', 'warn', 'could_not_check', 'pass', 'not_applicable'];
  const [first, second] = order.indexOf(b.result) < order.indexOf(a.result) ? [b, a] : [a, b];
  const same = first.what.includes(second.what) || passed(second.result);
  return {
    ...first,
    severity: [first.severity, second.severity].includes('serious') ? 'serious' : first.severity,
    what: same ? first.what : `${first.what} ${second.what}`,
    evidence: { ...first.evidence, passage: first.evidence.passage ?? second.evidence.passage },
  };
}

/**
 * Stores what an Auditor returned, once for each run. The caller is the product's supervisor, as chapter 21
 * section 25 has it: a job is refused. A finding is one row for as long as its place is audited. It is opened
 * when a check fails, is `fixed` only by an audit that passes it, is opened again when it fails again, and
 * stays dismissed when a person dismissed it.
 */
export async function recordAudit(
  caller: PortCall<Trx>,
  machines: Pick<MachinePort<Trx>, 'created' | 'transition'>,
  given: AuditToRecord,
): Promise<RecordedAudit> {
  const as = 'source.audit_start';
  // The machine asks which operation makes a finding, and it is this one, whatever the call began with.
  const call: PortCall<Trx> = { ...caller, operation: as };
  const { trx, clock, orgId } = call;
  if (orgId === null) throw new Error('An audit belongs to an organization');
  const now = clock.now();
  const source = await trx
    .selectFrom('product_sources')
    .select(['id', 'repository', 'url', 'store', 'store_item_id', 'storefront', 'file_id'])
    .where('org_id', '=', orgId)
    .where('product_id', '=', given.product_id)
    .where('id', '=', given.source_id)
    // Two audits of one source are recorded one after the other.
    .forUpdate()
    .executeTakeFirst();
  if (source === undefined) throw refuse.notFound('source');
  const started = await trx
    .selectFrom('audits')
    .select(['id', 'finished_at'])
    .where('org_id', '=', orgId)
    .where('run_id', '=', given.run_id)
    .executeTakeFirst();
  if (started !== undefined && started.finished_at !== null) {
    return { audit_id: started.id, opened: [], fixed: [] };
  }
  const audit =
    started ??
    (await trx
      .insertInto('audits')
      .values({
        org_id: orgId,
        product_id: given.product_id,
        source_id: given.source_id,
        engine: given.engine,
        run_id: given.run_id,
        started_at: given.started_at ?? now,
      })
      .returning('id')
      .executeTakeFirstOrThrow());

  const pages = await trx
    .selectFrom('site_pages')
    .select(['id', 'url'])
    .where('org_id', '=', orgId)
    .where('product_id', '=', given.product_id)
    .execute();
  const pageAt = new Map(pages.map(({ id, url }) => [normalizePageKey(url), id]));
  const placeOf = (finding: ReturnedFinding) => {
    const template = finding.template ?? null;
    const pageId =
      template === null ? (pageAt.get(normalizePageKey(finding.evidence.address)) ?? null) : null;
    return { page_id: pageId, template: pageId === null ? (template ?? finding.evidence.address) : null };
  };
  const returned = new Map<string, ReturnedFinding>();
  for (const finding of given.findings) {
    const { page_id: pageId, template } = placeOf(finding);
    const key = findingKey(finding.check, pageId, template);
    const other = returned.get(key);
    returned.set(key, other === undefined ? finding : together(other, finding));
  }

  const known = await trx
    .selectFrom('audit_findings as f')
    .innerJoin('audits as a', (join) =>
      join.onRef('a.id', '=', 'f.audit_id').onRef('a.org_id', '=', 'f.org_id'),
    )
    .selectAll('f')
    .where('f.org_id', '=', orgId)
    .where('f.product_id', '=', given.product_id)
    .where('f.engine', '=', given.engine)
    // A link that was removed and added again is the same surface, and its findings go on.
    .where((eb) =>
      eb.or([
        eb('a.source_id', '=', given.source_id),
        eb.exists(
          eb
            .selectFrom('product_sources as s')
            .select('s.id')
            .whereRef('s.org_id', '=', 'a.org_id')
            .whereRef('s.id', '=', 'a.source_id')
            .where('s.removed_at', 'is not', null)
            .where(
              sql<boolean>`lower(s.repository) is not distinct from ${source.repository?.toLowerCase() ?? null}`,
            )
            // The address of a repository is its name, whose capitals nobody looks at.
            .$if(source.repository === null, (query) =>
              query.where('s.url', 'is not distinct from', source.url),
            )
            .where('s.store', 'is not distinct from', source.store)
            .where('s.store_item_id', 'is not distinct from', source.store_item_id)
            .where('s.storefront', 'is not distinct from', source.storefront)
            .where('s.file_id', 'is not distinct from', source.file_id),
        ),
      ]),
    )
    .orderBy('a.started_at', 'desc')
    .orderBy('f.id')
    .execute();
  const left = new Map<string, Finding>();
  for (const finding of known) {
    const key = findingKey(finding.check, finding.page_id, finding.template);
    if (!left.has(key)) left.set(key, finding);
  }
  const results: { finding_id: string; result: FindingResult }[] = [];
  const opened: string[] = [];
  const fixed: string[] = [];

  /** A finding that this audit looked at again. */
  async function carry(
    before: Finding,
    result: FindingResult,
    values: Partial<Record<'page_id' | 'template' | 'result_reason' | 'severity' | 'fix', string | null>> & {
      evidence?: JsonObject;
    },
  ): Promise<void> {
    const { evidence, severity, ...more } = values;
    await trx
      .updateTable('audit_findings')
      .set({
        audit_id: audit.id,
        result,
        result_reason: null,
        ...more,
        ...(severity == null ? {} : { severity }),
        ...(evidence === undefined ? {} : { evidence: json(evidence) }),
        ...(failed(result) ? { first_failed_at: before.first_failed_at ?? now } : {}),
      })
      .where('org_id', '=', orgId)
      .where('id', '=', before.id)
      .execute();
    results.push({ finding_id: before.id, result });
    const isKnown = everFailed(before);
    if (failed(result) && before.state === 'fixed') {
      await machines.transition(call, {
        table: 'audit_findings',
        id: before.id,
        from: ['fixed'],
        to: 'open',
        as,
      });
      opened.push(before.id);
    } else if (failed(result) && !isKnown) opened.push(before.id);
    if (passed(result) && isKnown && ['open', 'task_queued'].includes(before.state)) {
      await machines.transition(call, {
        table: 'audit_findings',
        id: before.id,
        from: ['open', 'task_queued'],
        to: 'fixed',
        as,
      });
      fixed.push(before.id);
    }
  }

  for (const finding of returned.values()) {
    const place = placeOf(finding);
    const { address } = finding.evidence;
    // A page that was not known when the finding was made was kept by its address.
    const keys = [
      findingKey(finding.check, place.page_id, place.template),
      findingKey(finding.check, null, address),
    ];
    const key = keys.find((one) => left.has(one));
    const before = key === undefined ? undefined : left.get(key);
    const evidence = { ...finding.evidence, what: finding.what };
    const values = {
      ...place,
      result_reason: finding.result_reason ?? (finding.result === 'could_not_check' ? finding.what : null),
      severity: finding.severity,
      fix: finding.fix,
    };
    if (key !== undefined && before !== undefined) {
      left.delete(key);
      await carry(before, finding.result, { ...values, evidence });
      continue;
    }
    const isFailed = failed(finding.result);
    const { id } = await trx
      .insertInto('audit_findings')
      .values({
        org_id: orgId,
        product_id: given.product_id,
        audit_id: audit.id,
        engine: given.engine,
        check: finding.check,
        result: finding.result,
        ...values,
        evidence: json(evidence),
        first_failed_at: isFailed ? now : null,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    results.push({ finding_id: id, result: finding.result });
    if (isFailed) {
      await machines.created(call, {
        table: 'audit_findings',
        id,
        state: 'open',
        product_id: given.product_id,
      });
      opened.push(id);
    }
  }

  const all = [...returned.values()];
  const isReached = !all.some(({ check, result }) => check === 'reachable' && result === 'could_not_check');
  if (given.complete && isReached) {
    const unknown = new Set(
      all.filter(({ result }) => result === 'could_not_check').map(({ check }) => check),
    );
    const coveredPages = new Set<string>();
    const coveredTemplates = new Set<string>();
    for (const finding of all) {
      const place = placeOf(finding);
      if (place.page_id !== null) coveredPages.add(place.page_id);
      else if (place.template !== null) coveredTemplates.add(normalizePageKey(place.template));
    }
    const hasScopedTarget = coveredPages.size > 0 || coveredTemplates.size > 0;
    for (const before of left.values()) {
      if (unknown.has(before.check)) continue;
      // A complete audit omits passing checks; skip only when scoped findings target specific pages/templates excluding this row.
      const isPlaceCovered =
        !hasScopedTarget ||
        (before.page_id !== null
          ? coveredPages.has(before.page_id)
          : before.template === null || coveredTemplates.has(normalizePageKey(before.template)));
      if (isPlaceCovered) await carry(before, 'pass', {});
    }
  }
  for (const { result, asset_id, what } of given.findings) {
    if (!failed(result) || asset_id === undefined) continue;
    const asset = await trx
      .selectFrom('assets')
      .select('id')
      .where('org_id', '=', orgId)
      .where('product_id', '=', given.product_id)
      .where('id', '=', asset_id)
      .where('state', '=', 'current')
      .forUpdate()
      .executeTakeFirst();
    // One that is missing, or that needs an update already, says why by itself.
    if (asset === undefined) continue;
    await machines.transition(call, {
      table: 'assets',
      id: asset.id,
      from: ['current'],
      to: 'needs_update',
      set: { state_reason: what },
      as,
    });
  }
  await trx
    .updateTable('audits')
    .set({
      finished_at: now,
      stopped_reason: given.complete ? null : (given.stopped_reason ?? 'It stopped before its end.'),
      pages_read: given.pages_read ?? null,
      results: json(results),
    })
    .where('org_id', '=', orgId)
    .where('id', '=', audit.id)
    .execute();
  return { audit_id: audit.id, opened, fixed };
}

/** What an Auditor returns. */
const auditSchema = z.object({
  findings: z.array(
    z.object({
      check: z.string().min(1),
      result: findingResultSchema,
      result_reason: z.string().nullish(),
      severity: z.string(),
      what: z.string(),
      evidence: z.object({
        address: z.string(),
        passage: z
          .object({ quote: z.string(), from: z.string(), source: z.string(), read_at: z.string() })
          .nullable(),
        screenshot_file_id: z.uuid().nullable(),
      }),
      template: z.string().nullish(),
      fix: findingFixSchema.nullable(),
      asset_id: z.uuid().optional(),
    }),
  ),
  pages_read: z.int().nonnegative().nullish(),
});
/** The engine keeps the results of a run by their names, and one that ended early keeps the last answer alone. */
const returnedSchema = z.union([
  z.object({ values: z.object({ audit: auditSchema }) }).transform(({ values }) => values.audit),
  z.object({ value: auditSchema }).transform(({ value }) => value),
]);

/**
 * For whoever ends a run, in the transaction that ends it: records the audit of an Auditor's run from what the run
 * stored. Null: it is no such run, it has not ended, or its source is gone. A run that failed or was stopped leaves
 * an audit that says why. The job that ends the run records as the product's supervisor, whose act it is.
 */
export async function recordAuditRun(
  caller: PortCall<Trx>,
  machines: Pick<MachinePort<Trx>, 'created' | 'transition'>,
  runId: string,
): Promise<RecordedAudit | null> {
  const { trx, orgId } = caller;
  if (orgId === null) throw new Error('An audit belongs to an organization');
  const run = await trx
    .selectFrom('runs')
    .select(['agent_type', 'product_id', 'state', 'state_reason', 'partial', 'started_at', 'created_at'])
    .where('org_id', '=', orgId)
    .where('id', '=', runId)
    .executeTakeFirst();
  if (run?.agent_type !== 'auditor' || run.product_id === null || !ended.includes(run.state)) return null;
  const pieces = await trx
    .selectFrom('run_content')
    .select(['kind', 'content'])
    .where('org_id', '=', orgId)
    .where('run_id', '=', runId)
    .where('step_id', 'is', null)
    .where('kind', 'in', ['job', 'result'])
    .where('is_shadow', '=', false)
    .orderBy('created_at')
    .execute();
  // The words of the job that the model read are a piece of the kind `job` too. Only what was asked has a request.
  const [request] = pieces.flatMap(({ kind, content }) =>
    kind === 'job' && content !== null && typeof content === 'object' && 'request' in content
      ? [content.request as { brief?: unknown }]
      : [],
  );
  const brief = briefSchema.safeParse(request?.brief);
  if (!brief.success) return null;
  const source = await trx
    .selectFrom('product_sources')
    .select('id')
    .where('org_id', '=', orgId)
    .where('product_id', '=', run.product_id)
    .where('id', '=', brief.data.source_id)
    .executeTakeFirst();
  if (source === undefined) return null;
  const returned = returnedSchema.safeParse(pieces.findLast(({ kind }) => kind === 'result')?.content);
  const complete = run.state === 'done' && !run.partial && returned.success;
  const asSupervisor: PlatformAgentCaller = {
    kind: 'platform_agent',
    server: 'main',
    channel: null,
    orgId,
    agentType: 'supervisor',
    runId,
    productId: run.product_id,
    operations: new Set(),
  };
  return recordAudit(
    { ...caller, caller: caller.caller.kind === 'job' ? asSupervisor : caller.caller },
    machines,
    {
      run_id: runId,
      product_id: run.product_id,
      ...brief.data,
      started_at: run.started_at ?? run.created_at,
      complete,
      ...(complete
        ? {}
        : {
            stopped_reason:
              run.state_reason ??
              (returned.success ? 'It stopped before its end.' : 'The run ended and gave no result.'),
          }),
      pages_read: returned.success ? (returned.data.pages_read ?? null) : null,
      findings: returned.success
        ? returned.data.findings.map((one) => ({
            ...one,
            result_reason: one.result_reason ?? null,
            template: one.template ?? null,
          }))
        : [],
    },
  );
}
