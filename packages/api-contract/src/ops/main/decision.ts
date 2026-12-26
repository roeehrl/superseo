/** `decision` of the main registry: New group (chapter 28). What waits for a person's decision, and what was decided when nobody answered */
import { mainContracts, unbuiltContract } from '../contract.ts';

export default mainContracts('decision', {
  'decision.list': unbuiltContract,
  'decision.undo': unbuiltContract,
});
