/** Who may call a line. Chapter 20 sections 1, 2 and 6, chapter 24 sections 3, 5 and 6. */
import {
  type AdminRole,
  adminRoleReaches,
  type LoginLevel,
  levelNeeded,
  loginLevel,
  type MainRole,
  mainRoleReaches,
} from '@superseo/api-contract/manifest/access';
import { nearestPath, refuse, type Server } from '@superseo/api-contract/ops';
import type { ApiCaller } from '@superseo/api-contract/ports';
import type { OperationEntry } from '@superseo/api-contract/registry';

/** Refuses a caller who may not call the line, whatever its input is. */
export function checkAccess(entry: OperationEntry, caller: ApiCaller, server: Server, origin: string): void {
  if (caller.server !== server)
    throw new Error(`A caller of the ${caller.server} server on the ${server} server`);
  if (entry.agents === 'never' && caller.kind !== 'person') throw never(entry, server, origin);
  switch (caller.kind) {
    case 'platform_agent':
      if (!caller.operations.has(entry.name)) {
        throw refuse.never({
          text: `An agent of the type ${caller.agentType} does not have ${entry.name}.`,
          ...screenLink(entry.screen, server, origin),
        });
      }
      return;
    case 'job':
      return;
    case 'support':
      if (entry.release === 'person') {
        throw refuse.never({ text: 'Nothing is released from inside "View as".' });
      }
      if (entry.effect !== 'READ' && !caller.mayWrite && entry.group !== 'support') {
        throw refuse.state(
          'read only',
          'Turn on writing for this session, with its own reason.',
          'support.view_as_write_enable',
        );
      }
      break;
    case 'person_agent': {
      const needed = levelNeeded(entry, server);
      if (needed !== null) checkLevel(caller.level, needed);
      break;
    }
    case 'person':
      break;
  }
  checkRole(caller.role, entry.role, server);
}

export function checkLevel(level: LoginLevel, needed: LoginLevel): void {
  if (loginLevel(level).rank < loginLevel(needed).rank) throw refuse.level(needed);
}

export function checkRole(role: string | null, needed: string, server: Server): void {
  if (needed === 'signed_in') return;
  if (role === null) {
    throw refuse.role(
      needed,
      'You are not a member of an organization here. Create one, or accept an invitation.',
    );
  }
  const reaches =
    server === 'main'
      ? mainRoleReaches(role as MainRole, needed as MainRole)
      : adminRoleReaches(role as AdminRole, needed as AdminRole);
  if (!reaches) throw refuse.role(needed);
}

function screenLink(name: string, server: Server, origin: string) {
  const path = nearestPath(server, name);
  return {
    screen: name,
    ...(path === undefined ? {} : { link: new URL(path, origin).href }),
  };
}

const standingActs = new Set(['standing.give', 'standing.decline', 'standing.renew', 'standing.resume']);

function never(entry: OperationEntry, server: Server, origin: string) {
  const screen = entry.agents === 'never' ? entry.never.screen : entry.screen;
  const instead = standingActs.has(entry.name)
    ? ' You may propose a standing approval, make one stricter, pause it or end it.'
    : '';
  return refuse.never({
    text: `Only a person does this, on ${screen}.${instead}`,
    ...(standingActs.has(entry.name) ? { operation: 'standing.propose' } : {}),
    ...screenLink(screen, server, origin),
  });
}

/** Sensitive acts need a sign-in of the last 10 minutes. Chapter 24 section 4. */
const freshFor = 10 * 60_000;

const freshOperations: Readonly<
  Record<Server, Readonly<Record<string, (input: Readonly<Record<string, unknown>>) => boolean>>>
> = {
  main: {
    'mcp.token_create': () => true,
    'mcp.login_approve': (input) => input.level !== 'read_only' && input.level !== 'operate',
    'browser.vault_set': () => true,
    'runner.enroll_start': () => true,
    'member.role_set': () => true,
    'member.remove': () => true,
    'org.delete': () => true,
  },
  admin: {
    'support.view_as_start': () => true,
    'approval.approve': () => true,
  },
};

export const operationsWithFreshSignIn = (server: Server): readonly string[] =>
  Object.keys(freshOperations[server]);

/** Holds for the call itself, and for the yes that makes a request for it run. */
export function checkFreshSignIn(
  entry: Pick<OperationEntry, 'name'>,
  caller: ApiCaller,
  input: Readonly<Record<string, unknown>>,
  now: Date,
): void {
  if (caller.kind !== 'person' && caller.kind !== 'support') return;
  if (caller.kind === 'person' && caller.channel === 'ops') return;
  if (freshOperations[caller.server][entry.name]?.(input) !== true) return;
  if (now.getTime() - caller.signedInAt.getTime() <= freshFor) return;
  throw refuse.expired('This needs a sign-in of the last 10 minutes. Sign in again, then repeat it.', {
    screen: 'SignIn',
  });
}
