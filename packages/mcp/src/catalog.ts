/** The registry of one server as the tools read it, and the names that are close to a wrong one. */
import { type LoginLevel, levelNeeded, loginLevel } from '@superseo/api-contract/manifest/access';
import type { Server } from '@superseo/api-contract/ops';
import {
  adminOperations,
  callTool,
  mainOperations,
  type OperationEntry,
} from '@superseo/api-contract/registry';

const byName: Readonly<Record<Server, ReadonlyMap<string, OperationEntry>>> = {
  main: new Map(mainOperations.map((entry) => [entry.name, entry])),
  admin: new Map(adminOperations.map((entry) => [entry.name, entry])),
};

export const operationOf = (server: Server, name: string): OperationEntry | undefined =>
  byName[server].get(name);

export const callToolOf = callTool;
export type CallToolName = ReturnType<typeof callTool>;

export const levelReaches = (level: LoginLevel, needed: LoginLevel): boolean =>
  loginLevel(level).rank >= loginLevel(needed).rank;

/** The level that a line needs and this login does not have. Undefined when the login reaches it. */
export function levelMissing(
  entry: OperationEntry,
  server: Server,
  level: LoginLevel,
): LoginLevel | undefined {
  const needed = levelNeeded(entry, server);
  return needed === null || levelReaches(level, needed) ? undefined : needed;
}

/** How many letters have to change to make one word the other. */
function distance(from: string, to: string): number {
  let row = Array.from({ length: to.length + 1 }, (_, index) => index);
  for (let i = 1; i <= from.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= to.length; j += 1) {
      next.push(
        Math.min(
          (next[j - 1] ?? 0) + 1,
          (row[j] ?? 0) + 1,
          (row[j - 1] ?? 0) + (from[i - 1] === to[j - 1] ? 0 : 1),
        ),
      );
    }
    row = next;
  }
  return row[to.length] ?? 0;
}

const words = (name: string): string[] =>
  name
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/** The closest names: first those that share the most words, then those with the fewest changed letters. */
export function nearest(wanted: string, names: readonly string[], count = 3): string[] {
  const asked = words(wanted);
  return names
    .map((name) => {
      const held = words(name);
      const shared = asked.filter((word) => held.some((other) => other === word || other === `${word}s`));
      return { name, shared: shared.length, away: distance(wanted.toLowerCase(), name.toLowerCase()) };
    })
    .sort((a, b) => a.away - a.shared * 4 - (b.away - b.shared * 4) || a.name.localeCompare(b.name))
    .slice(0, count)
    .map((found) => found.name);
}

export const nearestOperations = (server: Server, name: string): string[] =>
  nearest(name, [...byName[server].keys()]);
