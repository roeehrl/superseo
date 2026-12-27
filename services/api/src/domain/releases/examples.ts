/** The three real drafts by which a person judges a scope. Chapter 28 section 2.5. */
import { type GuardrailCheckKey, guardrailChecks } from '@superseo/api-contract/manifest/guardrails';
import type { CheckResultState } from '@superseo/api-contract/manifest/machines/check_result';
import { standingKind, standingLimits } from '@superseo/api-contract/manifest/standing-kinds';
import type { Wire } from '@superseo/api-contract/ops';
import type { standingExampleSchema } from '@superseo/api-contract/ops/main/standing';
import { sql } from 'kysely';
import type { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import { readChecks } from '../release/checks.ts';
import type { StandingRow } from '../release/index.ts';
import type { KindAndScope } from '../release/scope.ts';
import { idsIn } from './names.ts';

export type ShownExample = Wire<z.output<typeof standingExampleSchema>>;

/** A scope with everything beside it that a draft can be held against. */
export interface WholeScope {
  readonly product_id: string;
  readonly venue_id: string | null;
  readonly account_id: string | null;
  readonly mailbox_id: string | null;
  readonly read: KindAndScope;
}

/**
 * The newest drafts made under a scope, each in its newest version: they pass all eight checks, and what a person's
 * coding agent wrote is not among them, because it never leaves under a standing approval. The Drafter makes what is
 * missing. Answers the ids of the versions.
 */
export async function pickExamples(ctx: ReadContext, scope: WholeScope): Promise<string[]> {
  const { read } = scope;
  const campaign = 'campaign' in read.scope ? read.scope.campaign : undefined;
  const textKinds: readonly string[] | null = 'text_kinds' in read.scope ? read.scope.text_kinds : null;
  const directory = read.kind === 'directory_form' ? read.scope.directory_kind : null;
  const { task_kinds, names_venue } = standingKind(read.kind);
  const rows = await ctx.trx
    .selectFrom('drafts')
    .innerJoinLateral(
      (eb) =>
        eb
          .selectFrom('draft_versions as version')
          .select(['version.id', 'version.author_kind', 'version.created_at'])
          .whereRef('version.org_id', '=', 'drafts.org_id')
          .whereRef('version.draft_id', '=', 'drafts.id')
          .orderBy('version.version', 'desc')
          .limit(1)
          .as('newest'),
      (join) => join.onTrue(),
    )
    .innerJoin('venues', 'venues.id', 'drafts.venue_id')
    .leftJoin('tasks', (join) =>
      join.onRef('tasks.id', '=', 'drafts.task_id').onRef('tasks.org_id', '=', 'drafts.org_id'),
    )
    .select('newest.id')
    .where('drafts.org_id', '=', ctx.orgId)
    .where('drafts.product_id', '=', scope.product_id)
    .where('drafts.kind', '=', 'text')
    .where('drafts.state', 'not in', ['discarded', 'sent_back', 'flagged', 'stale', 'drafting'])
    .where('newest.author_kind', '!=', 'person_agent')
    .$if(names_venue && read.kind !== 'email_first' && read.kind !== 'email_answer', (query) =>
      query.where('drafts.venue_id', '=', scope.venue_id),
    )
    .$if(directory !== null, (query) => query.where('venues.directory_kind', '=', directory))
    .where((eb) =>
      eb.or([eb('drafts.account_id', 'is', null), eb('drafts.account_id', '=', scope.account_id)]),
    )
    .where((eb) =>
      eb.or([eb('drafts.mailbox_id', 'is', null), eb('drafts.mailbox_id', '=', scope.mailbox_id)]),
    )
    .$if(campaign !== undefined, (query) =>
      query.where('drafts.campaign_id', 'is not distinct from', campaign ?? null),
    )
    .$if(textKinds !== null, (query) => query.where('drafts.text_kind', 'in', [...(textKinds ?? [])]))
    // What names no kind of text is known by the work it was written for.
    .$if(textKinds === null && directory === null, (query) =>
      query.where((eb) =>
        eb.or([
          eb('tasks.kind', 'in', [...task_kinds]),
          ...(read.kind === 'email_answer' ? [eb('drafts.mail_thread_id', 'is not', null)] : []),
          ...(read.kind === 'email_first' ? [eb('drafts.lead_person_id', 'is not', null)] : []),
        ]),
      ),
    )
    .where(
      sql<boolean>`(select count(*) from guardrail_checks held where held.org_id = drafts.org_id
        and held.draft_version_id = newest.id and held.result = 'pass') = ${guardrailChecks.length}`,
    )
    .orderBy('newest.created_at', 'desc')
    .orderBy('newest.id')
    .limit(standingLimits.examples)
    .execute();
  return rows.map(({ id }) => id);
}

interface StoredExample {
  readonly draft_version_id?: string;
  readonly checks?: readonly { readonly check: string; readonly stands: string }[];
}

/** The examples as a page shows them: the whole text, its checks, and what a second reader said of it. */
export async function showExamples(
  ctx: ReadContext,
  versionIds: readonly string[],
  /** The checks as they stood at the yes. A version that is not in it has them as they stand now. */
  held: ReadonlyMap<string, ShownExample['checks']> = new Map(),
): Promise<ShownExample[]> {
  const ids = idsIn(versionIds);
  if (ids.length === 0) return [];
  const versions = await ctx.trx
    .selectFrom('draft_versions as version')
    .innerJoin('drafts as draft', (join) =>
      join.onRef('draft.id', '=', 'version.draft_id').onRef('draft.org_id', '=', 'version.org_id'),
    )
    .select([
      'version.id',
      'version.draft_id',
      'version.version',
      'version.language',
      'version.body',
      'version.fields',
      'draft.title',
    ])
    .where('version.org_id', '=', ctx.orgId)
    .where('version.id', 'in', ids)
    .execute();
  const readings = await ctx.trx
    .selectFrom('approvals')
    .select(['draft_version_id', 'second_reader', 'second_reader_reason', 'second_reader_words'])
    .where('org_id', '=', ctx.orgId)
    .where('draft_version_id', 'in', ids)
    .where('second_reader', 'is not', null)
    .orderBy('created_at')
    .orderBy('id')
    .execute();
  const shown: ShownExample[] = [];
  for (const id of ids) {
    const version = versions.find((row) => row.id === id);
    if (version === undefined) continue;
    const reading = readings.findLast((row) => row.draft_version_id === id);
    shown.push({
      ...version,
      fields: version.fields as Record<string, unknown> | null,
      checks: held.get(id) ?? (await readChecks(ctx.trx, ctx.orgId, id)),
      second_reader:
        reading === undefined
          ? null
          : {
              said: reading.second_reader as NonNullable<ShownExample['second_reader']>['said'],
              reason: reading.second_reader_reason,
              words: reading.second_reader_words,
            },
    });
  }
  return shown;
}

/** Those that a stored one holds. Until the yes their checks are read as they stand today. */
export function examplesOf(ctx: ReadContext, row: StandingRow): Promise<ShownExample[]> {
  const stored = row.examples as unknown as readonly StoredExample[];
  const ids = stored.flatMap(({ draft_version_id }) => draft_version_id ?? []);
  if (row.state === 'proposed') return showExamples(ctx, ids);
  return showExamples(
    ctx,
    ids,
    new Map(
      stored.map(({ draft_version_id = '', checks = [] }) => [
        draft_version_id,
        checks.map(({ check, stands }) => ({
          check: check as GuardrailCheckKey,
          stands: stands as CheckResultState,
        })),
      ]),
    ),
  );
}

export const missingExamples = (examples: readonly unknown[]): number =>
  Math.max(0, standingLimits.examples - examples.length);
