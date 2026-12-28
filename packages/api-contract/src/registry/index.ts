/**
 * The two operation registries: chapter 20, generated from docs/design/catalog by
 * `pnpm --filter @superseo/api-contract generate`.
 */
import { adminOperations } from './admin.generated.ts';
import { mainOperations } from './main.generated.ts';
import type { AdminLowestRole, MainLowestRole, OperationEntry } from './types.ts';

export { adminGroups, adminOperations } from './admin.generated.ts';
export { mainGroups, mainOperations } from './main.generated.ts';
export * from './types.ts';

export type MainOperationName = (typeof mainOperations)[number]['name'];
export type AdminOperationName = (typeof adminOperations)[number]['name'];

const mainByName = new Map<string, OperationEntry<MainLowestRole>>(
  mainOperations.map((entry) => [entry.name, entry]),
);
const adminByName = new Map<string, OperationEntry<AdminLowestRole>>(
  adminOperations.map((entry) => [entry.name, entry]),
);

export const isMainOperation = (name: string): name is MainOperationName => mainByName.has(name);
export const isAdminOperation = (name: string): name is AdminOperationName => adminByName.has(name);

export function mainOperation(name: MainOperationName): OperationEntry<MainLowestRole> {
  const entry = mainByName.get(name);
  if (entry === undefined) throw new Error(`Not in the main registry: ${name}`);
  return entry;
}

export function adminOperation(name: AdminOperationName): OperationEntry<AdminLowestRole> {
  const entry = adminByName.get(name);
  if (entry === undefined) throw new Error(`Not in the admin registry: ${name}`);
  return entry;
}

/** Which of the three call tools carries a line (D32). */
export function callTool(entry: OperationEntry): 'read' | 'write' | 'act' {
  return entry.effect === 'READ' ? 'read' : entry.effect === 'WRITE' ? 'write' : 'act';
}

/**
 * Whether a line can answer `released` under a standing approval. A `person` line that can says so in its
 * sentence, with the word `released_under` (chapter 20 section 10, rule 5). `browser.act` can inside a
 * signed-in scope (chapter 20 section 8).
 */
export function canBeReleased(entry: OperationEntry): boolean {
  return (
    entry.release === 'by_state' ||
    (entry.release === 'person' && entry.sentence.includes('`released_under`'))
  );
}
