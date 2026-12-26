/** `product` of the main registry: Registered products and their profiles */
import { mainContracts, unbuiltContract } from '../contract.ts';

export default mainContracts('product', {
  'product.list': unbuiltContract,
  'product.get': unbuiltContract,
  'product.register': unbuiltContract,
  'product.links_check': unbuiltContract,
  'product.diagram_get': unbuiltContract,
  'product.update': unbuiltContract,
  'product.learn': unbuiltContract,
  'product.profile_get': unbuiltContract,
  'product.profile_save': unbuiltContract,
  'product.question_answer': unbuiltContract,
  'product.profile_confirm': unbuiltContract,
  'product.pause': unbuiltContract,
  'product.resume': unbuiltContract,
  'product.archive': unbuiltContract,
  'product.restore': unbuiltContract,
  'product.delete': unbuiltContract,
});
