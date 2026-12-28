/**
 * The agent types with the platform's instructions. Chapter 22 section 1.3. They belong to the agents
 * package, which stands on this one, so its files are read by their path.
 */
import { loadDefinitions } from '../../../packages/agents/src/load.ts';
import { agentSeed } from '../../../packages/agents/src/seed.ts';
import type { Seed } from '../src/seed.ts';

const seed: Seed = async (trx) => agentSeed(await loadDefinitions())(trx);
export default seed;
