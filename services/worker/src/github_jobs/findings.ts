/**
 * What a weekly reading of the repository finds, kept as the Auditor's findings are. Chapter 12 sections 4.2 and 5.1,
 * chapter 21 section 25. The check is one row for as long as the repository is the product's: it is opened when it
 * fails, is fixed when it passes, and stays dismissed when a person dismissed it.
 *
 * No agent returns it, so the platform takes the step itself. The row belongs to the newest audit of the repository,
 * and to one of its own where nobody audited it yet.
 */

import { actOf, follow } from '@superseo/api/domain/release/desk';
import { everFailed } from '@superseo/api/domain/sources/audits';
import type { FindingResult } from '@superseo/api-contract/ops/main/source';
import type { PortCall } from '@superseo/api-contract/ports';
import { json, type Trx } from '@superseo/db';
import type { RepositoryToRead } from './reading.ts';

export interface CheckToKeep {
  /** `audit_findings.check`. */
  readonly check: string;
  readonly result: FindingResult;
  /** Why it could not be checked. */
  readonly result_reason?: string;
  readonly severity: 'serious' | 'minor' | 'note';
  /** One sentence of ours. */
  readonly what: string;
  readonly address: string;
  /** The words of the source, which are text from outside. */
  readonly passage: { readonly quote: string; readonly from: string; readonly source: string } | null;
  readonly fix: 'pull_request' | 'person' | null;
}

const isFailed = (result: string): boolean => result === 'fail' || result === 'warn';

async function auditFor(
  { trx, ids, clock }: PortCall<Trx>,
  { org_id, product_id, source_id }: RepositoryToRead,
): Promise<string> {
  const newest = await trx
    .selectFrom('audits')
    .select('id')
    .where('org_id', '=', org_id)
    .where('source_id', '=', source_id)
    .where('engine', '=', 'oss')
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
    .values({ id, org_id, product_id, source_id, engine: 'oss', started_at: now, finished_at: now })
    .execute();
  return id;
}

export async function keepCheck(
  call: PortCall<Trx>,
  repository: RepositoryToRead,
  found: CheckToKeep,
): Promise<void> {
  const { trx } = call;
  const { org_id, product_id, source_id } = repository;
  const now = call.clock.now();
  // Two readings of one repository are kept one after the other, as two audits of it are.
  await trx
    .selectFrom('product_sources')
    .select('id')
    .where('org_id', '=', org_id)
    .where('id', '=', source_id)
    .forUpdate()
    .execute();
  const { passage } = found;
  const values = {
    result: found.result,
    result_reason: found.result_reason ?? null,
    severity: found.severity,
    evidence: json({
      address: found.address,
      what: found.what,
      passage: passage === null ? null : { ...passage, read_at: now.toISOString() },
      screenshot_file_id: null,
    }),
    fix: found.fix,
  };
  const before = await trx
    .selectFrom('audit_findings as f')
    .innerJoin('audits as a', (join) =>
      join.onRef('a.org_id', '=', 'f.org_id').onRef('a.id', '=', 'f.audit_id'),
    )
    .selectAll('f')
    .where('f.org_id', '=', org_id)
    .where('a.source_id', '=', source_id)
    .where('f.engine', '=', 'oss')
    .where('f.check', '=', found.check)
    .orderBy('a.started_at', 'desc')
    .orderBy('f.id')
    .limit(1)
    .executeTakeFirst();

  if (before === undefined) {
    const id = call.ids.next();
    const audit_id = await auditFor(call, repository);
    await trx
      .insertInto('audit_findings')
      .values({
        id,
        org_id,
        product_id,
        audit_id,
        engine: 'oss',
        check: found.check,
        template: found.address,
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
