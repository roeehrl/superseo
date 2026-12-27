/** The requests of the admin registry's `person` lines, in words. Chapter 24 section 7, chapter 18b section 5.2. */
import { refuse, type Wire } from '@superseo/api-contract/ops';
import type {
  platformRequestDetailSchema,
  platformRequestSchema,
} from '@superseo/api-contract/ops/admin/approval';
import { organizationDeletionSchema } from '@superseo/api-contract/ops/main/org';
import { adminOperation, type adminOperations, isAdminOperation } from '@superseo/api-contract/registry';
import type { PlatformApprovals, Trx } from '@superseo/db';
import { type Selectable, type SqlBool, sql } from 'kysely';
import type { z } from 'zod';
import type { ReadContext, WriteContext } from '../../context.ts';
import { isAfter, readCursor, toPage } from '../../page.ts';
import { hashOf } from '../../pipeline/canonical.ts';
import { ChangedApprovalError } from '../../pipeline/release.ts';
import { namedBy } from '../../pipeline/who.ts';
import { scopeOf } from '../controls/scope.ts';
import { approvePlatform, rejectPlatform } from '../release/index.ts';
import { shownHash } from '../release/payload.ts';
import { showsHash } from '../release/requests.ts';
import { namesOfPeople } from './team.ts';

export type PlatformRequest = Wire<z.output<typeof platformRequestSchema>>;
export type PlatformRequestDetail = Wire<z.output<typeof platformRequestDetailSchema>>;

type RequestRow = Selectable<PlatformApprovals> & {
  readonly place: Date;
  /** With the time that passed: the sweep writes `expired` a little later. */
  readonly state_now: PlatformRequest['state'];
};

type PersonLine = Extract<(typeof adminOperations)[number], { release: 'person' }>['name'];
interface Says {
  readonly counts: PlatformRequestDetail['counts'];
  readonly what_happens: string[];
}

/** For each `person` line of the admin registry, what its stored input says. A new line has to add itself. */
const requestSays: Readonly<Record<PersonLine, (input: unknown) => Says>> = {
  'customer.delete'(input) {
    const { organization, counts } = organizationDeletionSchema.parse(input);
    const rows = counts.reduce((sum, { row_count }) => sum + row_count, 0);
    return {
      counts,
      what_happens: [
        `${organization} is deleted at once, with every row and every file it holds: ${rows} rows when this was asked.`,
        'Its people can no longer open it, and its agents, its mail and its runners stop.',
        'Copies in backups go as the backups age out, 35 days at the longest.',
        'It cannot be undone. The audit log of the platform keeps the line that says so.',
      ],
    };
  },
};

const rowsOf = (ctx: ReadContext) => sql<RequestRow>`
  select a.*, date_trunc('milliseconds', a.asked_at) as place,
    case when a.state in ('pending', 'approved') and a.expires_at <= ${ctx.now} then 'expired' else a.state end
      as state_now
  from platform_approvals a`;

/** A scoped admin sees those that name an organization in their scope, and none of one that is gone. */
const inScope = (ctx: ReadContext) =>
  sql<SqlBool>`(${scopeOf(ctx)}::uuid[] is null or own.org_id = any (${scopeOf(ctx)}::uuid[]))`;

export async function showRequests(
  ctx: ReadContext,
  rows: readonly RequestRow[],
): Promise<PlatformRequest[]> {
  if (rows.length === 0) return [];
  const names = await namesOfPeople(
    ctx,
    rows.flatMap(({ asked_by, decided_by }) => [asked_by, decided_by]),
  );
  const loginIds = [...new Set(rows.flatMap(({ asked_via_login_id: id }) => (id === null ? [] : [id])))];
  const logins =
    loginIds.length === 0
      ? []
      : await ctx.trx
          .selectFrom('mcp_logins')
          .innerJoin('mcp_clients', 'mcp_clients.id', 'mcp_logins.client_id')
          .select(['mcp_logins.id', 'mcp_clients.name'])
          .where('mcp_logins.id', 'in', loginIds)
          .execute();
  const clients = new Map(logins.map(({ id, name }) => [id, name]));
  return rows.map((row) => ({
    id: row.id,
    operation: row.operation,
    does: isAdminOperation(row.operation) ? adminOperation(row.operation).sentence : '',
    organization: row.org_id === null && row.org_name === '' ? null : { id: row.org_id, name: row.org_name },
    asked_by: {
      identity_id: row.asked_by,
      name: names.get(row.asked_by) ?? 'A former member',
      via: row.asked_via_login_id === null ? null : (clients.get(row.asked_via_login_id) ?? 'an agent'),
    },
    asked_at: row.asked_at,
    reason: row.reason,
    state: row.state_now,
    expires_at: row.expires_at,
    fingerprint: shownHash(row.input_hash.toString('hex')),
    decided:
      row.decided_at === null
        ? null
        : {
            by: row.decided_by === null ? null : (names.get(row.decided_by) ?? null),
            at: row.decided_at,
            reason: row.decided_reason,
          },
    used_at: row.used_at,
  }));
}

