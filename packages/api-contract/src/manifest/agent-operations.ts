/**
 * The fixed operation list of each agent type, derived from the main registry and the agent manifest.
 * Split from `agents.ts` so browser bundles that only need agent metadata do not pull in `mainOperations`.
 */
import { mainOperations } from '../registry/main.generated.ts';
import { mainRoleReaches } from './access.ts';
import { type AgentTypeKey, agentType } from './agents.ts';

type MainOperationName = (typeof mainOperations)[number]['name'];

/**
 * The fixed list of an agent type, for `agent_types.operations`: its `READ` groups written out from the
 * registry, less what its profile removes and what its role does not reach, then the lines the chapter
 * names. In the order of the registry.
 */
export function agentOperations(key: AgentTypeKey): MainOperationName[] {
  const { role, operations } = agentType(key);
  return mainOperations
    .filter((line) => {
      if (operations.named.includes(line.name)) return true;
      if (line.effect !== 'READ' || operations.removed.includes(line.name)) return false;
      if (operations.read_groups !== 'every' && !operations.read_groups.includes(line.group)) return false;
      return line.role === 'signed_in' || mainRoleReaches(role, line.role);
    })
    .map((line) => line.name);
}
