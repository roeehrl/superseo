/**
 * Deleting a class of an organization's data, and the organization itself. Chapter 02 section 5, chapter 19
 * section 24, chapter 24 sections 7 and 15, D33.
 *
 * An owner approves the organization, what is deleted and the counts. The yes queues `data.delete`, whose work
 * is `carryOutDeletion`. What a class holds is one list in the database, `app.data_parts`, which the counts,
 * the files and the deletion all read.
 */
import { refuse } from '@superseo/api-contract/ops';
import {
  type DataClass,
  dataClasses,
  dataDeletionSchema,
  organizationDeletionSchema,
} from '@superseo/api-contract/ops/main/org';
import type { BrowserPort, FileStore, JobPort, PortCall } from '@superseo/api-contract/ports';
import type { Clock, IdSource } from '@superseo/api-contract/primitives';
import type { Database, Trx } from '@superseo/db';
import { sql } from 'kysely';
import type { z } from 'zod';
import type { ReadContext, WriteContext } from '../../context.ts';
import { removeOrganizationFiles } from '../../files/index.ts';
import { jobCall } from '../../hub/write.ts';
import { tellRunner } from '../browser/door.ts';
import type { RunnerMessage } from '../browser/protocol.ts';
import { billingStateSchema, isPaid } from '../controls/billing-shapes.ts';

export type DataDeletion = z.output<typeof dataDeletionSchema>;
export type OrganizationDeletion = z.output<typeof organizationDeletionSchema>;
export type DeletionCount = DataDeletion['counts'][number];

/** How much there is now of a class, or of the whole organization. Its caller is in that organization. */
export async function countData(trx: Trx, of: DataClass | 'organization'): Promise<DeletionCount[]> {
  const { rows } = await sql<{ kind: string; row_count: string; size_bytes: string | null }>`
    select kind, row_count, size_bytes from app.count_data(${of})`.execute(trx);
  return rows.map(({ kind, row_count, size_bytes }) => ({
    kind,
    row_count: Number(row_count),
    size_bytes: size_bytes === null ? null : Number(size_bytes),
  }));
}

async function nameOf(ctx: ReadContext): Promise<string> {
  const { name } = await ctx.trx
    .selectFrom('organizations')
    .select('name')
    .where('id', '=', ctx.orgId)
    .executeTakeFirstOrThrow();
  return name;
}

/** Mail that is still going out would write to people whose rows are gone, and read answers that are gone. */
export async function checkNothingRuns(ctx: ReadContext, data_class: DataClass): Promise<void> {
  if (data_class !== 'leads' && data_class !== 'mail') return;
  const running = await ctx.trx
    .selectFrom('sequences')
    .select('name')
    .where('org_id', '=', ctx.orgId)
    .where('state', '=', 'running')
    .orderBy('created_at')
    .executeTakeFirst();
  if (running !== undefined) {
    throw refuse.state(
      'in use',
      `The sequence "${running.name}" is running and writes to these leads. Pause or stop it first.`,
      'outreach.sequence_pause',
    );
  }
}

export async function dataDeletionOf(ctx: ReadContext, data_class: DataClass): Promise<DataDeletion> {
  await checkNothingRuns(ctx, data_class);
  const counts = await countData(ctx.trx, data_class);
  if (counts.every(({ row_count }) => row_count === 0)) {
    throw refuse.state('empty', 'There is nothing of this class to delete.', 'org.export_list');
  }
  const what = dataClasses.find(({ key }) => key === data_class)?.name ?? data_class;
  return {
    deletes: 'data_class',
    org_id: ctx.orgId,
    organization: await nameOf(ctx),
    data_class,
    what,
    counts,
  };
}

export async function organizationDeletionOf(ctx: ReadContext): Promise<OrganizationDeletion> {
  const { name, billing_state } = await ctx.trx
    .selectFrom('organizations')
    .select(['name', 'billing_state'])
    .where('id', '=', ctx.orgId)
    .executeTakeFirstOrThrow();
  const paid = isPaid(billingStateSchema.nullable().parse(billing_state));
  return {
    deletes: 'organization',
    org_id: ctx.orgId,
    organization: name,
    what: `The organization with everything it holds: every row and every file${
      paid ? '. Its paid plan ends at once, without a refund.' : ''
    }`,
    counts: await countData(ctx.trx, 'organization'),
  };
}

