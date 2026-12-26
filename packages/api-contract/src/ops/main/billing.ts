/** `billing` of the main registry: The plan and its invoices. Built in phase 9 */
import { mainContracts, unbuiltContract } from '../contract.ts';

export default mainContracts('billing', {
  'billing.get': unbuiltContract,
  'billing.invoice_list': unbuiltContract,
  'billing.portal_open': unbuiltContract,
  'billing.plan_change': unbuiltContract,
  'billing.cancel': unbuiltContract,
});
