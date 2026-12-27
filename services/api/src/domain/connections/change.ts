/**
 * What a person does with a connection that is there: chapter 21 section 16, chapter 19 section 20.
 *
 *   askForCheck(ctx, id?)            `connection.check`
 *   changeConnection(ctx, row, ...)  `connection.update`
 *   pauseConnection, resumeConnection
 *   sayDisconnect, disconnect        `connection.disconnect`: what would happen, and the change
 */
import type { ConnectionState } from '@superseo/api-contract/manifest/machines/connection';
import { askSupport, refuse } from '@superseo/api-contract/ops';
import { ConnectorError, refusalOf } from '@superseo/connectors';
import { sql } from 'kysely';
import type { ReadContext, WriteContext } from '../../context.ts';
import { holdPeople } from '../outreach/index.ts';
import { deskOf } from '../release/desk.ts';
import { SecretDoesNotOpen } from '../secrets/envelope.ts';
import { adapters } from './adapters.ts';
import { platformApps } from './apps.ts';
import { grantedSchema } from './detail.ts';
import {
  type ConnectionRow,
  type ConnectionUse,
  findConnection,
  isInUse,
  providerName,
  servesProduct,
  usesOf,
} from './record.ts';
import { holdTasks, releaseTasks } from './waiting.ts';

/** What a person calls it. */
export const nameOf = ({ label, provider }: Pick<ConnectionRow, 'label' | 'provider'>): string =>
  label === '' ? providerName(provider) : label;

/** The key is that of the sweep, so a check that waits already is the same one. */
const queueCheck = (ctx: WriteContext, id: string) =>
  ctx.enqueue({
    kind: 'connection.health_check',
    payload: { connection_id: id },
    key: `connection.health_check:${id}`,
  });

const isOff = (row: ConnectionRow) =>
  refuse.paused(`SuperSEO has switched ${providerName(row.provider)} off at the moment. ${askSupport}`);

/** Why each state but the two in use is not checked, and what is done instead. */
const notChecked: Partial<Record<ConnectionState, readonly [text: string, operation?: string]>> = {
  connecting: ['Its first check runs when the connecting is finished.'],
  lost: ['The provider refuses its access until a person connects it again.', 'connection.reconnect'],
  paused: ['It is checked when it is resumed.', 'connection.resume'],
};

export async function askForCheck(ctx: WriteContext, id: string | undefined): Promise<ConnectionRow[]> {
  const apps = await platformApps(ctx, await adapters());
  let rows: ConnectionRow[];
  if (id === undefined) {
    const { productId } = ctx;
    const inUse = await ctx.trx
      .selectFrom('connections as c')
      .selectAll('c')
      .where('c.org_id', '=', ctx.orgId)
      .where('c.state', 'in', ['healthy', 'degraded'])
      .$if(productId !== null, (query) => query.where(servesProduct(productId ?? '')))
      .orderBy('c.created_at')
      .orderBy('c.id')
      .execute();
    rows = inUse.filter((row) => !apps.isOff(row.provider, row.host));
    const [first] = inUse;
    if (first === undefined) throw refuse.state('empty', 'No connection is in use.', 'connection.list');
    if (rows.length === 0) throw isOff(first);
  } else {
    const row = await findConnection(ctx, id);
    const why = notChecked[row.state as ConnectionState];
    if (why !== undefined) throw refuse.state(row.state, ...why);
    if (apps.isOff(row.provider, row.host)) throw isOff(row);
    rows = [row];
  }
  for (const row of rows) await queueCheck(ctx, row.id);
  const [first] = rows;
  if (first !== undefined) {
    const name = rows.length === 1 ? nameOf(first) : `${rows.length} connections`;
    ctx.record({ kind: 'connection', id: first.id, name });
  }
  ctx.audit({ details: { connections: rows.map((row) => row.id) } });
  return rows;
}

