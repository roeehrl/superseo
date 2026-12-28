/**
 * The job `decision.default`: takes the default of one decision whose time passed with no answer.
 * Chapter 21 section 26 and chapter 28 section 4.
 *
 *   const defaults = createDefaults({ database, clock, ids, jobs, machines, pipeline, hard });
 *   await defaults.take({ org_id, record_kind, record_id });
 *
 * What a person decides by an operation is decided here by the same operation, called as the job, and the
 * engine marks the record, writes `decision.defaulted` and names the platform in the audit log.
 */

import type { MachinePort, PortCall } from '@superseo/api-contract/ports';
import type { MainOperationName } from '@superseo/api-contract/registry';
import { json, type Trx } from '@superseo/db';
import { sql } from 'kysely';
import type { Pipeline } from '../../pipeline/run.ts';
import { asJob, auditDecision, type JobParts } from './call.ts';
import {
  type CampaignPlace,
  type DecisionConditions,
  decisionConditions,
  releasedBefore,
} from './conditions.ts';
import {
  type DecisionKind,
  decisionName,
  decisionRecords,
  isDecisionKind,
  waitHoursOf,
} from './decision-records.ts';
import { decisionsPaused, type HardAgents } from './guards.ts';
import { type InOrg, inOrgOf } from './in-org.ts';
import { defaultJob, kindOf } from './registry.ts';
import type { Values } from './side-fields.ts';

/** The payload of the job. */
export interface DefaultToTake {
  readonly org_id: string;
  readonly record_kind: string;
  readonly record_id: string;
}

export type DefaultOutcome =
  /** The platform took its own recommended option. */
  | 'taken'
  /** A person answered first, or the record is gone. */
  | 'answered'
  /** Its time has not passed: the wait was set anew. */
  | 'not_due'
  /** The agents or the product are paused. The sweep queues it again until the pause ends. */
  | 'paused'
  /** What it rests on could not be read. Nothing is decided, and the next sweep queues it again. */
  | 'cannot_check'
  /** It is never decided by default, or what it rested on no longer holds. It waits for a person. */
  | 'waits';

type ByOperation = 'plan_item' | 'campaign' | 'revision' | 'org_lesson';

export interface DefaultsParts extends JobParts {
  readonly machines: MachinePort<Trx>;
  readonly pipeline: Pick<Pipeline, 'call'>;
  /** With AGENTS=off nothing is decided for a person, in any organization. */
  readonly hard: HardAgents;
  readonly conditions?: DecisionConditions;
  /** The input of the operation that accepts a record, where it is not `{ id }`. */
  readonly inputs?: Partial<Record<ByOperation, (id: string) => Record<string, unknown>>>;
}

interface OpenQuestion {
  readonly id: string;
  readonly answer_by?: string | null;
  readonly default_action?: string | null;
  readonly defaulted_at?: string | null;
  readonly answered_at?: string | null;
}

const inputOf = (id: string) => ({ id });

