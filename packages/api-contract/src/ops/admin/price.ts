/** `price` of the admin registry: Prices and cost */
import { adminContracts, unbuiltContract } from '../contract.ts';

export default adminContracts('price', {
  'price.list': unbuiltContract,
  'price.set': unbuiltContract,
  'price.usage': unbuiltContract,
});