export async function listRequests(
  ctx: ReadContext,
  input: {
    cursor?: string | undefined;
    limit: number;
    states?: readonly PlatformRequest['state'][] | undefined;
    org_id?: string | undefined;
  },
) {
  const states = input.states === undefined ? null : [...input.states];
  const { rows } = await sql<RequestRow>`
    select * from (${rowsOf(ctx)}) as own
    where ${inScope(ctx)} and (${states}::text[] is null or own.state_now = any (${states}::text[]))
      and (${input.org_id ?? null}::uuid is null or own.org_id = ${input.org_id ?? null}::uuid)
      and ${isAfter('own.place', 'own.id', readCursor(input.cursor))}
    order by own.place desc, own.id desc limit ${input.limit + 1}`.execute(ctx.trx);
  const shown = await showRequests(ctx, rows);
  const page = toPage(
    rows.map((row, at) => ({ row, item: shown[at] as PlatformRequest })),
    input.limit,
    ({ row }) => [row.place, row.id],
    ({ item }) => item,
  );
  return page;
}

export async function readRequest(
  ctx: ReadContext,
  given: { approval_id: string; org_id?: string | undefined },
): Promise<PlatformRequestDetail> {
  const { rows } = await sql<RequestRow>`
    select * from (${rowsOf(ctx)}) as own where own.id = ${given.approval_id} and ${inScope(ctx)}
      and (${given.org_id ?? null}::uuid is null or own.org_id = ${given.org_id ?? null}::uuid)`.execute(
    ctx.trx,
  );
  const [row] = rows;
  if (row === undefined) throw refuse.notFound('approval');
  const [shown] = await showRequests(ctx, rows);
  const says = requestSays[row.operation as PersonLine] as (typeof requestSays)[PersonLine] | undefined;
  if (says === undefined) throw new Error(`No request of the admin registry is for ${row.operation}`);
  return { ...(shown as PlatformRequest), ...says(row.input) };
}

/** The row in the access log of the customer. The pipeline writes it where the call names the organization. */
export async function logRead(ctx: ReadContext, approvalId: string): Promise<void> {
  const by = namedBy(ctx.caller);
  await sql`select app.log_request_read(${approvalId}::uuid, ${by.login_id}::uuid, ${by.person_name}::text,
    ${by.client_name}::text)`.execute(ctx.trx);
}

/**
 * The organization that a request is about, so that the decision stands in the customer's own access log. The
 * pipeline asks for it before the transaction of the call.
 */
export async function organizationOfRequest(trx: Trx, approvalId: string): Promise<string> {
  const row = await trx
    .selectFrom('platform_approvals')
    .select(['org_id', 'org_name'])
    .where('id', '=', approvalId)
    .executeTakeFirst();
  if (row === undefined) throw refuse.notFound('approval');
  if (row.org_id === null) {
    throw refuse.state('deleted', `${row.org_name} is deleted already, so there is nothing to decide.`);
  }
  return row.org_id;
}

/** Says what the yes would do, and refuses what `approvePlatform` would refuse. */
export async function sayApproval(
  ctx: ReadContext,
  yes: { approval_id: string; fingerprint: string },
): Promise<{ what: string }> {
  if (ctx.caller.kind !== 'person' || ctx.caller.sessionId === null) {
    throw refuse.never({
      text: 'Only the platform owner does this, under their own session.',
      screen: 'AdminCustomers',
    });
  }
  const request = await readRequest(ctx, yes);
  if (request.state === 'expired') throw refuse.expired('The request has expired. Ask for it again.');
  if (request.state !== 'pending') throw refuse.state(request.state, 'It no longer waits. Ask for it again.');
  const { input, input_hash } = await ctx.trx
    .selectFrom('platform_approvals')
    .select(['input', 'input_hash'])
    .where('id', '=', yes.approval_id)
    .executeTakeFirstOrThrow();
  if (!showsHash(yes.fingerprint, input_hash.toString('hex'))) {
    throw refuse.state('changed', 'The page showed another fingerprint. Open the request again.');
  }
  if (!hashOf(input).equals(input_hash)) {
    throw new ChangedApprovalError(
      yes.approval_id,
      'What is stored is not what was asked for, so nobody can approve it. Ask for it again.',
    );
  }
  return { what: request.what_happens.join(' ') };
}

const about = (ctx: WriteContext, request: PlatformRequestDetail): void =>
  ctx.record({
    kind: 'platform_approval',
    id: String(request.id),
    name: `${request.operation} ${request.organization?.name ?? ''}`.trim(),
  });

export async function approveRequest(
  ctx: WriteContext,
  yes: { approval_id: string; fingerprint: string },
): Promise<PlatformRequestDetail> {
  await approvePlatform(ctx.port, yes);
  const { operation } = await ctx.runApproved(yes.approval_id);
  const request = await readRequest(ctx, yes);
  about(ctx, request);
  ctx.audit({ details: { operation, asked_by: request.asked_by.identity_id } });
  return request;
}

export async function rejectRequest(
  ctx: WriteContext,
  no: { approval_id: string; reason: string },
): Promise<PlatformRequestDetail> {
  await rejectPlatform(ctx.port, no);
  const request = await readRequest(ctx, no);
  about(ctx, request);
  ctx.audit({
    reason: no.reason,
    details: { operation: request.operation, asked_by: request.asked_by.identity_id },
  });
  return request;
}