/** What is left out is no longer read, so nothing that is still collected from it may be left out. */
async function checkStillRead(
  ctx: WriteContext,
  row: ConnectionRow,
  dropped: readonly { readonly ref: string; readonly name: string }[],
): Promise<void> {
  if (dropped.length === 0) return;
  const numbers = await ctx.trx
    .selectFrom('metric_sources')
    .select('target')
    .where('org_id', '=', ctx.orgId)
    .where('connection_id', '=', row.id)
    .where('is_on', '=', true)
    .execute();
  const sources = await ctx.trx
    .selectFrom('product_sources')
    .select(['repository', 'store_item_id'])
    .where('org_id', '=', ctx.orgId)
    .where('connection_id', '=', row.id)
    .where('removed_at', 'is', null)
    .execute();
  const same = (held: string | null) => {
    const wanted = held?.toLowerCase();
    return dropped.find(({ ref, name }) => [ref.toLowerCase(), name.toLowerCase()].includes(wanted ?? ''));
  };
  for (const { target } of numbers) {
    const found = same(target);
    if (found === undefined) continue;
    throw refuse.state(
      'in use',
      `Numbers are collected from ${found.name}. Turn that off first.`,
      'metric.source_set',
    );
  }
  // A repository is named by itself, and a store page by the app it is of.
  for (const { repository, store_item_id } of sources) {
    const found = same(repository) ?? same(store_item_id);
    if (found === undefined) continue;
    throw refuse.state(
      'in use',
      `${found.name} is a source of a product. Remove it there first.`,
      'source.remove',
    );
  }
}

export async function changeConnection(
  ctx: WriteContext,
  row: ConnectionRow,
  input: { readonly label?: string | undefined; readonly read_refs?: readonly string[] | undefined },
): Promise<void> {
  if (input.label === undefined && input.read_refs === undefined) {
    throw refuse.invalid('label', 'Give a label, what is read, or both.');
  }
  const label = input.label ?? row.label;
  const refs = input.read_refs === undefined ? row.selected_resources : [...new Set(input.read_refs)].sort();
  if (input.read_refs !== undefined) {
    const granted = grantedSchema.parse(row.granted_resources);
    if (refs.some((ref) => !granted.some((resource) => resource.ref === ref))) {
      const names = granted.map(({ ref }) => ref).slice(0, 20);
      throw refuse.invalid(
        'read_refs',
        names.length === 0
          ? 'This connection has nothing to choose from.'
          : `Only what was granted can be read: ${names.join(', ')}${granted.length > names.length ? ' and more' : ''}. To grant more, a person connects it again.`,
      );
    }
    await checkStillRead(ctx, row, refs.length === 0 ? [] : granted.filter(({ ref }) => !refs.includes(ref)));
  }
  ctx.record({ kind: 'connection', id: row.id, name: nameOf({ ...row, label }) });
  const chosenAnew =
    refs.length !== row.selected_resources.length ||
    refs.some((ref) => !row.selected_resources.includes(ref));
  ctx.audit({ details: { label_changed: label !== row.label, read_changed: chosenAnew, read: refs.length } });
  if (label === row.label && !chosenAnew) return ctx.unchanged();
  await ctx.trx
    .updateTable('connections')
    .set({ label, selected_resources: refs })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', row.id)
    .execute();
  // What works is known of what is read, so it is looked at again.
  if (chosenAnew && isInUse(row)) await queueCheck(ctx, row.id);
}

export async function pauseConnection(ctx: WriteContext, row: ConnectionRow): Promise<void> {
  ctx.record({ kind: 'connection', id: row.id, name: nameOf(row) });
  if (row.state === 'paused') return ctx.unchanged();
  if (row.state === 'lost') {
    throw refuse.state(
      'lost',
      'Nothing goes through it until it is connected again.',
      'connection.reconnect',
    );
  }
  await ctx.transition({ table: 'connections', id: row.id, from: ['healthy', 'degraded'], to: 'paused' });
  await holdTasks(deskOf(ctx), row.id, 'paused');
}

/** What the check of a paused connection said, for the admin who wants it back. It stays paused. */
function staysPaused(error: ConnectorError): Error {
  if (['credential_refused', 'connection_lost', 'not_connected'].includes(error.kind)) {
    return refuse.state('paused', `Its check failed: ${error.message}`, 'connection.reconnect');
  }
  const refusal = refusalOf(error);
  return refusal === error
    ? refuse.limit(`Its check failed, and it stays paused: ${error.message}`)
    : refusal;
}

/**
 * The provider is asked inside the call: chapter 21 section 16 lets a connection go on when a check passes, by
 * the admin who resumes it and by no job. No row is locked while the provider answers.
 */
