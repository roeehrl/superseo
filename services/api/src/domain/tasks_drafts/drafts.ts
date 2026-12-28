/** A draft or a brief, its versions, and what each check found. Chapter 18a section 8.4, chapter 21 section 6. */
import { guardrailChecks } from '@superseo/api-contract/manifest/guardrails';
import type { ApprovalRequestState } from '@superseo/api-contract/manifest/machines/approval_request';
import type { CheckResultState } from '@superseo/api-contract/manifest/machines/check_result';
import type { DraftState } from '@superseo/api-contract/manifest/machines/draft';
import type { TaskRoute } from '@superseo/api-contract/manifest/task-kinds';
import { type Actor, refuse, type Wire } from '@superseo/api-contract/ops';
import type {
  draftCheckSchema,
  draftFullSchema,
  draftRequestSchema,
  draftSchema,
  draftVersionSchema,
} from '@superseo/api-contract/ops/main/draft';
import type { Approvals, DraftVersions, GuardrailChecks, Trx } from '@superseo/db';
import { citedFactShape, storedFlagShape } from '@superseo/guardrails/shapes';
import type { Selectable } from 'kysely';
import { z } from 'zod';
import { type ActorRef, actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { costsOf } from '../runs/costs.ts';

export type VersionRow = Selectable<DraftVersions>;
type CheckRow = Selectable<GuardrailChecks>;
type RequestRow = Selectable<Approvals>;
type ShownDraft = Wire<z.output<typeof draftSchema>>;
type FullDraft = Wire<z.output<typeof draftFullSchema>>;
type ShownVersion = Wire<z.output<typeof draftVersionSchema>>;
type ShownCheck = Wire<z.output<typeof draftCheckSchema>>;
type ShownRequest = Wire<z.output<typeof draftRequestSchema>>;
type Named = (ref: ActorRef) => Actor | null;

export const selectDrafts = (trx: Trx, orgId: string) =>
  trx
    .selectFrom('drafts')
    .innerJoin('venues', 'venues.id', 'drafts.venue_id')
    .leftJoinLateral(
      (eb) =>
        eb
          .selectFrom('draft_versions as version')
          .select([
            'version.id',
            'version.version',
            'version.check_state',
            'version.author_kind',
            'version.author_id',
            'version.author_via_login_id',
            'version.author_agent_type',
            'version.run_id',
          ])
          .whereRef('version.org_id', '=', 'drafts.org_id')
          .whereRef('version.draft_id', '=', 'drafts.id')
          .orderBy('version.version', 'desc')
          .limit(1)
          .as('newest'),
      (join) => join.onTrue(),
    )
    .leftJoinLateral(
      (eb) =>
        eb
          .selectFrom('approvals')
          .innerJoin('draft_versions as asked', (join) =>
            join
              .onRef('asked.id', '=', 'approvals.draft_version_id')
              .onRef('asked.org_id', '=', 'approvals.org_id'),
          )
          .select('approvals.id')
          .whereRef('approvals.org_id', '=', 'drafts.org_id')
          .whereRef('asked.draft_id', '=', 'drafts.id')
          .where('approvals.state', '=', 'pending')
          .orderBy('approvals.created_at', 'desc')
          .orderBy('approvals.id', 'desc')
          .limit(1)
          .as('waiting'),
      (join) => join.onTrue(),
    )
    .selectAll('drafts')
    .select([
      'venues.name as venue_name',
      'venues.network as venue_network',
      'venues.community as venue_community',
      'newest.id as version_id',
      'newest.version',
      'newest.check_state',
      'newest.author_kind',
      'newest.author_id',
      'newest.author_via_login_id',
      'newest.author_agent_type',
      'newest.run_id',
      'waiting.id as waiting_approval_id',
    ])
    .where('drafts.org_id', '=', orgId);
export type DraftView = Awaited<ReturnType<ReturnType<typeof selectDrafts>['executeTakeFirstOrThrow']>>;

/** The draft by its id, held for a change when `lock` is set. Another organization's is not found. */
export async function findDraft(ctx: ReadContext, id: string, lock = false): Promise<DraftView> {
  const query = selectDrafts(ctx.trx, ctx.orgId).where('drafts.id', '=', id);
  const draft = await (lock ? query.forUpdate('drafts') : query).executeTakeFirst();
  if (draft === undefined) throw refuse.notFound('draft');
  ctx.inScope(draft.product_id);
  return draft;
}

/** The draft that a version is one of. */
export async function draftOfVersion(ctx: ReadContext, versionId: string): Promise<string> {
  const version = await ctx.trx
    .selectFrom('draft_versions')
    .select('draft_id')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', versionId)
    .executeTakeFirst();
  if (version === undefined) throw refuse.notFound('version of a draft');
  return version.draft_id;
}

export const writerOf = (
  row: Pick<DraftView, 'author_id' | 'author_via_login_id' | 'run_id' | 'author_kind'>,
): ActorRef =>
  row.author_kind === 'platform_agent'
    ? { run: row.run_id }
    : { by: row.author_id, via: row.author_via_login_id };

/** An agent whose run is gone is still named by its type. */
function writer(named: Named, row: Parameters<typeof writerOf>[0] & Pick<DraftView, 'author_agent_type'>) {
  const known = named(writerOf(row));
  if (known !== null || row.author_kind !== 'platform_agent') return known;
  return { id: null, name: `The ${row.author_agent_type ?? 'agent'}`, via: null };
}

export function showDraft(row: DraftView, named: Named): ShownDraft {
  return {
    id: row.id,
    product_id: row.product_id,
    campaign_id: row.campaign_id,
    task_id: row.task_id,
    venue_id: row.venue_id,
    venue: {
      id: row.venue_id,
      name: row.venue_name,
      network: row.venue_network,
      community: row.venue_community,
    },
    account_id: row.account_id,
    mailbox_id: row.mailbox_id,
    route: row.route as TaskRoute | null,
    kind: row.kind as ShownDraft['kind'],
    text_kind: row.text_kind,
    title: row.title,
    language: row.language,
    state: row.state as DraftState,
    stale_reason: row.stale_reason,
    version: row.version,
    version_id: row.version_id,
    check_state: row.check_state as ShownDraft['check_state'],
    author: writer(named, row),
    waiting_approval_id: row.waiting_approval_id,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

const acceptedBy = (check: CheckRow): ActorRef[] =>
  z
    .array(storedFlagShape)
    .catch([])
    .parse(check.flags)
    .flatMap(({ accepted }) =>
      accepted === undefined ? [] : [{ by: accepted.by, via: accepted.via_login_id }],
    );

/** The eight checks of a version in their order. One that has no row yet is `pending`. */
export function showChecks(rows: readonly CheckRow[], named: Named): ShownCheck[] {
  return guardrailChecks.map(({ key, number, name }) => {
    const row = rows.find(({ check_key }) => check_key === key);
    if (row === undefined)
      return { key, number, name, state: 'pending', problems: [], ran_at: null, why: null, retry_at: null };
    return {
      key,
      number,
      name,
      state: row.result as CheckResultState,
      problems: z
        .array(storedFlagShape)
        .parse(row.flags)
        .map(({ rule, text, accepted, ...flag }) => ({
          id: flag.id,
          flag: flag.flag,
          words: flag.words,
          rule: rule.id,
          reason: text,
          level: flag.level,
          can_override: flag.can_override,
          accepted:
            accepted === undefined
              ? null
              : {
                  by: named({ by: accepted.by, via: accepted.via_login_id }),
                  at: accepted.at,
                  reason: accepted.reason,
                },
        })),
      ran_at: row.ran_at,
      why: row.result === 'stale' ? row.stale_reason : row.not_run_reason,
      retry_at: row.retry_at,
    };
  });
}

const leftOutShape = z.object({
  claim: z.string(),
  why: z.string().nullish(),
  question_id: z.string().nullish(),
});

const briefKnowledgeId = (brief: Record<string, unknown> | null): string | null => {
  const value = brief?.knowledge_item_id;
  return typeof value === 'string' && z.uuid().safeParse(value).success ? value : null;
};

function showVersion(
  row: VersionRow,
  checks: readonly CheckRow[],
  current: number | null,
  named: Named,
  costs: ReadonlyMap<string, number>,
  taskKnowledgeId: string | null,
  knownKnowledgeIds: ReadonlySet<string>,
): ShownVersion {
  const brief = row.brief as Record<string, unknown> | null;
  const candidate = brief === null ? null : (briefKnowledgeId(brief) ?? taskKnowledgeId);
  return {
    id: row.id,
    version: row.version,
    is_current: row.version === current,
    author_kind: row.author_kind as ShownVersion['author_kind'],
    author: writer(named, row),
    author_agent_type: row.author_agent_type,
    author_provider: row.author_provider,
    run_id: row.run_id,
    cost_micros: row.author_kind === 'platform_agent' ? (costs.get(row.run_id ?? '') ?? null) : null,
    language: row.language,
    body: row.body,
    fields: row.fields as Record<string, unknown> | null,
    change_set: row.change_set as unknown[] | null,
    brief,
    knowledge_item_id: candidate !== null && knownKnowledgeIds.has(candidate) ? candidate : null,
    note: row.note,
    facts_used: z
      .array(citedFactShape.partial())
      .parse(row.facts_used)
      .map(({ claim = null, fact_id = null, lead_fact_id = null }) => ({ claim, fact_id, lead_fact_id })),
    open_slots: row.open_slots as unknown[],
    claims_left_out: z
      .array(leftOutShape)
      .parse(row.claims_left_out)
      .map(({ claim, why = null, question_id = null }) => ({ claim, why, question_id })),
    has_disclosure: row.has_disclosure,
    asset_ids: row.asset_ids,
    check_state: row.check_state as ShownVersion['check_state'],
    checked_at: row.checked_at,
    checks: showChecks(
      checks.filter(({ draft_version_id }) => draft_version_id === row.id),
      named,
    ),
    created_at: row.created_at,
  };
}

const showRequest = (row: RequestRow, named: Named): ShownRequest => ({
  id: row.id,
  draft_version_id: row.draft_version_id ?? '',
  state: row.state as ApprovalRequestState,
  waits_because: row.waits_because,
  waits_check: row.waits_check ?? row.breakpoint,
  second_reader: row.second_reader as ShownRequest['second_reader'],
  second_reader_reason: row.second_reader_reason,
  standing_approval_id: row.standing_approval_id,
  leaves_at: row.leaves_at,
  decided:
    row.decided_at === null
      ? null
      : { by: named({ by: row.decided_by }), at: row.decided_at, note: row.decision_note },
  created_at: row.created_at,
});

/** The version that waits, was approved or went out. While none did, the newest. Chapter 21 section 6. */
function currentOf(versions: readonly VersionRow[], requests: readonly RequestRow[]): number | null {
  const bound = requests.find(({ state }) => ['pending', 'approved', 'used'].includes(state));
  const version = versions.find(({ id }) => id === bound?.draft_version_id) ?? versions.at(-1);
  return version?.version ?? null;
}

export async function wholeDraft(ctx: ReadContext, draft: DraftView): Promise<FullDraft> {
  const versions = await ctx.trx
    .selectFrom('draft_versions')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('draft_id', '=', draft.id)
    .orderBy('version')
    .execute();
  const ids = versions.map(({ id }) => id);
  const checks =
    ids.length === 0
      ? []
      : await ctx.trx
          .selectFrom('guardrail_checks')
          .selectAll()
          .where('org_id', '=', ctx.orgId)
          .where('draft_version_id', 'in', ids)
          .execute();
  const requests =
    ids.length === 0
      ? []
      : await ctx.trx
          .selectFrom('approvals')
          .selectAll()
          .where('org_id', '=', ctx.orgId)
          .where('draft_version_id', 'in', ids)
          .orderBy('created_at', 'desc')
          .orderBy('id', 'desc')
          .execute();
  const person =
    draft.lead_person_id === null
      ? undefined
      : await ctx.trx
          .selectFrom('lead_people')
          .select('lead_id')
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', draft.lead_person_id)
          .executeTakeFirst();
  const thread =
    draft.mail_thread_id === null || person !== undefined
      ? undefined
      : await ctx.trx
          .selectFrom('mail_threads')
          .select('lead_id')
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', draft.mail_thread_id)
          .executeTakeFirst();
  const hasBrief = versions.some(({ brief }) => brief !== null);
  const taskPlanItem =
    hasBrief && draft.task_id !== null
      ? await ctx.trx
          .selectFrom('tasks')
          .innerJoin('plan_items', (join) =>
            join
              .onRef('plan_items.org_id', '=', 'tasks.org_id')
              .onRef('plan_items.id', '=', 'tasks.plan_item_id'),
          )
          .select('plan_items.knowledge_item_ids')
          .where('tasks.org_id', '=', ctx.orgId)
          .where('tasks.id', '=', draft.task_id)
          .executeTakeFirst()
      : undefined;
  const taskKnowledgeId = taskPlanItem?.knowledge_item_ids[0] ?? null;
  const candidateKnowledgeIds = [
    ...new Set(
      versions.flatMap(({ brief }) => {
        if (brief === null) return [];
        const picked = briefKnowledgeId(brief as Record<string, unknown>) ?? taskKnowledgeId;
        return picked === null ? [] : [picked];
      }),
    ),
  ];
  const knownKnowledgeIds = new Set(
    candidateKnowledgeIds.length === 0
      ? []
      : (
          await ctx.trx
            .selectFrom('knowledge_items')
            .select('id')
            .where('id', 'in', candidateKnowledgeIds)
            .execute()
        ).map(({ id }) => id),
  );
  const discardedBy: ActorRef = { by: draft.discarded_by, via: draft.discarded_via_login_id };
  const costs = await costsOf(
    ctx,
    versions.map(({ run_id }) => run_id),
  );
  const named = await actorsOf(ctx, [
    writerOf(draft),
    ...versions.map(writerOf),
    ...checks.flatMap(acceptedBy),
    ...requests.map(({ decided_by }) => ({ by: decided_by })),
    discardedBy,
  ]);
  const current = currentOf(versions, requests);
  return {
    ...showDraft(draft, named),
    answers_url: draft.answers_url,
    mail_thread_id: draft.mail_thread_id,
    lead_id: person?.lead_id ?? thread?.lead_id ?? null,
    lead_person_id: draft.lead_person_id,
    link_id: draft.link_id,
    review_rounds: draft.review_rounds,
    sent_back_note:
      draft.state === 'sent_back'
        ? (requests.find(({ state }) => state === 'sent_back')?.decision_note ?? null)
        : null,
    current_version: current,
    versions: versions.map((row) =>
      showVersion(row, checks, current, named, costs, taskKnowledgeId, knownKnowledgeIds),
    ),
    requests: requests.map((row) => showRequest(row, named)),
    sent_at: draft.sent_at,
    discarded: draft.discarded_at === null ? null : { by: named(discardedBy), at: draft.discarded_at },
  };
}
