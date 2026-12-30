/**
 * Connecting and connecting again. The provider's part is asked first and stores nothing. What it gave is
 * stored in the transaction of the person, and a wrong key is refused at once and never kept.
 *
 *   openConnection(ctx, input)          `connection.connect`
 *   renewConnection(ctx, row, input)    `connection.reconnect`
 *   storeConnection(parts, made, about) stores what the provider gave, and what follows it: the mailbox of a mail
 *                                       connection, what an earlier connection to the same account served, and
 *                                       the end of the task that asked for the repair. The return address of a
 *                                       consent calls it too (`plugin.ts`)
 *   refusalOfConnecting(error)          what a person is told when the provider or the host said no
 */
import { isProviderKey, type ProviderKey, provider } from '@superseo/api-contract/manifest/providers';
import { askSupport, refuse } from '@superseo/api-contract/ops';
import type { MachinePort, PortCall } from '@superseo/api-contract/ports';
import { type Connector, ConnectorError, type ConnectorHost, refusalOf } from '@superseo/connectors';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import type { WriteContext } from '../../context.ts';
import { checkRoom } from '../controls/limits.ts';
import { plainHandle } from '../placements/change-account.ts';
import { actOf } from '../release/desk.ts';
import { adapters } from './adapters.ts';
import { platformApps } from './apps.ts';
import { unavailable } from './catalog.ts';
import type { ConnectionRow } from './record.ts';
import { releaseTasks } from './waiting.ts';

type Finished = Awaited<ReturnType<ConnectorHost['connect']['accept']>>;

export type Values = Readonly<Record<string, string>>;

export interface Opened {
  readonly id: string;
  readonly consent: { readonly url: string; readonly expires_at: Date } | null;
}

/** The words of a provider about a credential that was only tried belong to that field. */
export function refusalOfConnecting(error: unknown): unknown {
  if (!(error instanceof ConnectorError)) return error;
  switch (error.kind) {
    case 'credential_refused':
    case 'forbidden':
    case 'read_only':
      return refuse.invalid('values', `The provider did not take it, and nothing was kept. ${error.message}`);
    case 'invalid':
      return refuse.invalid('values', error.message);
    case 'already_connected':
      return refuse.state('connected', error.message, 'connection.list');
    case 'not_connected':
    case 'app_refused':
    case 'connector_off':
      return refuse.paused(`${error.message}. ${askSupport}`);
    case 'unexpected_answer':
    case 'unknown_outcome':
      return refuse.limit(
        `The provider answered in a way that cannot be read (${error.message}). Try again later.`,
      );
    default:
      return refusalOf(error);
  }
}

async function asking<Result>(work: () => Promise<Result>): Promise<Result> {
  try {
    return await work();
  } catch (error) {
    throw refusalOfConnecting(error);
  }
}

/** The adapter, when the provider can be connected now. */
async function adapterFor(ctx: WriteContext, key: ProviderKey): Promise<Connector> {
  const known = await adapters();
  const adapter = known.get(key);
  const why = unavailable(key, known, await platformApps(ctx, known));
  if (adapter === undefined || why !== null) throw refuse.paused(why ?? askSupport);
  return adapter;
}

const acceptsValues = ({ connect }: Connector): boolean =>
  connect.kind === 'key' ||
  (connect.kind === 'oauth' && connect.accept !== undefined && connect.fields !== undefined);

const hasTypedValues = (values: Values | undefined): boolean =>
  values !== undefined && Object.values(values).some((value) => value.trim() !== '');