export async function resumeConnection(ctx: WriteContext, row: ConnectionRow): Promise<void> {
  ctx.record({ kind: 'connection', id: row.id, name: nameOf(row) });
  if (isInUse(row)) return ctx.unchanged();
  if (row.state !== 'paused') {
    throw refuse.state(row.state, 'Only a paused connection is resumed.', 'connection.reconnect');
  }
  const { host } = ctx.connectors;
  let look: Awaited<ReturnType<typeof host.look>>;
  try {
    look = await host.look(ctx.orgId, row.id);
  } catch (error) {
    if (error instanceof SecretDoesNotOpen) {
      throw refuse.state(
        'paused',
        'Its stored credential cannot be opened any more. Give it anew.',
        'connection.reconnect',
      );
    }
    throw error instanceof ConnectorError ? staysPaused(error) : error;
  }
  if (!look.ok) throw staysPaused(look.error);
  await host.settle(ctx.port, row.id, look);
  await releaseTasks(deskOf(ctx), row.id);
}

/** Refused while a sequence sends from its mailbox (21 sections 13 and 16). */
async function noSequenceRuns(ctx: ReadContext, row: ConnectionRow): Promise<void> {
  const running = await ctx.trx
    .selectFrom('sequences as s')
    .innerJoin('mailboxes as m', (join) =>
      join.onRef('m.org_id', '=', 's.org_id').onRef('m.id', '=', 's.mailbox_id'),
    )
    .select('s.name')
    .where('s.org_id', '=', ctx.orgId)
    .where('m.connection_id', '=', row.id)
    .where('s.state', '=', 'running')
    .orderBy('s.name')
    .executeTakeFirst();
  if (running === undefined) return;
  throw refuse.state(
    row.state,
    `The sequence "${running.name}" is running on its mailbox. Stop the sequence first.`,
    'outreach.sequence_pause',
  );
}

const nouns: Readonly<Record<ConnectionUse['what'], readonly [one: string, many: string]>> = {
  source: ['product source', 'product sources'],
  numbers: ['source of numbers', 'sources of numbers'],
  account: ['account', 'accounts'],
  mailbox: ['mailbox', 'mailboxes'],
};

/**
 * The apps whose adapters have an end that leaves the access itself in place. What a person grants to one Google
 * client is one grant for everything they connected through it, so ending it would end their other connections
 * too: the adapters stop the notices alone.
 */
const grantStays: ReadonlySet<string> = new Set(['google']);

/**
 * What the removal does at the provider. An installation of the platform's app is one for the account there,
 * whoever connected it, so it stays while another organization works through it. That is never said.
 */
async function endOf(ctx: ReadContext, row: ConnectionRow): Promise<'ends' | 'stops_notices' | 'stays'> {
  const adapter = (await adapters()).get(row.provider);
  if (row.state === 'connecting' || adapter?.revoke === undefined) return 'stays';
  if (adapter.app !== undefined && grantStays.has(adapter.app)) return 'stops_notices';
  if (adapter.connect.kind !== 'app_install' || row.external_id === null) return 'ends';
  const { rows } = await sql<{ connection_id: string }>`
    select connection_id from app.connections_by_external(${row.provider}, ${row.external_id})
    where connection_id <> ${row.id}`.execute(ctx.trx);
  return rows.length === 0 ? 'ends' : 'stays';
}

export async function sayDisconnect(ctx: ReadContext, row: ConnectionRow): Promise<{ what: string }> {
  await noSequenceRuns(ctx, row);
  const uses = (await usesOf(ctx, [row.id])).get(row.id) ?? [];
  const parts = Object.entries(nouns).flatMap(([what, [one, many]]) => {
    const count = uses.filter((use) => use.what === what).length;
    return count === 0 ? [] : [`${count} ${count === 1 ? one : many}`];
  });
  const waits = parts.length === 0 ? 'Nothing uses it.' : `What needs it waits: ${parts.join(', ')}.`;
  const name = providerName(row.provider);
  const isInstalled = (await adapters()).get(row.provider)?.connect.kind === 'app_install';
  let there = '';
  if (row.state !== 'connecting' && row.credential_kind !== 'none') {
    if ((await endOf(ctx, row)) !== 'ends')
      there = ` The access is not ended at ${name}: a person ends it there.`;
    else if (isInstalled) there = " SuperSEO's app is uninstalled there.";
    else there = ` The access is ended at ${name} too.`;
  }
  return {
    what: `${nameOf(row)} (${name}) is removed, and its stored credential is deleted for good.${there} ${waits}`,
  };
}

