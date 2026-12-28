/** The tools of each server, in the order an agent reads them. */
import type { Server } from '@superseo/api-contract/ops';
import { levelReaches, operationOf } from '../catalog.ts';
import { levelOf, namedOperations, type Tool, type ToolSet } from '../tool.ts';
import { adminWorkTools } from './admin.ts';
import { callTools } from './call.ts';
import { fileTools } from './file.ts';
import { pageTools } from './page.ts';
import { waitTools } from './wait.ts';
import { releaseInDirectory, workTools } from './work.ts';

export const prefixes: Readonly<Record<Server, string>> = {
  main: 'superseo_',
  admin: 'superseoadmin_',
};

const listOf = (server: Server): readonly Tool[] => [
  ...(server === 'admin' ? adminWorkTools : workTools),
  ...callTools(server),
  ...waitTools(server),
  ...fileTools(server),
  ...pageTools(server),
];

/**
 * What is wrong with a list of tools against the registry. A server does not start while there is anything
 * (chapter 20 section 11).
 */
export function problemsOf(server: Server, tools: readonly Tool[]): string[] {
  const seen = new Set<string>();
  return tools.flatMap((tool) => {
    const problems: string[] = [];
    if (seen.has(tool.name)) problems.push(`${tool.name} is there twice`);
    seen.add(tool.name);
    for (const name of namedOperations(tool) ?? []) {
      const entry = operationOf(server, name);
      if (entry === undefined) problems.push(`${tool.name} uses ${name}, which is not in the registry`);
      else if (entry.agents === 'never') problems.push(`${tool.name} uses ${name}, which no agent may call`);
      else if (entry.effect === 'DANGER' && tool.effect !== 'act') {
        problems.push(`${tool.name} uses ${name}, and is not marked destructive`);
      }
    }
    return problems;
  });
}

function checked(server: Server, tools: readonly Tool[]): readonly Tool[] {
  const problems = problemsOf(server, tools);
  if (problems.length > 0) throw new Error(`The tools and the registry disagree:\n${problems.join('\n')}`);
  return tools;
}

/** Checked when the module is loaded, which is when a server starts. */
export const toolsOf: Readonly<Record<Server, readonly Tool[]>> = {
  main: checked('main', listOf('main')),
  admin: checked('admin', listOf('admin')),
};

/** Whether a tool can reach `browser.act`. */
export const reachesBrowserAct = (tool: Tool): boolean =>
  namedOperations(tool)?.includes('browser.act') ?? tool.effect === 'act';

/**
 * The main server's set for a public directory: without the tool that can reach `browser.act`, and with no way
 * to ask for a release through the browser.
 */
const directoryTools = checked(
  'main',
  toolsOf.main
    .filter((tool) => !reachesBrowserAct(tool))
    .map((tool) => (tool.name === releaseInDirectory.name ? releaseInDirectory : tool)),
);

/** The tools that a login is shown: those of its level. A Read only login sees none that changes anything. */
export const toolsFor = (server: Server, { level, directory = false }: ToolSet): readonly Tool[] =>
  (directory && server === 'main' ? directoryTools : toolsOf[server]).filter((tool) =>
    levelReaches(level, levelOf(tool, server)),
  );