/** What was typed fits what the provider asks for. No message repeats a value. */
function checkValues(connector: Connector, name: string, values: Values | undefined): Values {
  const { connect } = connector;
  if (connect.kind !== 'key') {
    if (values === undefined || Object.keys(values).length === 0) return {};
    if (!acceptsValues(connector)) {
      throw refuse.invalid('values', `${name} takes no typed credential: leave \`values\` out.`);
    }
    if (!hasTypedValues(values)) return {};
    const fields = connect.kind === 'none' ? [] : (connect.fields ?? []);
    const unknown = Object.keys(values).find((key) => !fields.some((field) => field.name === key));
    if (unknown !== undefined) {
      const names = fields.map((field) => field.name).join(', ');
      throw refuse.invalid('values', `${name} takes these values: ${names}.`);
    }
    return values;
  }
  const given = values ?? {};
  const unknown = Object.keys(given).find((key) => !connect.fields.some((field) => field.name === key));
  const names = connect.fields.map((field) => field.name).join(', ');
  if (unknown !== undefined) throw refuse.invalid('values', `${name} takes these values: ${names}.`);
  const missing = connect.fields.find((field) => field.required && (given[field.name] ?? '').trim() === '');
  if (missing !== undefined) throw refuse.invalid('values', `${missing.label} (${missing.name}) is missing.`);
  return given;
}

function checkWrite(key: ProviderKey, canWrite: boolean): void {
  if (canWrite && provider(key).writes.length === 0) {
    throw refuse.invalid('can_write', `Nothing is written at ${provider(key).name}: it is read only.`);
  }
}

const hasConsent = ({ connect }: Connector): boolean =>
  connect.kind === 'oauth' || connect.kind === 'app_install';

export async function openConnection(
  ctx: WriteContext,
  input: {
    readonly provider: ProviderKey;
    readonly label?: string | undefined;
    readonly owner_id?: string | undefined;
    readonly host?: string | undefined;
    readonly can_write: boolean;
    readonly values?: Values | undefined;
  },
): Promise<Opened> {
  const { provider: key, can_write } = input;
  const { name, connection_kind } = provider(key);
  if (connection_kind === null) {
    throw refuse.invalid('provider', `${name} is not connected. connection.catalog lists what can be.`);
  }
  checkWrite(key, can_write);
  const adapter = await adapterFor(ctx, key);
  const values = checkValues(adapter, name, input.values);
  const server = adapter.readHost === undefined ? null : adapter.readHost(input.host ?? '');
  if (adapter.readHost === undefined ? input.host !== undefined : server === null) {
    throw refuse.invalid(
      'host',
      adapter.readHost === undefined
        ? `${name} has one address: leave \`host\` out.`
        : key === 'chrome_web_store'
          ? 'Give your Chrome Web Store publisher ID and item ID (<publisher-id>/<item-id>), or paste the extension URL from the Developer Dashboard.'
          : `Give the address of the server of ${name}, such as social.example.`,
    );
  }
  if (input.owner_id !== undefined) {
    const owner = await ctx.trx
      .selectFrom('memberships')
      .select('id')
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', input.owner_id)
      .where('state', '=', 'active')
      .executeTakeFirst();
    if (owner === undefined) throw refuse.notFound('member');
  }

  const { connect } = ctx.connectors.host;
  const about = {
    ...(input.label === undefined ? {} : { label: input.label }),
    ...(input.owner_id === undefined ? {} : { owner_id: input.owner_id }),
  };
  const at = { provider: key, can_write, ...(server === null ? {} : { host: server }) };
  if (hasConsent(adapter) && !(acceptsValues(adapter) && hasTypedValues(values))) {
    const redirect_uri = ctx.connectors.returnAddress(key);
    const prepared = await asking(() => connect.prepare(ctx.orgId, { ...at, redirect_uri }));
    const { connection_id, url, expires_at } = await connect.begin(ctx.port, prepared, about);
    return { id: connection_id, consent: { url, expires_at } };
  }
  const made = await asking(() => connect.accept(ctx.orgId, { ...at, values }));
  return { id: await storeConnection(ctx, connect, made, about), consent: null };
}

