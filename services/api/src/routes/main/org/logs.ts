/** Who changed what, and what was read. Chapter 18b section 4.4, chapter 24 section 13. */

import type { MainRole } from '@superseo/api-contract/manifest/access';
import { refuse } from '@superseo/api-contract/ops';
import contracts, { type WorkLane } from '@superseo/api-contract/ops/main/org';
import type { RefusalReason } from '@superseo/api-contract/primitives';
import type { AuditLog } from '@superseo/db';
import { type RawBuilder, type Selectable, sql } from 'kysely';
import { z } from 'zod';
import { type ActorRef, actorsOf } from '../../../actors.ts';
import type { ReadContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import { agentCallsOf } from '../../../domain/org_data/agent-calls.ts';
import {
  type CallerKind,
  callerColumns,
  platformOnly,
  showCallers,
} from '../../../domain/org_data/logged.ts';
import { mustBeThere } from '../../../named.ts';
import { isAfter, readCursor, toPage } from '../../../page.ts';

type AuditRow = Selectable<AuditLog>;
type Outcome = 'ok' | 'released' | 'pending_approval' | 'needs_confirm' | 'refused' | 'failed';

const hour = 3_600_000;
const day = 24 * hour;
const longestActivityDays = 31;

const lane = sql<WorkLane>`case
  when outcome = 'refused' then 'refused' when caller_kind = 'person' then 'people'
  when caller_kind = 'person_agent' then 'coding_agents' when caller_kind = 'support' then 'support'
  else 'platform' end`;

interface Range {
  readonly from?: string | undefined;
  readonly to?: string | undefined;
}

function inRange({ from, to }: Range): RawBuilder<boolean> {
  if (from !== undefined && to !== undefined && Date.parse(from) >= Date.parse(to)) {
    throw refuse.invalid('to', 'The range ends after it begins.');
  }
  return sql<boolean>`((${from ?? null}::timestamptz is null or at >= ${from ?? null}::timestamptz)
    and (${to ?? null}::timestamptz is null or at < ${to ?? null}::timestamptz))`;
}

interface AuditFilter extends Range {
  readonly id?: string | undefined;
  readonly lane?: WorkLane | undefined;
  readonly caller_kind?: CallerKind | undefined;
  readonly caller_kinds?: readonly CallerKind[] | undefined;
  readonly membership_id?: string | undefined;
  readonly login_id?: string | undefined;
  readonly agent_type?: string | undefined;
  readonly run_id?: string | undefined;
  readonly outcome?: Outcome | undefined;
  readonly refusal?: RefusalReason | undefined;
  readonly operation?: string | undefined;
  readonly product_id?: string | undefined;
  readonly record_kind?: string | undefined;
  readonly record_id?: string | undefined;
}

function audited(ctx: ReadContext, filter: AuditFilter) {
  let query = ctx.trx
    .selectFrom('audit_log')
    .where('org_id', '=', ctx.orgId)
    .where((eb) => eb.or([eb('caller_kind', '=', 'support'), eb('operation', 'not in', [...platformOnly])]))
    .where(inRange(filter));
  const { lane: wanted, refusal, caller_kinds, product_id = ctx.productId ?? undefined } = filter;
  if (caller_kinds !== undefined) query = query.where('caller_kind', 'in', [...caller_kinds]);
  const equal = {
    id: filter.id,
    caller_kind: filter.caller_kind,
    membership_id: filter.membership_id,
    login_id: filter.login_id,
    agent_type: filter.agent_type,
    run_id: filter.run_id,
    outcome: filter.outcome,
    refusal_reason: refusal,
    operation: filter.operation,
    product_id,
    record_kind: filter.record_kind,
    record_id: filter.record_id,
  };
  for (const [column, value] of Object.entries(equal)) {
    if (value !== undefined) query = query.where(column as keyof typeof equal, '=', value);
  }
  return wanted === undefined ? query : query.where(sql<boolean>`${lane} = ${wanted}`);
}

/** The counts of the whole range. Without a beginning it is the last 24 hours. */
async function activityOf(ctx: ReadContext, filter: AuditFilter) {
  const to = filter.to ?? new Date(ctx.now.getTime() + 1).toISOString();
  const from = filter.from ?? new Date(Date.parse(to) - day).toISOString();
  if (Date.parse(to) - Date.parse(from) > longestActivityDays * day) {
    throw refuse.invalid('from', `with_activity counts at most ${longestActivityDays} days.`);
  }
  const rows = await audited(ctx, { ...filter, from, to })
    .select([
      sql<Date>`date_trunc('hour', at, 'UTC')`.as('hour'),
      lane.as('lane'),
      'caller_kind',
      'outcome',
      sql<string>`count(*)`.as('n'),
    ])
    .groupBy(['hour', 'lane', 'caller_kind', 'outcome'])
    .orderBy('hour')
    .execute();
  const sums = <Key extends string>(keyOf: (row: (typeof rows)[number]) => Key): [Key, number][] => {
    const counts = new Map<Key, number>();
    for (const row of rows) counts.set(keyOf(row), (counts.get(keyOf(row)) ?? 0) + Number(row.n));
    return [...counts];
  };
  return {
    by_hour: sums((row) => `${row.hour.toISOString()} ${row.lane}` as const).map(([key, count]) => {
      const [at = '', of] = key.split(' ');
      return { hour: at, lane: of as WorkLane, count };
    }),
    by_caller: sums((row) => row.caller_kind as CallerKind).map(([kind, count]) => ({ kind, count })),
    by_outcome: sums((row) => row.outcome as Outcome).map(([outcome, count]) => ({ outcome, count })),
    total: rows.reduce((sum, { n }) => sum + Number(n), 0),
  };
}

const uuid = z.uuid().nullable().catch(null);
/** Under which yes a row ran, or for which it waits, as the pipeline wrote it into `details`. */
const approvalIn = (row: Pick<AuditRow, 'details'>) => {
  const { approval_id, standing_approval_id } = row.details as Record<string, unknown>;
  return { approval_id: uuid.parse(approval_id), standing_approval_id: uuid.parse(standing_approval_id) };
};

/**
 * Who gave the approvals of a page: the person behind the standing approval, or behind the one item. The
 * person who sent a request back gave none. Every other decision of a person was a yes, also where the item
 * expired, was stopped or was found changed afterwards.
 */
async function giversOf(ctx: ReadContext, rows: readonly Pick<AuditRow, 'details'>[]) {
  const ids = rows.map(approvalIn);
  const present = (values: (string | null)[]) => [...new Set(values.filter((value) => value !== null))];
  const single = present(ids.map(({ approval_id }) => approval_id));
  const standing = present(ids.map(({ standing_approval_id }) => standing_approval_id));
  const by = new Map<string, string | null>();
  if (single.length > 0) {
    const found = await ctx.trx
      .selectFrom('approvals')
      .select(['id', 'decided_by as by'])
      .where('org_id', '=', ctx.orgId)
      .where('id', 'in', single)
      .where('state', '<>', 'sent_back')
      .execute();
    for (const row of found) by.set(row.id, row.by);
  }
  if (standing.length > 0) {
    const found = await ctx.trx
      .selectFrom('standing_approvals')
      .select(['id', 'given_by as by'])
      .where('org_id', '=', ctx.orgId)
      .where('id', 'in', standing)
      .execute();
    for (const row of found) by.set(row.id, row.by);
  }
  const giver = (row: Pick<AuditRow, 'details'>): ActorRef => {
    const { approval_id, standing_approval_id } = approvalIn(row);
    return { by: by.get(standing_approval_id ?? approval_id ?? '') ?? null };
  };
  const named = await actorsOf(ctx, rows.map(giver));
  return (row: Pick<AuditRow, 'details'>) => {
    const { approval_id, standing_approval_id } = approvalIn(row);
    if (approval_id === null && standing_approval_id === null) return null;
    return { approval_id, standing_approval_id, given_by: named(giver(row)) };
  };
}

/** Every "View as" session of the range, as the customer may read them: who, when, how long and why (D48). */
async function sessionsOf(ctx: ReadContext, range: Range, id: string | undefined) {
  const { trx, orgId, now } = ctx;
  let query = trx
    .selectFrom('support_sessions')
    .selectAll()
    .where('org_id', '=', orgId)
    .orderBy(sql`(ended_at is null and ends_at > ${now})`, 'desc')
    .orderBy('started_at', 'desc')
    .orderBy('id');
  if (id !== undefined) query = query.where('id', '=', id);
  if (range.to !== undefined) query = query.where('started_at', '<', new Date(range.to));
  if (range.from !== undefined) {
    query = query.where(sql<boolean>`coalesce(ended_at, ends_at) >= ${range.from}::timestamptz`);
  }
  const sessions = await query.execute();
  if (sessions.length === 0) return [];
  const rows = await trx
    .selectFrom('access_log')
    .select(['support_session_id', 'support_step', 'person_name', 'subject', 'operation'])
    .where('org_id', '=', orgId)
    .where(sql<boolean>`support_session_id = any (${sessions.map((session) => session.id)}::uuid[])`)
    .orderBy('at')
    .execute();
  const named = await actorsOf(
    ctx,
    sessions.map((session) => ({ by: session.reads_as_membership_id })),
  );
  const steps = new Map<string, (typeof rows)[number][]>();
  for (const row of rows) {
    const id = row.support_session_id ?? '';
    const own = steps.get(id);
    if (own === undefined) steps.set(id, [row]);
    else own.push(row);
  }
  return sessions.map((session) => {
    const own = steps.get(session.id) ?? [];
    const is_open = session.ended_at === null && session.ends_at > now;
    const until = session.ended_at ?? (is_open ? now : session.ends_at);
    const distinct = (values: (string | null)[]) => [...new Set(values.filter((value) => value !== null))];
    return {
      id: session.id,
      name: own.find((row) => row.person_name !== '')?.person_name ?? 'SuperSEO support',
      reason: session.reason,
      is_open,
      reads_as: {
        role: session.reads_as_role as MainRole,
        member: named({ by: session.reads_as_membership_id }),
      },
      started_at: session.started_at,
      ends_at: session.ended_at ?? session.ends_at,
      how_ended: session.how_ended as 'by_hand' | 'ran_out' | null,
      duration_seconds: Math.max(0, Math.floor((until.getTime() - session.started_at.getTime()) / 1000)),
      writing:
        session.write_enabled_at === null
          ? null
          : { enabled_at: session.write_enabled_at, reason: session.write_reason ?? '' },
      screens: distinct(own.map((row) => (row.support_step === 'screen_opened' ? row.subject : null))),
      operations: distinct(own.map((row) => row.operation)),
    };
  });
}

type ReadKind =
  'repository_file' | 'mail_thread' | 'recording' | 'support_session' | 'admin_operation' | 'sign_in_code';

export const logRoutes = mainPart(contracts, {
  'org.audit_list': {
    async run(ctx, input) {
      const { cursor, limit, with_activity, ...filter } = input;
      const rows = await audited(ctx, filter)
        .selectAll()
        .where(isAfter('at', 'id', readCursor(cursor)))
        .orderBy('at', 'desc')
        .orderBy('id', 'desc')
        .limit(limit + 1)
        .execute();
      const callerOf = await showCallers(ctx, rows);
      const approvalOf = await giversOf(ctx, rows);
      const callOf = await agentCallsOf(ctx, rows);
      const page = toPage(
        rows,
        limit,
        (row) => [row.at, row.id],
        (row) => ({
          id: row.id,
          at: row.at,
          operation: row.operation,
          effect: row.effect as 'READ' | 'WRITE' | 'DANGER' | null,
          outcome: row.outcome as Outcome,
          caller: callerOf(row),
          call: callOf(row),
          channel: row.channel as 'app' | 'phone' | 'approval_page' | 'connector' | 'ops' | null,
          record:
            row.record_kind === null
              ? null
              : {
                  kind: row.record_kind,
                  id: row.record_id,
                  name: row.record_name,
                  product_id: row.product_id,
                },
          refusal:
            row.refusal_reason === null
              ? null
              : { reason: row.refusal_reason as RefusalReason, needs: row.needed },
          approval: approvalOf(row),
          reason: row.reason,
          details: row.details as Record<string, unknown>,
        }),
      );
      return { ...page, activity: with_activity ? await activityOf(ctx, filter) : null };
    },
  },

  'org.access_list': {
    async run(ctx, input) {
      const { cursor, limit, kind, caller_kind, caller_kinds, support_session_id, ...rest } = input;
      const { membership_id, login_id, agent_type, run_id, ...range } = rest;
      await mustBeThere(ctx, { support_session_id });
      let query = ctx.trx
        .selectFrom('access_log')
        .select(['id', 'at', 'kind', 'operation', 'record_kind', 'record_id', 'subject', 'account_id'])
        .select(['site', 'support_step', 'reason', 'duration_seconds', ...callerColumns])
        .where('org_id', '=', ctx.orgId)
        .where(inRange(range));
      if (kind !== undefined) query = query.where('kind', '=', kind);
      if (caller_kind !== undefined) query = query.where('caller_kind', '=', caller_kind);
      if (caller_kinds !== undefined) query = query.where('caller_kind', 'in', caller_kinds);
      // The log outlives the run and the login that it names, so none of these has to be there.
      const one = { membership_id, login_id, agent_type, run_id };
      for (const [column, value] of Object.entries(one)) {
        if (value !== undefined) query = query.where(column as keyof typeof one, '=', value);
      }
      if (support_session_id !== undefined) {
        query = query.where('support_session_id', '=', support_session_id);
      }
      const rows = await query
        .where(isAfter('at', 'id', readCursor(cursor)))
        .orderBy('at', 'desc')
        .orderBy('id', 'desc')
        .limit(limit + 1)
        .execute();
      const accountIds = [...new Set(rows.flatMap(({ account_id }) => account_id ?? []))];
      const accounts = new Map(
        accountIds.length === 0
          ? []
          : (
              await ctx.trx
                .selectFrom('accounts')
                .select(['id', 'handle'])
                .where('org_id', '=', ctx.orgId)
                .where('id', 'in', accountIds)
                .execute()
            ).map(({ id, handle }) => [id, handle] as const),
      );
      const callerOf = await showCallers(ctx, rows);
      const page = toPage(
        rows,
        limit,
        (row) => [row.at, row.id],
        (row) => ({
          id: row.id,
          at: row.at,
          kind: row.kind as ReadKind,
          operation: row.operation,
          caller: callerOf(row),
          record: row.record_kind === null ? null : { kind: row.record_kind, id: row.record_id },
          subject: row.subject,
          account:
            row.account_id === null
              ? null
              : { id: row.account_id, name: accounts.get(row.account_id) ?? null },
          site: row.site,
          support_step: row.support_step as 'started' | 'screen_opened' | 'writing_enabled' | 'ended' | null,
          reason: row.reason,
          duration_seconds: row.duration_seconds,
        }),
      );
      const withSessions =
        cursor === undefined &&
        (kind ?? 'support_session') === 'support_session' &&
        (caller_kind ?? 'support') === 'support' &&
        (caller_kinds ?? ['support']).includes('support') &&
        Object.values(one).every((value) => value === undefined);
      return {
        ...page,
        support_sessions: withSessions ? await sessionsOf(ctx, range, support_session_id) : [],
      };
    },
  },
});
