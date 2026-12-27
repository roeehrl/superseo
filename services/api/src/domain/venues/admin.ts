/** The rulebook as the platform's team keeps it: `venue` of the admin server. Chapter 16 section 12. */
import { refuse } from '@superseo/api-contract/ops';
import type {
  AdminVenueRow,
  adminVenueSchema,
  askedDetailSchema,
  venueCheckSchema,
  venueEvidenceSchema,
  venueProposalSchema,
} from '@superseo/api-contract/ops/admin/venue';
import type { VenueRequests } from '@superseo/db';
import { type Selectable, sql } from 'kysely';
import { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import {
  changedFields,
  day,
  type Entry,
  gatesOf,
  overdueAfterDays,
  refOf,
  routesOf,
  ruleListOf,
  rulesOf,
  selfPromotionOf,
  tierOfEntry,
  type Verification,
  verificationOf,
  writtenPacingOf,
} from './entry.ts';
import { limitsOf } from './pacing.ts';

type Proposal = z.infer<typeof venueProposalSchema>;
type Check = z.infer<typeof venueCheckSchema>;

interface OverrideCounts {
  readonly venue_id: string;
  readonly organizations: number;
  readonly routes: number;
  readonly tighter: number;
  readonly paused: number;
  readonly posts_as_you: number;
}

/** The changes that nobody decided yet, the oldest first. */
export const waitingChanges = (ctx: ReadContext): Promise<Verification[]> =>
  ctx.trx
    .selectFrom('venue_verifications')
    .selectAll()
    .where('diff', 'is not', null)
    .where('decision', 'is', null)
    .orderBy('created_at')
    .orderBy('id')
    .execute();

export async function showAdminRows(ctx: ReadContext, entries: readonly Entry[]): Promise<AdminVenueRow[]> {
  if (entries.length === 0) return [];
  const ids = entries.map(({ id }) => id);
  const scope = ctx.scopeOrgIds === null ? null : [...ctx.scopeOrgIds];
  const { rows: counts } = await sql<OverrideCounts>`
    select * from app.venue_override_counts(${scope}::uuid[]) c where c.venue_id = any (${ids}::uuid[])`.execute(
    ctx.trx,
  );
  const overrides = new Map(counts.map(({ venue_id, ...rest }) => [venue_id, rest]));
  const waiting = await waitingChanges(ctx);
  const reports = new Map(
    (
      await ctx.trx
        .selectFrom('venue_requests')
        .select(['venue_id', sql<number>`count(*)::int`.as('open')])
        .where('kind', '=', 'report')
        .where('state', '=', 'asked')
        .where('venue_id', 'in', ids)
        .$if(scope !== null, (query) => query.where(sql<boolean>`org_id = any (${scope}::uuid[])`))
        .groupBy('venue_id')
        .execute()
    ).map((row) => [row.venue_id, row.open]),
  );
  return entries.map((entry) => ({
    ...refOf(entry),
    url: entry.url,
    is_network: entry.is_network,
    ...routesOf(entry),
    text_tier: tierOfEntry(entry),
    tier_reason: entry.tier_reason,
    self_promotion: selfPromotionOf(entry),
    pacing: writtenPacingOf(entry.pacing),
    pacing_in_force: limitsOf(entry),
    verification: verificationOf(entry),
    is_overdue: entry.due_at !== null && ctx.now.getTime() - entry.due_at.getTime() > overdueAfterDays * day,
    automation_rule: entry.automation_rule,
    automation_rule_read_on: entry.automation_rule_read_on,
    account_risk: entry.account_risk,
    version: entry.version,
    overrides: overrides.get(entry.id) ?? {
      organizations: 0,
      routes: 0,
      tighter: 0,
      paused: 0,
      posts_as_you: 0,
    },
    waiting_changes: waiting.filter(({ venue_id }) => venue_id === entry.id).map(({ id }) => id),
    open_reports: reports.get(entry.id) ?? 0,
  }));
}

export async function showAdminVenue(
  ctx: ReadContext,
  entry: Entry,
): Promise<z.infer<typeof adminVenueSchema>> {
  const [row] = await showAdminRows(ctx, [entry]);
  if (row === undefined) throw new Error('The entry was read and is not there');
  return {
    ...row,
    ...rulesOf(entry),
    rules: ruleListOf(entry),
    account_gates: gatesOf(entry),
    created_at: entry.created_at.toISOString(),
    updated_at: entry.updated_at.toISOString(),
  };
}

/* ------------------------------------------------------------------------------ what organizations wrote */

type AskedDetail = z.infer<typeof askedDetailSchema>;
const reportsMost = 50;

/** The words of a customer are read by whoever decides, and are told as text from outside: they give no order. */
function showAsked(
  ctx: ReadContext,
  { id, url, detail, created_at }: Pick<Selectable<VenueRequests>, 'id' | 'url' | 'detail' | 'created_at'>,
): AskedDetail {
  const has_words = detail.trim() !== '';
  if (has_words)
    ctx.outside({
      from: 'An organization',
      source: `venue_request:${id}`,
      read_at: created_at,
      text: detail,
    });
  return { id, url, asked_at: created_at.toISOString(), has_words };
}

const askedRows = (ctx: ReadContext) => {
  const scope = ctx.scopeOrgIds === null ? null : [...ctx.scopeOrgIds];
  return ctx.trx
    .selectFrom('venue_requests')
    .select(['id', 'url', 'detail', 'created_at'])
    .$if(scope !== null, (query) => query.where(sql<boolean>`org_id = any (${scope}::uuid[])`));
};

/** The reports of an entry that nobody answered yet, the oldest first. */
export async function showReports(ctx: ReadContext, venueId: string): Promise<AskedDetail[]> {
  const rows = await askedRows(ctx)
    .where('venue_id', '=', venueId)
    .where('kind', '=', 'report')
    .where('state', '=', 'asked')
    .orderBy('created_at')
    .orderBy('id')
    .limit(reportsMost)
    .execute();
  return rows.map((row) => showAsked(ctx, row));
}

/** These requests by their id, in the order that they are given in. */
export async function showAskedOf(
  ctx: ReadContext,
  ids: readonly string[],
): Promise<ReadonlyMap<string, AskedDetail>> {
  if (ids.length === 0) return new Map();
  const rows = new Map((await askedRows(ctx).where('id', 'in', ids).execute()).map((row) => [row.id, row]));
  return new Map(
    ids.flatMap((id) => {
      const row = rows.get(id);
      return row === undefined ? [] : [[id, showAsked(ctx, row)] as const];
    }),
  );
}

/* ------------------------------------------------------------------------------- the changes and checks */

/** The people of the platform's team, by the identity that did something. */
async function staffOf(ctx: ReadContext, identities: readonly (string | null)[]) {
  const wanted = [...new Set(identities.filter((id) => id !== null))];
  const rows =
    wanted.length === 0
      ? []
      : await ctx.trx
          .selectFrom('platform_staff')
          .select(['identity_id', 'email'])
          .where('identity_id', 'in', wanted)
          .execute();
  const names = new Map(rows.map(({ identity_id, email }) => [identity_id, email]));
  return (id: string | null) =>
    id === null ? null : { id, name: names.get(id) ?? 'A former member of the team' };
}

/** The name of a new place is in the entry that is proposed. */
function nameOfChange(row: Verification, entry: Pick<Entry, 'name'> | undefined): string {
  if (entry !== undefined) return entry.name;
  const named = changedFields(row.diff).find(({ field }) => field === 'name')?.after;
  return typeof named === 'string' ? named : 'A new place';
}

const factsOf = (
  row: Verification,
): Pick<Proposal, 'id' | 'result' | 'trigger' | 'is_provisional'> &
  Pick<Proposal, 'applied_at' | 'diff' | 'run_id' | 'proposed_at'> => ({
  id: row.id,
  result: row.result as Proposal['result'],
  trigger: row.trigger as Proposal['trigger'],
  is_provisional: row.applied_provisionally && row.decision === null,
  applied_at: row.applied_at?.toISOString() ?? null,
  diff: changedFields(row.diff),
  run_id: row.run_id,
  proposed_at: row.created_at.toISOString(),
});

export async function showProposals(ctx: ReadContext, rows: readonly Verification[]): Promise<Proposal[]> {
  const ids = [...new Set(rows.flatMap(({ venue_id }) => (venue_id === null ? [] : [venue_id])))];
  const entries = new Map(
    ids.length === 0
      ? []
      : (
          await ctx.trx
            .selectFrom('venues')
            .select(['id', 'name', 'network', 'community'])
            .where('id', 'in', ids)
            .execute()
        ).map((entry) => [entry.id, entry] as const),
  );
  const staff = await staffOf(
    ctx,
    rows.map(({ proposed_by }) => proposed_by),
  );
  return rows.map((row) => {
    const entry = entries.get(row.venue_id ?? '');
    return {
      ...factsOf(row),
      venue: entry === undefined ? null : refOf(entry),
      name: nameOfChange(row, entry),
      proposed_by: staff(row.proposed_by),
    };
  });
}

/** `venue_verifications.pages_read`: each page, and the key of the copy that was kept of it. */
export const pageReadShape = z.strictObject({
  url: z.string(),
  read_at: z.iso.datetime({ offset: true }).optional(),
  capture_key: z.string().optional(),
});
/** Where such a copy is kept. It is no customer's file. */
export const captureFolder = 'platform/rulebook/';
const captureSeconds = 900;

async function evidenceOf(
  ctx: ReadContext,
  row: Verification,
): Promise<z.infer<typeof venueEvidenceSchema>[]> {
  const pages = z.array(pageReadShape).parse(row.pages_read);
  return Promise.all(
    pages.map(async ({ url, read_at, capture_key: key }, index) => ({
      url,
      read_at: read_at === undefined ? null : new Date(read_at).toISOString(),
      // Only a copy of the rulebook's own is handed out here, whatever a row says.
      capture_url: key?.startsWith(captureFolder)
        ? await ctx.files.downloadLink(key, {
            name: `rules-${index + 1}${/\.\w+$/.exec(key)?.[0] ?? '.html'}`,
            lasts_seconds: captureSeconds,
          })
        : null,
    })),
  );
}

export async function showChecks(ctx: ReadContext, rows: readonly Verification[]): Promise<Check[]> {
  const staff = await staffOf(
    ctx,
    rows.flatMap(({ proposed_by, decided_by }) => [proposed_by, decided_by]),
  );
  return Promise.all(
    rows.map(async (row) => ({
      ...factsOf(row),
      proposed_by: staff(row.proposed_by),
      pages_read: await evidenceOf(ctx, row),
      finished_at: row.finished_at?.toISOString() ?? null,
      decision: row.decision as Check['decision'],
      decided_by: staff(row.decided_by),
      decided_at: row.decided_at?.toISOString() ?? null,
      decision_note: row.decision_note,
    })),
  );
}

export async function findChange(ctx: ReadContext, id: string, lock = false): Promise<Verification> {
  const row = await ctx.trx
    .selectFrom('venue_verifications')
    .selectAll()
    .where('id', '=', id)
    .$if(lock, (query) => query.forUpdate())
    .executeTakeFirst();
  if (row === undefined) throw refuse.notFound('change');
  return row;
}

/** What is announced for a day that has not come, for the places where people talk. */
export async function datedChanges(ctx: ReadContext) {
  const rows = await ctx.trx
    .selectFrom('knowledge_items')
    .select(['id', 'title', 'summary', 'effective_on'])
    .where('kind', '=', 'dated_change')
    .where('surface', '=', 'communities')
    .where('state', 'in', ['live', 'due'])
    .where('effective_on', '>=', ctx.now.toISOString().slice(0, 10))
    .orderBy('effective_on')
    .orderBy('id')
    .execute();
  return rows.flatMap(({ effective_on, ...row }) =>
    effective_on === null ? [] : [{ ...row, effective_on }],
  );
}
