/** The names of organizations and of the platform's own people, for answers of the admin server. */
import type { ReadContext } from '../../context.ts';

const present = (ids: readonly (string | null | undefined)[]): string[] => [
  ...new Set(ids.filter((id): id is string => typeof id === 'string')),
];

/** Whether a scoped admin may see a record of this organization. The platform's own records are for all. */
export const mayKnow = ({ scopeOrgIds }: Pick<ReadContext, 'scopeOrgIds'>, orgId: string | null): boolean =>
  scopeOrgIds === null || orgId === null || scopeOrgIds.includes(orgId);

export async function orgNames(
  ctx: ReadContext,
  ids: readonly (string | null)[],
): Promise<ReadonlyMap<string, string>> {
  const wanted = present(ids).filter((id) => mayKnow(ctx, id));
  if (wanted.length === 0) return new Map();
  const rows = await ctx.trx
    .selectFrom('organizations')
    .select(['id', 'name'])
    .where('id', 'in', wanted)
    .execute();
  return new Map(rows.map(({ id, name }) => [id, name]));
}

/** A person of the platform's team is named by the address they sign in with. */
export async function staffNames(
  ctx: ReadContext,
  identityIds: readonly (string | null)[],
): Promise<ReadonlyMap<string, string>> {
  const wanted = present(identityIds);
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
