/** `release` of the admin registry: App releases and runner releases */
import { adminContracts, unbuiltContract } from '../contract.ts';

export default adminContracts('release', {
  'release.list': unbuiltContract,
  'release.get': unbuiltContract,
  'release.record': unbuiltContract,
  'release.runner_publish': unbuiltContract,
  'release.runner_withdraw': unbuiltContract,
});
