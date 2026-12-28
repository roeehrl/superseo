/** Names for the people, logins and runs that the rows of an answer point at. */
import type { Actor } from '@superseo/api-contract/ops';
import { sql } from 'kysely';
import type { ReadContext } from './context.ts';

export interface ActorRef {
  /** A membership of the organization: a `<verb>_by` column. */
  readonly by?: string | null;
  /** The agent login: `<verb>_via_login_id`. */
  readonly via?: string | null;
  /** The run of a platform agent. */
  readonly run?: string | null;
}

const agentNames: Readonly<Record<string, string>> = { custom: 'an own agent' };

/**
 * Reads the names behind `refs` at once, and answers how to name each of them. A reference to nobody is
 * null. A person who left keeps their name.
 */
export async function actorsOf(
  ctx: ReadContext,
  refs: readonly ActorRef[],
): Promise<(ref: ActorRef) => Actor | null> {
  const present = (values: (string | null | undefined)[]) => [
    ...new Set(values.filter((value): value is string => typeof value === 'string')),
  ];
  const people = new Map<string, string>();
  if (present(refs.map((ref) => ref.by)).length > 0) {
    const found = await sql<{ membership_id: string; name: string; email: string }>`
      select membership_id, name, email from app.people_of_org()`.execute(ctx.trx);
    for (const row of found.rows) people.set(row.membership_id, row.name === '' ? row.email : row.name);
  }
  const loginIds = present(refs.map((ref) => ref.via));
  const clients = new Map(
    loginIds.length === 0
      ? []
      : (
          await ctx.trx
            .selectFrom('mcp_logins')
            .innerJoin('mcp_clients', 'mcp_clients.id', 'mcp_logins.client_id')
            .select(['mcp_logins.id', 'mcp_clients.name'])
            .where('mcp_logins.org_id', '=', ctx.orgId)
            .where('mcp_logins.id', 'in', loginIds)
            .execute()
        ).map((row) => [row.id, row.name] as const),
  );
  const runIds = present(refs.map((ref) => ref.run));
  const agents = new Map(
    runIds.length === 0
      ? []
      : (
          await ctx.trx
            .selectFrom('runs')
            .select(['id', 'agent_type'])
            .where('org_id', '=', ctx.orgId)
            .where('id', 'in', runIds)
            .execute()
        ).map((row) => [row.id, row.agent_type] as const),
  );
  return ({ by, via, run }) => {
    if (typeof by === 'string') {
      return {
        id: by,
        name: people.get(by) ?? 'A former member',
        via: typeof via === 'string' ? (clients.get(via) ?? 'an agent') : null,
      };
    }
    if (typeof run === 'string') {
      const type = agents.get(run);
      return {
        id: null,
        name: type === undefined ? 'An agent' : (agentNames[type] ?? `The ${type}`),
        via: null,
      };
    }
    return null;
  };
}