/** After the yes. `customer.delete` queues the same with the id of its own request. */
export async function queueDeletion(
  ctx: WriteContext,
  org: { id: string; name: string },
  approval_id: string,
) {
  ctx.record({ kind: 'organization', id: org.id, name: org.name });
  await ctx.enqueue({
    kind: 'data.delete',
    payload: { org_id: org.id, approval_id },
    key: `data.delete:${approval_id}`,
  });
}

export interface DeletionParts {
  /** As the role of the main app. */
  readonly database: Database;
  /** As the role of the admin app, for the requests of `customer.delete`. */
  readonly admin: Database;
  /** As `superseo_system`, the only one that may call the functions that delete. */
  readonly system: Database;
  readonly files: FileStore;
  /** The way to the runners, for what lies on a machine of the organization. */
  readonly browser: BrowserPort<Trx>;
  readonly jobs: JobPort<Trx>;
  readonly ids: IdSource;
  readonly clock: Clock;
  /** Aborted when the worker has to stop. The job then runs again from its beginning. */
  readonly signal?: AbortSignal;
}

export interface CarriedOut {
  /** `gone`: there is no approved request, because a run before deleted the organization with it. */
  readonly deleted: 'data_class' | 'organization' | 'gone';
  readonly rows: number;
  readonly files: number;
  /** What the runners have removed from their machines. */
  readonly on_runners: number;
  /**
   * What lies on a machine that was not reached. With a class of data its rows stay as a mark, and the runner
   * removes it when it is back. With the organization the runner is gone too: nothing lets it in again, and the
   * machine is the customer's own.
   */
  readonly not_reached: number;
}

type Asked =
  | { readonly of: 'organization'; readonly operation: 'org.delete' | 'customer.delete' }
  | { readonly of: DataClass; readonly requested_at: Date };

async function approved(parts: DeletionParts, orgId: string, approvalId: string): Promise<Asked | null> {
  const own = await parts.database.transaction({ kind: 'job', app: 'app', orgId }, (trx) =>
    trx
      .selectFrom('approvals')
      .select(['operation', 'payload', 'created_at'])
      .where('org_id', '=', orgId)
      .where('id', '=', approvalId)
      .where('operation', 'in', ['org.delete', 'org.data_delete'])
      .where('used_at', 'is not', null)
      .executeTakeFirst(),
  );
  if (own?.operation === 'org.delete') {
    const { org_id } = organizationDeletionSchema.parse(own.payload);
    if (org_id !== orgId) throw new Error('The approved deletion names another organization');
    return { of: 'organization', operation: 'org.delete' };
  }
  if (own !== undefined) {
    const payload = dataDeletionSchema.parse(own.payload);
    if (payload.org_id !== orgId) throw new Error('The approved deletion names another organization');
    return { of: payload.data_class, requested_at: own.created_at };
  }
  const platform = await parts.admin.transaction({ kind: 'job', app: 'admin' }, (trx) =>
    trx
      .selectFrom('platform_approvals')
      .select('id')
      .where('id', '=', approvalId)
      .where('org_id', '=', orgId)
      .where('operation', '=', 'customer.delete')
      .where('used_at', 'is not', null)
      .executeTakeFirst(),
  );
  return platform === undefined ? null : { of: 'organization', operation: 'customer.delete' };
}

interface OnRunner {
  readonly runner_id: string;
  readonly message: RunnerMessage;
}

/** The films that go with the class, or with the organization, and there the profiles and the vault too. */
async function onRunners(parts: DeletionParts, orgId: string, madeUntil: Date | null): Promise<OnRunner[]> {
  return parts.database.transaction({ kind: 'job', app: 'app', orgId }, async (trx) => {
    let films = trx
      .selectFrom('recordings')
      .select(['id', 'runner_id'])
      .where('org_id', '=', orgId)
      .where('place', '=', 'runner')
      .orderBy('runner_id')
      .orderBy('id');
    films =
      madeUntil === null
        ? films.where('state', '<>', 'deleted')
        : films.where('state', 'in', ['stored', 'lost']).where('created_at', '<=', madeUntil);
    const found: OnRunner[] = [];
    const add = (
      rows: { id: string; runner_id: string | null }[],
      message: (id: string) => RunnerMessage,
    ) => {
      for (const { id, runner_id } of rows) {
        if (runner_id !== null) found.push({ runner_id, message: message(id) });
      }
    };
    add(await films.execute(), (recording_id) => ({ kind: 'recording_delete', recording_id }));
    if (madeUntil !== null) return found;
    const heldIn = (table: 'browser_profiles' | 'vault_entries') =>
      trx
        .selectFrom(table)
        .select(['id', 'runner_id'])
        .where('org_id', '=', orgId)
        .where('runner_id', 'is not', null)
        .orderBy('id')
        .execute();
    add(await heldIn('browser_profiles'), (profile_id) => ({ kind: 'profile_reset', profile_id }));
    add(await heldIn('vault_entries'), (vault_entry_id) => ({ kind: 'vault_remove', vault_entry_id }));
    return found;
  });
}

