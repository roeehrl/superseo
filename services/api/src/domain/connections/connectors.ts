/**
 * The platform's own apps at the providers, as the admin server shows them: chapter 18b section 5.7. Every
 * credential stays where it is: `app.provider_app_facts()` gives everything else.
 */
import {
  connectionHealth,
  isOwnInstance,
  isProviderKey,
  ownInstances,
  type ProviderKey,
  provider,
  providers,
} from '@superseo/api-contract/manifest/providers';
import { refuse } from '@superseo/api-contract/ops';
import { checkDaySchema, type QuotaUse, quotaUseSchema } from '@superseo/api-contract/ops/admin/connector';
import { sql } from 'kysely';
import { z } from 'zod';
import type { ReadContext, WriteContext } from '../../context.ts';
import { namedBy } from '../../pipeline/who.ts';
import { adapters, limitsOf } from './adapters.ts';
import { type AppParts, partsOf } from './app-parts.ts';
import { changesAhead } from './changes.ts';
import { providerName } from './record.ts';

const day = 86_400_000;
const daysShown = 7;

export interface ConnectorFacts {
  readonly id: string;
  readonly provider: string;
  readonly host: string;
  readonly name: string;
  readonly has_credential: boolean;
  readonly set_at: Date | null;
  readonly set_by: string | null;
  readonly previous_until: Date | null;
  readonly is_enabled: boolean;
  readonly switched_at: Date | null;
  readonly switched_by: string | null;
  readonly switched_reason: string | null;
  readonly health: 'unknown' | 'answering' | 'failing';
  readonly health_detail: string | null;
  readonly last_checked_at: Date | null;
  readonly last_check_ms: number | null;
  readonly recent_checks: unknown;
  readonly quota_use: unknown;
  readonly quota_read_at: Date | null;
  readonly quota_shares: unknown;
}

const withoutCredential = providers
  .filter(({ platform_credential }) => platform_credential === 'none')
  .map(({ key }) => key);

const placeSchema = z.tuple([z.string(), z.string()]);

/** A connector has no date in the list: its place is its provider, and its server where it has many. */
function readPlace(cursor: string | undefined): z.infer<typeof placeSchema> | undefined {
  if (cursor === undefined) return undefined;
  try {
    return placeSchema.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')));
  } catch {
    throw refuse.invalid('cursor', 'Give next_cursor of the page before, as it came.');
  }
}

/**
 * One page of the apps and keys that the platform holds, by their provider. There is one more for each server
 * of Mastodon that a customer connects on.
 */
export async function connectorPage(
  ctx: ReadContext,
  input: { readonly cursor?: string | undefined; readonly limit: number },
): Promise<{ facts: ConnectorFacts[]; next_cursor: string | null }> {
  const after = readPlace(input.cursor);
  const { rows } = await sql<ConnectorFacts>`
    select * from app.provider_app_facts() f
    where f.provider <> all (${withoutCredential}::text[])
      and ${after === undefined ? sql`true` : sql`(f.provider, f.host) > (${after[0]}, ${after[1]})`}
    order by f.provider, f.host limit ${input.limit + 1}`.execute(ctx.trx);
  const facts = rows.slice(0, input.limit);
  const last = facts.at(-1);
  const next_cursor =
    rows.length > input.limit && last !== undefined
      ? Buffer.from(JSON.stringify([last.provider, last.host])).toString('base64url')
      : null;
  return { facts, next_cursor };
}

/** The providers where each customer brings their own access: one row for each. */
export const connectorsWithoutCredential = async (ctx: ReadContext): Promise<ConnectorFacts[]> =>
  (
    await sql<ConnectorFacts>`
      select * from app.provider_app_facts() f where f.provider = any (${withoutCredential}::text[])
      order by f.provider, f.host`.execute(ctx.trx)
  ).rows;

/** There is something to check: it holds a key, or the platform runs it itself and it needs none. */
export const canBeChecked = ({ provider: key, has_credential }: ConnectorFacts): boolean =>
  has_credential || isOwnInstance(key);

