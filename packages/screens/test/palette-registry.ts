/** The registry of either server, as `mcp.operation_list` and `mcp.operation_get` answer it. */
import { levelNeeded } from '@superseo/api-contract/manifest/access';
import { operationMethod, operationPath } from '@superseo/api-contract/ops';
import { isBuiltContract } from '@superseo/api-contract/ops/contract';
import {
  adminOperations,
  callTool,
  canBeReleased,
  mainOperations,
  type OperationEntry,
} from '@superseo/api-contract/registry';
import { contractOf } from '../src/define/app.ts';
import { ok } from '../src/testing/index.ts';
import { adminApp, mainApp } from './frames.tsx';
import { schemaIn } from './palette-inputs.ts';

const servers = {
  main: { app: mainApp, operations: mainOperations },
  admin: { app: adminApp, operations: adminOperations },
} as const;

/** `above`: the lines that the role of the person does not reach. */
export async function registryOf(
  server: 'main' | 'admin',
  names: readonly string[],
  above: readonly string[] = [],
) {
  const { app, operations } = servers[server];
  const lines = (operations as readonly OperationEntry[]).filter(({ name }) => names.includes(name));
  const lineOf = (line: OperationEntry) => ({
    name: line.name,
    group: line.group,
    sentence: line.sentence,
    effect: line.effect,
    release: line.release,
    can_be_released: canBeReleased(line),
    agents: line.agents,
    never: line.agents === 'never' ? { reason: line.never.reason, screen: line.never.screen } : null,
    role: line.role,
    in_role: !above.includes(line.name),
    level: levelNeeded(line, server),
    tool: line.agents === 'never' ? null : callTool(line),
    screen: line.screen,
  });
  const details = new Map<string, object>();
  for (const line of lines) {
    const contract = await contractOf(app, line.name);
    if (!isBuiltContract(contract)) throw new Error(`${line.name} has no contract`);
    details.set(line.name, {
      ...lineOf(line),
      method: operationMethod(line.effect),
      path: operationPath(line),
      workflow_tools: [],
      input_schema: schemaIn(contract.input),
    });
  }
  return {
    'mcp.operation_list': ok({
      items: lines.map(lineOf),
      next_cursor: null,
      total: lines.length,
      groups: [],
    }),
    'mcp.operation_get': ({ name }: { name: string }) => ok(details.get(name)),
  };
}
