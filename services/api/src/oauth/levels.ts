/** The levels of an agent login: who may give which, how long each lasts, and its scope. Chapter 24 section 5. */
import {
  type AdminRole,
  adminRoleReaches,
  type LoginLevel,
  loginLevel,
  loginLevels,
  type MainRole,
  mainRoleReaches,
} from '@superseo/api-contract/manifest/access';
import type { Server } from '@superseo/api-contract/ops';

const minutes = 60_000;
const hours = 60 * minutes;

/** How long a client's request waits for the person. */
export const requestLasts = 10 * minutes;
export const codeLasts = 60_000;
export const accessTokenLasts = 15 * minutes;
/** The longest a script's token may last. */
export const longestTokenDays = 90;
/** Every login of the admin server, and an Administer login of the main one, ends after this. */
const adminHours = 8;

/** The lowest role that may give a level, which is the lowest that may do by itself what the level reaches. */
const lowestRole = {
  main: { read_only: 'viewer', operate: 'member', administer: 'admin' },
  admin: { read_only: 'support', operate: null, administer: 'scoped' },
} as const satisfies {
  main: Record<LoginLevel, MainRole>;
  admin: Record<LoginLevel, AdminRole | null>;
};

const reaches = (server: Server, role: MainRole | AdminRole, level: LoginLevel): boolean => {
  if (server === 'main') return mainRoleReaches(role as MainRole, lowestRole.main[level]);
  const lowest = lowestRole.admin[level];
  return lowest !== null && adminRoleReaches(role as AdminRole, lowest);
};

/** The levels that a person of this role may give, lowest first. */
export const levelsFor = (server: Server, role: MainRole | AdminRole | null): readonly LoginLevel[] =>
  role === null ? [] : loginLevels.map((level) => level.key).filter((level) => reaches(server, role, level));

export const roleFor = (server: Server, level: LoginLevel): string =>
  lowestRole[server][level] ?? 'a role of the main app';

/**
 * The level that is chosen when the page opens: what the client asked for, or the lowest. Never the highest
 * that is offered, so a page with one level opens with none chosen.
 */
export function chosenAtFirst(
  offered: readonly LoginLevel[],
  requested: LoginLevel | null,
): LoginLevel | null {
  const below = offered.slice(0, -1);
  if (requested !== null && below.includes(requested)) return requested;
  return below[0] ?? null;
}

export function lasts(server: Server, level: LoginLevel): { ms: number; renews: boolean } {
  const main = loginLevel(level).mainLasts;
  return server === 'admin' || main === null
    ? { ms: adminHours * hours, renews: false }
    : { ms: main.hours * hours, renews: main.renews };
}

export const scopesOf = (server: Server): string[] =>
  loginLevels
    .filter((level) => (level.servers as readonly Server[]).includes(server))
    .map((level) => level.scope);

/** The scopes that a level stands for: its own and those below it. */
export const scopeOf = (server: Server, level: LoginLevel): string =>
  loginLevels
    .filter(
      (entry) =>
        (entry.servers as readonly Server[]).includes(server) && entry.rank <= loginLevel(level).rank,
    )
    .map((entry) => entry.scope)
    .join(' ');

/** The highest level that a list of scopes names. A scope of another server or of no server says nothing. */
export function levelAsked(scope: string | undefined): LoginLevel | null {
  const asked = new Set((scope ?? '').split(' '));
  return loginLevels.findLast((level) => asked.has(level.scope))?.key ?? null;
}