/** Every one that is switched on and can be checked. */
export const connectorsInUse = async (ctx: ReadContext): Promise<ConnectorFacts[]> =>
  (
    await sql<ConnectorFacts>`
      select * from app.provider_app_facts() f
      where f.is_enabled and (f.has_credential or f.provider = any (${ownInstances}::text[]))
      order by f.provider, f.host`.execute(ctx.trx)
  ).rows;

export async function findConnector(ctx: ReadContext, id: string): Promise<ConnectorFacts> {
  const { rows } = await sql<ConnectorFacts>`
    select * from app.provider_app_facts() f where f.id = ${id}`.execute(ctx.trx);
  const [found] = rows;
  if (found === undefined) throw refuse.notFound('connector');
  return found;
}

/** The provider is one where each customer brings their own access. */
export const holdsNoCredential = (key: string): boolean =>
  isProviderKey(key) && provider(key).platform_credential === 'none';

/** The providers that customers reach through the app: its own, and those whose adapter names it. */
async function servedBy(app: string): Promise<ProviderKey[]> {
  const known = await adapters();
  return providers
    .map(({ key }) => key)
    .filter((key) => key === app || known.get(key)?.app === app)
    .filter((key) => known.has(key) || key !== app || provider(key).role !== 'platform_service');
}

async function organizationNames(ctx: ReadContext, ids: readonly string[]): Promise<Map<string, string>> {
  const wanted = [...new Set(ids)].filter((id) => ctx.scopeOrgIds === null || ctx.scopeOrgIds.includes(id));
  if (wanted.length === 0) return new Map();
  const rows = await ctx.trx
    .selectFrom('organizations')
    .select(['id', 'name'])
    .where('id', 'in', wanted)
    .execute();
  return new Map(rows.map(({ id, name }) => [id, name]));
}

async function staffNames(ctx: ReadContext, ids: readonly (string | null)[]): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((id) => id !== null))];
  if (wanted.length === 0) return new Map();
  const rows = await ctx.trx
    .selectFrom('platform_staff')
    .select(['identity_id', 'email'])
    .where('identity_id', 'in', wanted)
    .execute();
  return new Map(
    rows.flatMap(({ identity_id, email }) => (identity_id === null ? [] : [[identity_id, email]])),
  );
}

function showQuota({ top, ...quota }: QuotaUse, names: ReadonlyMap<string, string>) {
  const share = quota.limit === null ? null : (quota.used / quota.limit) * 100;
  const is_near_end = share !== null && share > connectionHealth.degraded_quota_percent;
  return {
    ...quota,
    used_percent: share === null ? null : Math.round(share * 10) / 10,
    is_near_end,
    most_used_by: is_near_end
      ? top.flatMap(({ org_id, used }) => {
          const org_name = names.get(org_id);
          return org_name === undefined ? [] : [{ org_id, org_name, used }];
        })
      : [],
  };
}

/** The platform's app credentials are changed once a year (24 section 8). */
function aYearAfter(at: Date): Date {
  const next = new Date(at);
  next.setUTCFullYear(at.getUTCFullYear() + 1);
  return next;
}

function showKey(
  facts: ConnectorFacts,
  now: Date,
  staff: ReadonlyMap<string, string>,
  { text, parts }: AppParts,
) {
  const { set_at, set_by, previous_until } = facts;
  const replace_by = set_at === null ? null : aYearAfter(set_at);
  return {
    is_set: facts.has_credential,
    set_at,
    set_by: set_by === null ? null : (staff.get(set_by) ?? null),
    age_days: set_at === null ? null : Math.floor((now.getTime() - set_at.getTime()) / day),
    replace_by,
    is_due: replace_by !== null && replace_by <= now,
    previous_until: previous_until !== null && previous_until > now ? previous_until : null,
    takes: { text: text?.says ?? null, parts: parts.map(({ name, required }) => ({ name, required })) },
  };
}