/** `row` was read with no lock: the host works in transactions of its own while the provider answers. */
export async function renewConnection(
  ctx: WriteContext,
  row: ConnectionRow,
  input: { readonly can_write?: boolean | undefined; readonly values?: Values | undefined },
): Promise<Opened> {
  if (!isProviderKey(row.provider)) throw new Error(`${row.provider} is not in the list of providers`);
  const key = row.provider;
  const { name } = provider(key);
  const can_write = input.can_write ?? row.can_write;
  if (input.can_write !== undefined) checkWrite(key, can_write);
  const adapter = await adapterFor(ctx, key);
  if (adapter.connect.kind === 'none') {
    throw refuse.state(row.state, `${name} is public, so there is no access to renew.`, 'connection.check');
  }
  const values = checkValues(adapter, name, input.values);
  const { connect } = ctx.connectors.host;
  const at = { provider: key, can_write, ...(row.host === '' ? {} : { host: row.host }) };
  if (hasConsent(adapter) && !(acceptsValues(adapter) && hasTypedValues(values))) {
    const redirect_uri = ctx.connectors.returnAddress(key);
    const prepared = await asking(() => connect.prepare(ctx.orgId, { ...at, redirect_uri }));
    const { url, expires_at } = await asking(() =>
      connect.begin(ctx.port, prepared, { connection_id: row.id }),
    );
    return { id: row.id, consent: { url, expires_at } };
  }
  const made = await asking(() => connect.accept(ctx.orgId, { ...at, values, connection_id: row.id }));
  await storeConnection(ctx, connect, made);
  return { id: row.id, consent: null };
}

/**
 * The machine takes `connection.reconnect` from `lost` alone (21 section 16). For a connection that works,
 * what the new credential's check finds is written down as `connection.check` does it.
 */
function storing(call: PortCall<Trx>, state: string): PortCall<Trx> {
  return state === 'healthy' || state === 'degraded' ? { ...call, operation: 'connection.check' } : call;
}

/** What storing a connection needs. A handler gives its `ctx`. */
export interface Following {
  readonly port: PortCall<Trx>;
  readonly trx: Trx;
  readonly orgId: string;
  readonly ids: WriteContext['ids'];
  readonly who: Pick<WriteContext['who'], 'membership_id'>;
  transition(change: Parameters<MachinePort<Trx>['transition']>[1]): Promise<unknown>;
  created(made: Parameters<MachinePort<Trx>['created']>[1]): Promise<unknown>;
}

const freeAddresses: ReadonlySet<string> = new Set(['gmail.com', 'googlemail.com']);

/** A mail connection is one mailbox, which is the member's who connected it (14 sections 3.1 and 4.1). */
async function followMailbox(ctx: Following, row: ConnectionRow): Promise<void> {
  const mailbox = await ctx.trx
    .selectFrom('mailboxes')
    .select(['id', 'state', 'state_before'])
    .where('org_id', '=', ctx.orgId)
    .where('connection_id', '=', row.id)
    .where('state', '<>', 'removed')
    .executeTakeFirst();
  if (mailbox !== undefined) {
    await ctx.trx
      .updateTable('mailboxes')
      .set({ consent_expires_at: row.grant_ends_at ?? (row.renews_itself ? null : row.access_ends_at) })
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', mailbox.id)
      .execute();
    if (mailbox.state !== 'reconnect_needed') return;
    // It goes on where it was, with no catching up (21 section 13).
    await ctx.transition({
      table: 'mailboxes',
      id: mailbox.id,
      from: ['reconnect_needed'],
      to: mailbox.state_before ?? 'connecting',
      as: 'connection.reconnect',
    });
    return;
  }
  const address = [row.external_name, row.external_id].find((text) => text?.includes('@'))?.toLowerCase();
  if (address === undefined) throw new Error(`The mail connection ${row.id} has no address`);
  let owner = row.owner_id ?? row.connected_by ?? ctx.who.membership_id;
  if (owner === null) {
    const fallbackOwner = await ctx.trx
      .selectFrom('memberships')
      .select('id')
      .where('org_id', '=', ctx.orgId)
      .where('role', '=', 'owner')
      .where('state', '=', 'active')
      .orderBy('created_at', 'asc')
      .limit(1)
      .executeTakeFirst();
    owner = fallbackOwner?.id ?? null;
  }
  if (owner === null) throw new Error('A mailbox is connected by a person');
  const taken = await ctx.trx
    .selectFrom('mailboxes as m')
    .leftJoin('connections as c', (join) =>
      join.onRef('c.org_id', '=', 'm.org_id').onRef('c.id', '=', 'm.connection_id'),
    )
    .select(['m.id', 'c.state as connection_state'])
    .where('m.org_id', '=', ctx.orgId)
    .where('m.address', '=', address)
    .where('m.state', '<>', 'removed')
    .executeTakeFirst();
  if (taken !== undefined) {
    if (taken.connection_state !== null && taken.connection_state !== 'removed') {
      throw refuse.state('connected', `${address} is a mailbox here already.`, 'connection.list');
    }
    // Its connection was given up before it worked, so nothing goes through it and nobody could remove it.
    await ctx.transition({
      table: 'mailboxes',
      id: taken.id,
      to: 'removed',
      as: 'connection.disconnect',
    });
  }
  await checkRoom({ trx: ctx.trx, orgId: ctx.orgId, now: ctx.port.clock.now() }, 'mailboxes');
  const domain = address.slice(address.lastIndexOf('@') + 1);
  const id = ctx.ids.next();
  await ctx.trx
    .insertInto('mailboxes')
    .values({
      id,
      org_id: ctx.orgId,
      connection_id: row.id,
      owner_member_id: owner,
      address,
      domain,
      is_free_address: freeAddresses.has(domain),
      state: 'connecting',
      consent_expires_at: row.grant_ends_at ?? (row.renews_itself ? null : row.access_ends_at),
    })
    .execute();
  await ctx.created({ table: 'mailboxes', id, state: 'connecting' });
  // The sending checks run on connecting (14 section 4.2), under the key that every other asker of them uses.
  await ctx.port.enqueue({
    kind: 'mail.check_sending',
    payload: { mailbox_id: id },
    key: `mail.check_sending:${id}`,
    queue: `mailbox:${id}`,
  });
}