/** False: the access stays at the provider, which did not answer or has no way, or the credential does not open. */
async function endAtProvider(ctx: WriteContext, row: ConnectionRow): Promise<boolean> {
  const end = await endOf(ctx, row);
  if (end === 'stays') return false;
  try {
    const answered = await ctx.connectors.host.connect.revoke(ctx.orgId, row.id);
    return answered && end === 'ends';
  } catch (error) {
    // Such a connection is of no use to anyone, and has to be removable all the same.
    if (error instanceof SecretDoesNotOpen) return false;
    throw error;
  }
}

/** No sequence can start or be made on them until this transaction ends. */
async function lockMailboxes(ctx: WriteContext, row: ConnectionRow): Promise<string[]> {
  const mailboxes = await ctx.trx
    .selectFrom('mailboxes')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('connection_id', '=', row.id)
    .where('state', '<>', 'removed')
    .orderBy('id')
    .forUpdate()
    .execute();
  const ids = mailboxes.map(({ id }) => id);
  if (ids.length > 0) {
    await ctx.trx
      .selectFrom('sequences')
      .select('id')
      .where('org_id', '=', ctx.orgId)
      .where('mailbox_id', 'in', ids)
      .orderBy('id')
      .forUpdate()
      .execute();
  }
  return ids;
}

export interface Disconnected {
  readonly credentials_deleted: number;
  readonly ended_at_provider: boolean;
  readonly stopped: readonly ConnectionUse[];
}

/**
 * The provider cannot take its part back, so it is asked last: every refusal and every other change comes before,
 * and what could refuse the removal is locked until it is done. The row of the connection and its credentials are
 * not locked, because the host reads and renews them in transactions of its own while it ends the access.
 */
export async function disconnect(ctx: WriteContext, row: ConnectionRow): Promise<Disconnected> {
  const { orgId, connectors } = ctx;
  const desk = deskOf(ctx);
  const mailboxes = await lockMailboxes(ctx, row);
  await noSequenceRuns(ctx, row);
  const stopped = (await usesOf(ctx, [row.id])).get(row.id) ?? [];
  const held = await connectors.host.credentials(ctx.port, row.id);
  for (const id of mailboxes) {
    // They keep their place in their sequences, as for every mailbox that stops (21 section 13).
    await holdPeople(desk, id, 'mailbox_stopped');
    await ctx.transition({ table: 'mailboxes', id, to: 'removed' });
  }
  const tasks_held = await holdTasks(desk, row.id, 'removed');
  // Nobody can connect this one again, so nobody is asked to any more.
  const asked = await ctx.trx
    .selectFrom('tasks')
    .select('id')
    .where('org_id', '=', orgId)
    .where('record_kind', '=', 'connection')
    .where('record_id', '=', row.id)
    .where('state', 'in', ['scheduled', 'preparing', 'needs_person', 'held'])
    .execute();
  for (const { id } of asked) {
    await ctx.transition({
      table: 'tasks',
      id,
      to: 'cancelled',
      as: 'task.cancel',
      set: { cancel_reason: 'The connection was removed' },
    });
  }
  // A provider that says no does not keep the connection alive.
  const ended_at_provider = await endAtProvider(ctx, row);
  await connectors.host.connect.remove(ctx.port, row.id);
  ctx.record({ kind: 'connection', id: row.id, name: nameOf(row) });
  ctx.audit({
    details: {
      provider: row.provider,
      credentials_deleted: held.length,
      ended_at_provider,
      mailboxes: mailboxes.length,
      tasks_held,
      tasks_cancelled: asked.length,
    },
  });
  const { productId } = ctx;
  return {
    credentials_deleted: held.length,
    ended_at_provider,
    stopped: stopped.filter(
      ({ product_id }) => productId === null || product_id === null || product_id === productId,
    ),
  };
}
