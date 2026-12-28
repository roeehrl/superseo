/** The people behind the rows of logins and calls. A person's own row is theirs alone, so the names have a way of their own. */
import { sql } from 'kysely';
import type { ReadContext } from '../../context.ts';

export interface PersonAt {
  readonly identity_id: string;
  /** The organization in which the role is looked up. Null: the platform's own team. */
  readonly org_id: string | null;
}

export interface NamedPerson {
  readonly identity_id: string;
  readonly name: string;
  /** The role today. Null for whoever is not there any more. */
  readonly role: string | null;
}

export const distinct = (values: readonly (string | null | undefined)[]): string[] => [
  ...new Set(values.filter((value): value is string => typeof value === 'string')),
];

/** Reads the names of all of them at once, and answers how to name each. */
export async function peopleAt(
  ctx: ReadContext,
  asked: readonly PersonAt[],
): Promise<(person: PersonAt) => NamedPerson> {
  const ids = distinct(asked.map(({ identity_id }) => identity_id));
  const names = new Map<string, string>();
  const roles = new Map<string, string>();
  const key = (orgId: string | null, identityId: string) => `${orgId ?? ''} ${identityId}`;

  if (ids.length > 0 && ctx.server === 'main') {
    const { rows } = await sql<{ identity_id: string; name: string; role: string; state: string }>`
      select identity_id, coalesce(nullif(name, ''), email::text) as name, role, state
      from app.people_of_org()`.execute(ctx.trx);
    for (const row of rows) {
      names.set(row.identity_id, row.name);
      if (row.state === 'active') roles.set(key(ctx.orgId, row.identity_id), row.role);
    }
  } else if (ids.length > 0) {
    const { rows } = await sql<{ identity_id: string; name: string }>`
      select identity_id, name from app.names_of_people(${ids}::uuid[])`.execute(ctx.trx);
    for (const row of rows) names.set(row.identity_id, row.name);
    const staff = await ctx.trx
      .selectFrom('platform_staff')
      .select(['identity_id', 'role'])
      .where('identity_id', 'in', ids)
      .where('state', '=', 'active')
      .execute();
    for (const row of staff) if (row.identity_id !== null) roles.set(key(null, row.identity_id), row.role);
    const orgIds = distinct(asked.map(({ org_id }) => org_id));
    if (orgIds.length > 0) {
      const members = await ctx.trx
        .selectFrom('memberships')
        .select(['org_id', 'identity_id', 'role'])
        .where('org_id', 'in', orgIds)
        .where('identity_id', 'in', ids)
        .where('state', '=', 'active')
        .execute();
      for (const row of members) roles.set(key(row.org_id, row.identity_id), row.role);
    }
  }
  return ({ identity_id, org_id }) => ({
    identity_id,
    name: names.get(identity_id) ?? 'A former member',
    role: roles.get(key(org_id, identity_id)) ?? null,
  });
}

/** The names of organizations. On the admin server, with none named by the call, those of all of them. */
export async function organizationsNamed(
  ctx: ReadContext,
  ids: readonly (string | null)[],
): Promise<(id: string | null) => { id: string; name: string | null } | null> {
  const wanted = distinct(ids);
  const rows =
    wanted.length === 0
      ? []
      : await ctx.trx.selectFrom('organizations').select(['id', 'name']).where('id', 'in', wanted).execute();
  const names = new Map(rows.map(({ id, name }) => [id, name]));
  return (id) => (id === null ? null : { id, name: names.get(id) ?? null });
}
