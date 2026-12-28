/** The names of organizations and of the platform's own people, for answers of the admin server. */
import { refuse } from '@superseo/api-contract/ops';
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

/**
 * For a record that may be an organization's or the platform's own. The pipeline writes the organization's
 * access log by what the input names, so the input has to name it (20 section 5, D48).
 */
export function mustName(named: string | undefined, orgId: string | null, what: string): void {
  if (named === undefined && orgId !== null) {
    throw refuse.invalid('org_id', `This ${what} belongs to an organization. Name it: ${orgId}.`);
  }
  if ((named ?? null) !== orgId) throw refuse.notFound(what);
}
