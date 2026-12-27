/** What the lists of records are cut by. */
import { refuse } from '@superseo/api-contract/ops';
import { type RawBuilder, sql } from 'kysely';
import type { ReadContext } from '../../context.ts';

export interface Range {
  readonly from?: string | undefined;
  readonly to?: string | undefined;
}

/** From the first moment of the range to before its last. `at` is the name of a column. */
export function inRange(at: string, { from, to }: Range): RawBuilder<boolean> {
  if (from !== undefined && to !== undefined && Date.parse(from) >= Date.parse(to)) {
    throw refuse.invalid('to', 'The range ends after it begins.');
  }
  return sql<boolean>`((${from ?? null}::timestamptz is null or ${sql.ref(at)} >= ${from ?? null}::timestamptz)
    and (${to ?? null}::timestamptz is null or ${sql.ref(at)} < ${to ?? null}::timestamptz))`;
}

/** The rows of the organizations that a scoped platform admin sees, and those of no organization. */
export function inScopeOf(ctx: Pick<ReadContext, 'scopeOrgIds'>, orgId: string): RawBuilder<boolean> {
  const { scopeOrgIds } = ctx;
  if (scopeOrgIds === null) return sql<boolean>`true`;
  return sql<boolean>`(${sql.ref(orgId)} is null or ${sql.ref(orgId)} = any (${[...scopeOrgIds]}::uuid[]))`;
}

/**
 * Whose logins and calls a caller of the main server sees: everyone's for an admin, their own for any other
 * person. Null: everyone's. The platform's agents and jobs work for the organization.
 */
export function onlyOwn(ctx: Pick<ReadContext, 'caller'>): string | null {
  const { caller } = ctx;
  if (caller.kind === 'platform_agent' || caller.kind === 'job') return null;
  return caller.role === 'admin' || caller.role === 'owner' ? null : caller.identityId;
}

/** The person whose logins or calls a list of the main server is cut to, where the input may name one. */
export function whoseOf(ctx: Pick<ReadContext, 'caller'>, asked: string | undefined): string | undefined {
  const own = onlyOwn(ctx);
  if (own === null) return asked;
  if (asked !== undefined && asked !== own) {
    throw refuse.role(
      'admin',
      'You see your own agent logins and their calls. An admin sees those of everyone.',
    );
  }
  return own;
}