export function createDefaults(parts: DefaultsParts) {
  const { machines, pipeline, hard, conditions = decisionConditions, inputs = {} } = parts;
  const inOrg = <Result>(orgId: string, work: (call: PortCall<Trx>) => Promise<Result>) =>
    asJob(parts, { server: 'main', orgId, jobKind: defaultJob }, work);

  async function lock(call: PortCall<Trx>, kind: DecisionKind, id: string): Promise<Values | undefined> {
    const { rows } = await sql<Record<string, unknown>>`
      select * from ${sql.table(decisionRecords[kind].table)} where org_id = ${call.orgId} and id = ${id} for update`.execute(
      call.trx,
    );
    return rows[0];
  }

  /** Whether what the default rests on holds now, for a record that is not told to wait. */
  async function holds(at: InOrg, kind: DecisionKind, row: Values): Promise<boolean> {
    try {
      return await read(at, kind, row);
    } catch (cause) {
      throw new CannotCheckError(`What the default of ${kind} rests on could not be read`, { cause });
    }
  }

  function read(at: InOrg, kind: DecisionKind, row: Values): Promise<boolean> {
    const product_id = String(row.product_id);
    switch (kind) {
      case 'plan_item':
        return conditions.planItem(at, row as never);
      case 'campaign':
        return conditions.campaign(at, {
          id: String(row.id),
          product_id,
          audience_id: String(row.audience_id),
          venues: row.venues as CampaignPlace[],
        });
      case 'audience':
        return conditions.campaign(at, { product_id, audience_id: null, venues: [] });
      case 'revision':
        return conditions.revision(at, row as never);
      case 'prompt_set':
        return conditions.promptSet(at, row as never);
      case 'org_lesson':
        return Promise.resolve(row.rests_on_outside_text === false);
      case 'product_profile':
        return Promise.resolve(true);
    }
  }

  async function check(call: PortCall<Trx>, kind: DecisionKind, row: Values | undefined) {
    const record = decisionRecords[kind];
    if (row === undefined || row.state !== record.waitsIn) return 'answered' as const;
    if (row.default_action === 'wait' || row.default_action === null) return 'waits' as const;
    const answerBy = row.answer_by as Date | null;
    if (answerBy === null || answerBy > call.clock.now()) return 'not_due' as const;
    if (await decisionsPaused(call, (row.product_id as string | null) ?? null, hard))
      return 'paused' as const;
    if (await holds(inOrgOf(call), kind, row)) return 'go' as const;
    await keepWaiting(inOrgOf(call), kind, String(row.id));
    return 'waits' as const;
  }

  async function keepWaiting(at: InOrg, kind: DecisionKind, id: string): Promise<void> {
    const { table, waitsIn } = decisionRecords[kind];
    await sql`update ${sql.table(table)} set default_action = 'wait' where org_id = ${at.orgId} and id = ${id} and state = ${waitsIn}`.execute(
      at.trx,
    );
  }

  /** Through the operation of a person. A person who answers in the same minute wins: the lock decides. */
  async function byOperation(orgId: string, kind: ByOperation, id: string): Promise<DefaultOutcome> {
    const found = await inOrg(orgId, async (call) => check(call, kind, await lock(call, kind, id)));
    if (found !== 'go') return found;
    const operation: MainOperationName = decisionRecords[kind].decidedBy;
    const answer = await pipeline.call({
      operation,
      input: (inputs[kind] ?? inputOf)(id),
      caller: { kind: 'job', server: 'main', channel: null, orgId, jobKind: defaultJob },
      confirm: true,
    });
    if (answer.status === 'ok') return 'taken';
    if (answer.status !== 'refused') throw new Error(`${operation} did not decide ${kind} ${id} by default`);
    const { reason } = answer.refusal;
    if (reason === 'state' || reason === 'not_found') return 'answered';
    if (reason === 'switch') {
      // No pause is on where a lesson waits for its grader: what it rests on is not known yet.
      return inOrg(orgId, async (call) =>
        (await check(call, kind, await lock(call, kind, id))) === 'go' ? 'cannot_check' : 'paused',
      );
    }
    if (!['guardrail', 'budget', 'limit', 'expired', 'never'].includes(reason)) {
      throw new Error(`${operation} refused the default of ${kind} ${id}: ${reason}`);
    }
    // Such as a lesson that conflicts with a locked layer: a person has to look at it.
    await inOrg(orgId, (call) => keepWaiting(inOrgOf(call), kind, id));
    return 'waits';
  }

  async function mark(
    call: PortCall<Trx>,
    kind: DecisionKind,
    row: Values,
    extra: Values = {},
  ): Promise<void> {
    const { table } = decisionRecords[kind];
    const record = { kind: table === 'product_profile' ? table : kindOf(table), id: String(row.id) };
    const productId = (row.product_id as string | null) ?? null;
    const state = decisionRecords[kind].becomes;
    await call.emit({
      name: 'decision.defaulted',
      record,
      product_id: productId,
      state_before: state === null ? null : String(row.state),
      state_after: state,
      params: { default_action: row.default_action, answer_by: row.answer_by, ...extra },
    });
    await auditDecision(call, {
      record,
      name: decisionName(table, row),
      productId,
      details: {
        by_default: true,
        default_action: row.default_action,
        answer_by: row.answer_by,
        default_wait_hours: await waitHoursOf(call, table, record.kind, row),
        ...extra,
      },
    });
  }

  /** An audience that a waiting campaign names is confirmed with that campaign, and not by itself. */
  const audience = (orgId: string, id: string) =>
    inOrg(orgId, async (call): Promise<DefaultOutcome> => {
      const row = await lock(call, 'audience', id);
      const found = await check(call, 'audience', row);
      if (found !== 'go' || row === undefined) return found === 'go' ? 'answered' : found;
      const campaign = await call.trx
        .selectFrom('campaigns')
        .select('id')
        .where('org_id', '=', orgId)
        .where('audience_id', '=', id)
        .where('state', '=', 'proposed')
        .limit(1)
        .executeTakeFirst();
      if (campaign !== undefined) return 'waits';
      const now = call.clock.now();
      await call.trx
        .updateTable('audiences')
        .set({ state: 'confirmed', confirmed_at: now, defaulted_at: now })
        .where('org_id', '=', orgId)
        .where('id', '=', id)
        .execute();
      await mark(call, 'audience', row);
      return 'taken';
    });

  /** The version is released under the approval of the one before it, and its own request closes. */
  const promptSet = (orgId: string, id: string) =>
    inOrg(orgId, async (call): Promise<DefaultOutcome> => {
      const row = await lock(call, 'prompt_set', id);
      const found = await check(call, 'prompt_set', row);
      if (found !== 'go' || row === undefined) return found === 'go' ? 'answered' : found;
      const before = await releasedBefore(inOrgOf(call), row as never);
      if (before === null) return 'waits';
      const requests = await call.trx
        .selectFrom('approvals')
        .select('id')
        .where('org_id', '=', orgId)
        .where('state', '=', 'pending')
        .where((eb) =>
          eb.or([
            eb.and([eb('record_kind', '=', 'prompt_set'), eb('record_id', '=', id)]),
            eb('id', '=', (row.approval_id as string | null) ?? null),
          ]),
        )
        .execute();
      for (const request of requests) {
        await machines.transition(call, {
          table: 'approvals',
          id: request.id,
          to: 'cancelled',
          as: 'approval.cancel',
          set: { cancel_reason: 'decided by default' },
        });
      }
      if (before.approval_id !== null && typeof row.ends_on === 'string') {
        await call.trx
          .updateTable('approvals')
          .set({ use_by: new Date(`${row.ends_on}T23:59:59.999Z`) })
          .where('org_id', '=', orgId)
          .where('id', '=', before.approval_id)
          .where('use_by', '<', new Date(`${row.ends_on}T23:59:59.999Z`))
          .execute();
      }
      await machines.transition(call, {
        table: 'prompt_sets',
        id,
        to: 'released',
        set: { approval_id: before.approval_id },
      });
      return 'taken';
    });

  /** Each open question whose time passed. It stays open, and drafts are written without its claim. */
  const questions = (orgId: string, id: string) =>
    inOrg(orgId, async (call): Promise<DefaultOutcome> => {
      const row = await lock(call, 'product_profile', id);
      if (row === undefined) return 'answered';
      if (await decisionsPaused(call, String(row.product_id), hard)) return 'paused';
      const now = call.clock.now();
      const open = (question: OpenQuestion) =>
        question.default_action === 'write_without' &&
        (question.defaulted_at ?? null) === null &&
        (question.answered_at ?? null) === null &&
        typeof question.answer_by === 'string';
      const due = (question: OpenQuestion) => open(question) && new Date(question.answer_by ?? 0) <= now;
      const all = row.questions as OpenQuestion[];
      const taken = all.filter(due);
      if (taken.length === 0) return all.some(open) ? 'not_due' : 'answered';
      await call.trx
        .updateTable('product_profile')
        .set({
          questions: json(
            all.map((question) =>
              due(question) ? { ...question, defaulted_at: now.toISOString() } : question,
            ),
          ) as never,
        })
        .where('org_id', '=', orgId)
        .where('id', '=', id)
        .execute();
      for (const { id: question_id, answer_by } of taken) {
        const asked = {
          ...row,
          default_action: 'write_without',
          answer_by: new Date(answer_by ?? 0),
          created_at: new Date(
            (all.find((one) => one.id === question_id) as { asked_at?: string }).asked_at ?? 0,
          ),
        };
        await mark(call, 'product_profile', asked, { question_id });
      }
      return 'taken';
    });

  return {
    async take({ org_id, record_kind, record_id }: DefaultToTake): Promise<DefaultOutcome> {
      if (!isDecisionKind(record_kind)) throw new Error(`${record_kind} is not decided by default`);
      try {
        switch (record_kind) {
          case 'audience':
            return await audience(org_id, record_id);
          case 'prompt_set':
            return await promptSet(org_id, record_id);
          case 'product_profile':
            return await questions(org_id, record_id);
          default:
            return await byOperation(org_id, record_kind, record_id);
        }
      } catch (error) {
        if (error instanceof CannotCheckError) return 'cannot_check';
        throw error;
      }
    },
  };
}
export type Defaults = ReturnType<typeof createDefaults>;

/** Thrown where a budget or a connection could not be read. */
export class CannotCheckError extends Error {}