/** The connectors as every operation answers them. What a provider said goes to the text from outside. */
export async function showConnectors(ctx: ReadContext, all: readonly ConnectorFacts[]) {
  const quotas = new Map(all.map(({ id, quota_use }) => [id, z.array(quotaUseSchema).parse(quota_use)]));
  const organizations = await organizationNames(
    ctx,
    [...quotas.values()].flatMap((list) => list.flatMap(({ top }) => top.map(({ org_id }) => org_id))),
  );
  const staff = await staffNames(
    ctx,
    all.flatMap(({ set_by, switched_by }) => [set_by, switched_by]),
  );
  const known = await adapters();
  const shown = [];
  for (const facts of all) {
    // One that answers can have a word to say too, such as which search engines did not.
    if (facts.health_detail !== null) {
      ctx.outside({
        from: facts.name,
        source: `connector:${facts.id}`,
        read_at: facts.last_checked_at ?? ctx.now,
        text: facts.health_detail,
      });
    }
    const serves = await servedBy(facts.provider);
    shown.push({
      id: facts.id,
      provider: facts.provider,
      name: facts.name,
      host: facts.host === '' ? null : facts.host,
      serves: serves.map((key) => ({ provider: key, name: providerName(key) })),
      state: facts.is_enabled ? facts.health : ('off' as const),
      is_enabled: facts.is_enabled,
      switched:
        facts.switched_at === null
          ? null
          : {
              by: facts.switched_by === null ? null : (staff.get(facts.switched_by) ?? null),
              at: facts.switched_at,
              reason: facts.switched_reason,
            },
      key: showKey(facts, ctx.now, staff, partsOf(facts.provider, known)),
      last_checked_at: facts.last_checked_at,
      last_check_ms: facts.last_check_ms,
      quotas: (quotas.get(facts.id) ?? []).map((quota) => showQuota(quota, organizations)),
      quota_read_at: facts.quota_read_at,
    });
  }
  return shown;
}

export async function showConnector(ctx: ReadContext, facts: ConnectorFacts) {
  const [shown] = await showConnectors(ctx, [facts]);
  if (shown === undefined) throw new Error('A connector was not shown');
  return shown;
}

const unique = (texts: readonly string[]): string[] => [...new Set(texts)];

interface Counts {
  readonly organizations: string;
  readonly connections: string;
  readonly mailboxes: string;
  readonly resources: string;
}

/** Counts alone: the admin app does not read the connections behind them. */
async function connectedThrough(ctx: ReadContext, facts: ConnectorFacts) {
  const own = isProviderKey(facts.provider) ? [facts.provider] : [];
  const served = unique([...own, ...(await servedBy(facts.provider))]);
  const { scopeOrgIds } = ctx;
  const { rows } = await sql<Counts>`
    select * from app.connection_counts(${scopeOrgIds === null ? null : [...scopeOrgIds]}::uuid[],
      ${served}::text[], ${facts.host === '' ? null : facts.host}::text)`.execute(ctx.trx);
  const [row] = rows;
  return {
    organizations: Number(row?.organizations ?? 0),
    connections: Number(row?.connections ?? 0),
    mailboxes: Number(row?.mailboxes ?? 0),
    resources: Number(row?.resources ?? 0),
  };
}

const sharesSchema = z.record(z.string(), z.number());