/** Has it removed on the machines too. One that does not answer is not asked again for each thing it has. */
async function removeOnRunners(parts: DeletionParts, orgId: string, held: readonly OnRunner[]) {
  const { database, browser, jobs, ids, clock } = parts;
  const away = new Set<string>();
  let removed = 0;
  for (const { runner_id, message } of held) {
    parts.signal?.throwIfAborted();
    if (away.has(runner_id)) continue;
    const isDone = await database.transaction({ kind: 'job', app: 'app', orgId }, (trx) => {
      const port: PortCall<Trx> = jobCall({ trx, jobKind: 'data.delete', orgId, clock, ids, jobs });
      // The two fields that it reads of the context of a handler, which a job has not.
      return tellRunner(
        { browser, port } as Pick<WriteContext, 'browser' | 'port'> as WriteContext,
        runner_id,
        message,
      );
    });
    if (isDone) removed += 1;
    else away.add(runner_id);
  }
  return { on_runners: removed, not_reached: held.length - removed };
}

/**
 * The work of `data.delete`. The files go first and the rows after them, so a run that stops in between is
 * done again by the next one: the rows still say which files there are, and removing one twice is no fault. What
 * lies on a runner goes first of all, because only its rows say on which.
 * Of a class, what was there when the deletion was asked for goes: that is what the owner was shown.
 */
export async function carryOutDeletion(
  parts: DeletionParts,
  job: { readonly org_id: string; readonly approval_id: string },
): Promise<CarriedOut> {
  const { org_id, approval_id } = job;
  const asSystem = <Result>(work: (trx: Trx) => Promise<Result>) =>
    parts.system.transaction({ kind: 'job', app: 'app' }, work);
  const asked = await approved(parts, org_id, approval_id);
  if (asked === null) return { deleted: 'gone', rows: 0, files: 0, on_runners: 0, not_reached: 0 };

  if (asked.of === 'organization') {
    const machines = await removeOnRunners(parts, org_id, await onRunners(parts, org_id, null));
    let files = await removeOrganizationFiles(parts.files, org_id);
    parts.signal?.throwIfAborted();
    const found = await asSystem((trx) =>
      sql<{ deleted: boolean }>`
        select app.delete_organization(${org_id}, ${asked.operation}, ${approval_id}) as deleted`.execute(
        trx,
      ),
    );
    // What a run that was still working has stored in the meantime.
    files += await removeOrganizationFiles(parts.files, org_id);
    return { deleted: 'organization', rows: found.rows[0]?.deleted === true ? 1 : 0, files, ...machines };
  }

  const { of, requested_at } = asked;
  const held = of === 'recordings' ? await onRunners(parts, org_id, requested_at) : [];
  const machines = await removeOnRunners(parts, org_id, held);
  const keys = await asSystem((trx) =>
    sql<{ key: string }>`select key from app.data_file_keys(${org_id}, ${of}, ${requested_at}) key`.execute(
      trx,
    ),
  );
  for (const { key } of keys.rows) {
    parts.signal?.throwIfAborted();
    await parts.files.remove(key);
  }
  const { rows } = await asSystem((trx) =>
    sql<{ row_count: string }>`
      select row_count from app.delete_data(${org_id}, ${of}, ${requested_at})`.execute(trx),
  );
  return {
    deleted: 'data_class',
    rows: rows.reduce((sum, { row_count }) => sum + Number(row_count), 0),
    files: keys.rows.length,
    ...machines,
  };
}