/**
 * Two calls that connect the same account at the same time, or one after the other before the first check, make
 * one connection. The index on the account takes a connection in when it works, so until then this looks.
 */
async function noTwin(ctx: Following, made: Finished): Promise<void> {
  const { provider: key, host, grant, connection_id } = made;
  const place = [ctx.orgId, key, host, grant.external_id].join(' ');
  await sql`select pg_advisory_xact_lock(hashtextextended(${place}, 0))`.execute(ctx.trx);
  const twin = await ctx.trx
    .selectFrom('connections')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('provider', '=', key)
    .where('host', '=', host)
    .where('external_id', '=', grant.external_id)
    .where('state', '=', 'connecting')
    .$if(connection_id !== null, (query) => query.where('id', '<>', connection_id ?? ''))
    .executeTakeFirst();
  if (twin === undefined) return;
  throw refuse.state(
    'connecting',
    `${grant.external_name} is being connected already. Its first check runs.`,
    'connection.list',
  );
}

/** What an earlier connection to the same account served, which waits since that one was removed. */
async function takeOver(ctx: Following, row: ConnectionRow): Promise<void> {
  if (row.external_id === null) return;
  const removed = ctx.trx
    .selectFrom('connections')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('provider', '=', row.provider)
    .where('host', '=', row.host)
    .where('external_id', '=', row.external_id)
    .where('state', '=', 'removed');
  for (const table of ['metric_sources', 'product_sources', 'accounts'] as const) {
    await ctx.trx
      .updateTable(table)
      .set({ connection_id: row.id })
      .where('org_id', '=', ctx.orgId)
      .where('connection_id', 'in', removed)
      .$if(table !== 'metric_sources', (query) => query.where(sql<boolean>`removed_at is null`))
      .execute();
  }
}

/** Stores a finished connection in the transaction of the person who connects, and answers its id. */
export async function storeConnection(
  ctx: Following,
  connect: ConnectorHost['connect'],
  made: Finished,
  about: { readonly label?: string; readonly owner_id?: string } = {},
): Promise<string> {
  if (made.look.ok) await noTwin(ctx, made);
  const held =
    made.connection_id === null
      ? undefined
      : await ctx.trx
          .selectFrom('connections')
          .select('state')
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', made.connection_id)
          .executeTakeFirst();
  const { connection_id } = await asking(() =>
    connect.complete(storing(ctx.port, held?.state ?? 'connecting'), made, about),
  );
  await followConnection(ctx, connection_id);
  return connection_id;
}