export async function showConnectorDetail(ctx: ReadContext, facts: ConnectorFacts) {
  const shown = await showConnector(ctx, facts);
  const known = await adapters();
  const served = shown.serves.map((entry) => entry.provider).filter(isProviderKey);
  const own = isProviderKey(facts.provider) ? [facts.provider] : [];
  const about = unique([...own, ...served]).filter(isProviderKey);
  const checks = z
    .array(checkDaySchema)
    .parse(facts.recent_checks)
    .filter(({ day: at }) => ctx.now.getTime() - Date.parse(`${at}T00:00:00Z`) < daysShown * day)
    .sort((a, b) => b.day.localeCompare(a.day));
  for (const { failures } of checks) {
    for (const { at, what } of failures) {
      ctx.outside({ from: facts.name, source: `connector:${facts.id}`, read_at: at, text: what });
    }
  }
  const shares = Object.entries(sharesSchema.parse(facts.quota_shares));
  const names = await organizationNames(
    ctx,
    shares.map(([org_id]) => org_id),
  );
  return {
    ...shown,
    used_for: {
      reads: unique(about.flatMap((key) => provider(key).reads)),
      writes: unique(about.flatMap((key) => provider(key).writes.map(({ what }) => what))),
      scopes: unique(about.flatMap((key) => provider(key).connect.scopes)),
    },
    limits: unique(about.flatMap((key) => limitsOf(key, known.get(key)))),
    connected: await connectedThrough(ctx, facts),
    checks: checks.map(({ day: at, checks: count, failures }) => ({
      day: at,
      checks: count,
      failed: failures.length,
      failed_at: failures.map((failure) => failure.at),
    })),
    quota_shares: shares.flatMap(([org_id, percent]) => {
      const org_name = names.get(org_id);
      return org_name === undefined ? [] : [{ org_id, org_name, percent }];
    }),
    dated_changes: changesAhead(ctx.now, about),
  };
}

const several = (count: number, one: string): string => `${count} ${one}${count === 1 ? '' : 's'}`;

/** What waits, or goes on, when the connector is switched: for the sentence that asks for a yes. */
export async function sayConnected(ctx: ReadContext, facts: ConnectorFacts): Promise<string> {
  const { connections, organizations, mailboxes } = await connectedThrough(ctx, facts);
  const mail = mailboxes === 0 ? '' : `, with ${mailboxes} ${mailboxes === 1 ? 'mailbox' : 'mailboxes'}`;
  return `${several(connections, 'connection')} of ${several(organizations, 'organization')}${mail}`;
}

/** Switches it for everyone. The main server reads the switch at every call to the provider. */
export async function switchConnector(
  ctx: WriteContext,
  facts: ConnectorFacts,
  isOn: boolean,
  reason: string,
): Promise<ConnectorFacts> {
  ctx.record({ kind: 'connector', id: facts.id, name: facts.name });
  ctx.audit({ reason, details: { provider: facts.provider, host: facts.host, after: isOn } });
  if (facts.is_enabled === isOn) {
    ctx.unchanged();
    return facts;
  }
  await sql`select app.switch_provider_app(${facts.id}, ${isOn}, ${reason})`.execute(ctx.trx);
  return findConnector(ctx, facts.id);
}

export interface Share {
  readonly org_id: string;
  readonly percent: number;
}

/** Shares the platform's quota anew. Every share that is not named ends. */
export async function shareQuota(
  ctx: WriteContext,
  facts: ConnectorFacts,
  shares: readonly Share[],
): Promise<ConnectorFacts> {
  const names = await organizationNames(
    ctx,
    shares.map(({ org_id }) => org_id),
  );
  if (shares.some(({ org_id }) => !names.has(org_id))) throw refuse.notFound('organization');
  const before = sharesSchema.parse(facts.quota_shares);
  const after = Object.fromEntries(shares.map(({ org_id, percent }) => [org_id, percent]));
  ctx.record({ kind: 'connector', id: facts.id, name: facts.name });
  ctx.audit({ details: { provider: facts.provider, host: facts.host, before, after } });
  const same =
    Object.keys(before).length === shares.length &&
    shares.every(({ org_id, percent }) => before[org_id] === percent);
  if (same) {
    ctx.unchanged();
    return facts;
  }
  await sql`select app.share_provider_app_quota(${facts.id}, ${JSON.stringify(after)}::jsonb)`.execute(
    ctx.trx,
  );
  // What the platform's team does to one organization is in that organization's own log (D48, 18b section 3.7).
  const touched = unique([...Object.keys(before), ...Object.keys(after)]).filter(
    (org_id) => before[org_id] !== after[org_id],
  );
  const { person_name, login_id, client_name } = namedBy(ctx.caller);
  await sql`select app.log_provider_app_share(${facts.id}, ${touched}::uuid[], ${person_name}, ${login_id},
    ${client_name})`.execute(ctx.trx);
  return findConnector(ctx, facts.id);
}
