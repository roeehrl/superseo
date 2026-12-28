/**
 * What a source says that is no number: the quality gates and the standing of an app or an extension in its store, and
 * the crawlers that a site's CDN stops. Chapter 11 section 2 row 4, chapter 10 section 5.5, chapter 21 section 25. It is
 * kept as the Auditor's findings of the engine are, and a Planner that is started on the product reads it. One row for each check and address: opened when the check fails, fixed when it passes,
 * and dismissed for as long as a person dismissed it.
 *
 * No agent returns it, so the platform takes the step itself. The row belongs to the newest audit of that source, and to
 * one of its own where nobody audited it yet.
 */
import { actOf, follow } from '@superseo/api/domain/release/desk';
import { everFailed } from '@superseo/api/domain/sources/audits';
import { listingAddress } from '@superseo/api/domain/sources/links';
import type { FindingResult } from '@superseo/api-contract/ops/main/source';
import type { PortCall } from '@superseo/api-contract/ports';
import { json, type Trx } from '@superseo/db';
import type { CollectorRun } from '../collecting/index.ts';

export type Check = 'vitals_crash' | 'vitals_not_responding' | 'store_standing' | 'crawlers_stopped';
export type Engine = 'stores' | 'answers';

export interface StoreFinding {
  readonly check: Check;
  readonly result: FindingResult;
  /** Why it could not be checked. */
  readonly result_reason?: string;
  readonly severity: 'serious' | 'minor' | 'note';
  /** One sentence of ours. */
  readonly what: string;
}

const isFailed = (result: string): boolean => result === 'fail' || result === 'warn';

async function auditFor(
  { trx, ids, clock }: PortCall<Trx>,
  { org_id, product_id }: CollectorRun,
  engine: Engine,
  source_id: string | null,
): Promise<string> {
  const newest = await trx
    .selectFrom('audits')
    .select('id')
    .where('org_id', '=', org_id)
    .where('product_id', '=', product_id)
    .where('source_id', 'is not distinct from', source_id)
    .where('engine', '=', engine)
    .where('finished_at', 'is not', null)
    .orderBy('started_at', 'desc')
    .orderBy('id')
    .limit(1)
    .executeTakeFirst();
  if (newest !== undefined) return newest.id;
  const id = ids.next();
  const now = clock.now();
  await trx
    .insertInto('audits')
    .values({ id, org_id, product_id, source_id, engine, started_at: now, finished_at: now })
    .execute();
  return id;
}

/** The address of the listing that a source reads, which names its findings. */
export const listingOf = (store: 'google_play' | 'chrome_web_store', target: string): string =>
  listingAddress(store, target, null) ?? target;

export const keepStoreFinding = (
  call: PortCall<Trx>,
  run: CollectorRun,
  store: 'google_play' | 'chrome_web_store',
  found: StoreFinding,
): Promise<void> =>
  keepFinding(call, run, { engine: 'stores', address: listingOf(store, run.source.target) }, found);

/** The runs of one source are held to one at a time by its row, which the frame has locked. */
export async function keepFinding(
  call: PortCall<Trx>,
  run: CollectorRun,
  { engine, address }: { readonly engine: Engine; readonly address: string },
  found: StoreFinding,
): Promise<void> {
  const { trx } = call;
  const { org_id, product_id } = run;
  const source_id = run.product_source?.id ?? null;
  const now = call.clock.now();
  const values = {
    result: found.result,
    result_reason: found.result_reason ?? null,
    severity: found.severity,
    evidence: json({ address, what: found.what, passage: null, screenshot_file_id: null }),
    fix: isFailed(found.result) ? 'person' : null,
  };
  const before = await trx
    .selectFrom('audit_findings as f')
    .innerJoin('audits as a', (join) =>
      join.onRef('a.org_id', '=', 'f.org_id').onRef('a.id', '=', 'f.audit_id'),
    )
    .selectAll('f')
    .where('f.org_id', '=', org_id)
    .where('f.product_id', '=', product_id)
    .where('f.engine', '=', engine)
    .where('f.check', '=', found.check)
    .where('f.template', '=', address)
    .orderBy('a.started_at', 'desc')
    .orderBy('f.id')
    .limit(1)
    .executeTakeFirst();

  if (before === undefined) {
    const id = call.ids.next();
    const audit_id = await auditFor(call, run, engine, source_id);
    await trx
      .insertInto('audit_findings')
      .values({
        id,
        org_id,
        product_id,
        audit_id,
        engine,
        check: found.check,
        template: address,
        first_failed_at: isFailed(found.result) ? now : null,
        ...values,
      })
      .execute();
    const { results } = await trx
      .selectFrom('audits')
      .select('results')
      .where('org_id', '=', org_id)
      .where('id', '=', audit_id)
      .forUpdate()
      .executeTakeFirstOrThrow();
    await trx
      .updateTable('audits')
      .set({
        results: json([...(Array.isArray(results) ? results : []), { finding_id: id, result: found.result }]),
      })
      .where('org_id', '=', org_id)
      .where('id', '=', audit_id)
      .execute();
    return;
  }

  await trx
    .updateTable('audit_findings')
    .set({
      ...values,
      ...(isFailed(found.result) ? { first_failed_at: before.first_failed_at ?? now } : {}),
    })
    .where('org_id', '=', org_id)
    .where('id', '=', before.id)
    .execute();
  const act = actOf(call);
  if (isFailed(found.result)) {
    await follow(act, 'audit_findings', before.id, { from: ['fixed'], to: 'open' });
  } else if (found.result === 'pass' && everFailed(before)) {
    await follow(act, 'audit_findings', before.id, { from: ['open', 'task_queued'], to: 'fixed' });
  }
}