const accountProviders: ReadonlySet<string> = new Set([
  'github',
  'linkedin',
  'youtube',
  'x',
  'threads',
  'bluesky',
  'mastodon',
  'dev_to',
]);

/** Links an existing unlinked account or auto-creates one when a social/community provider connects. */
async function followAccount(ctx: Following, row: ConnectionRow): Promise<void> {
  if (!accountProviders.has(row.provider)) return;
  const handle = row.external_name?.trim() ?? '';
  if (handle === '') return;
  if (row.provider === 'github' && /^installation \d+$/i.test(handle)) return;
  if (row.provider === 'linkedin' && /^LinkedIn member /i.test(handle)) return;
  const normalized = plainHandle(handle);
  if (normalized === '') return;
  const venue = await ctx.trx
    .selectFrom('venues')
    .select(['id', 'network'])
    .where('network', '=', row.provider)
    .where('community', 'is', null)
    .executeTakeFirst();
  if (venue === undefined) return;
  await sql`select pg_advisory_xact_lock(hashtextextended(${`accounts ${ctx.orgId} ${venue.id}`}, 0))`.execute(
    ctx.trx,
  );
  const existing = await ctx.trx
    .selectFrom('accounts')
    .select(['id', 'handle', 'owner_id', 'is_brand_account', 'connection_id'])
    .where('org_id', '=', ctx.orgId)
    .where('venue_id', '=', venue.id)
    .where('removed_at', 'is', null)
    .execute();
  const matched = existing.find((account) => plainHandle(account.handle) === normalized);
  if (matched !== undefined) {
    if (matched.connection_id === null) {
      await ctx.trx
        .updateTable('accounts')
        .set({ connection_id: row.id })
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', matched.id)
        .execute();
    }
    return;
  }
  const owner = row.connected_by ?? row.owner_id ?? ctx.who.membership_id;
  if (owner !== null && existing.some((account) => account.owner_id === owner && !account.is_brand_account)) {
    return;
  }
  const id = ctx.ids.next();
  const inserted = await ctx.trx
    .insertInto('accounts')
    .values({
      id,
      org_id: ctx.orgId,
      venue_id: venue.id,
      owner_id: owner,
      handle,
      connection_id: row.id,
      is_brand_account: owner === null,
      github_login: venue.network === 'github' ? normalized : null,
      added_by: ctx.who.membership_id,
    })
    .onConflict((oc) => oc.doNothing())
    .returning('id')
    .executeTakeFirst();
  if (inserted === undefined) return;
  await ctx.port.enqueue({
    kind: 'collect.account_activity',
    payload: { account_id: inserted.id },
    key: `collect.account_activity:${inserted.id}`,
  });
}

/** How long a finished consent waits for its first check, before the sweep takes it for one left alone. */
const firstCheckWithin = 10 * 60_000;

async function followConnection(ctx: Following, connectionId: string): Promise<void> {
  const row = await ctx.trx
    .selectFrom('connections')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', connectionId)
    .executeTakeFirstOrThrow();
  if (row.state === 'connecting') {
    // The ten minutes were the person's (21 section 16). One who came back in the last of them has finished.
    await ctx.trx
      .updateTable('connections')
      .set({ consent_expires_at: new Date(ctx.port.clock.now().getTime() + firstCheckWithin) })
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', connectionId)
      .execute();
  }
  await takeOver(ctx, row);
  if (row.kind === 'mail') await followMailbox(ctx, row);
  await followAccount(ctx, row);
  if (row.state !== 'healthy' && row.state !== 'degraded') return;
  await releaseTasks(actOf(ctx.port), connectionId);
  // Connecting again is what the task asked the person for, so it is done with it (21 section 16).
  const asked = await ctx.trx
    .selectFrom('tasks')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('record_kind', '=', 'connection')
    .where('record_id', '=', connectionId)
    .where('state', '=', 'needs_person')
    .execute();
  for (const { id } of asked) {
    await ctx.transition({
      table: 'tasks',
      id,
      from: ['needs_person'],
      to: 'done',
      as: 'task.complete',
    });
  }
}
