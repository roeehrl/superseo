/** `event` of the main registry: The event cursor and webhooks */
import { mainContracts, unbuiltContract } from '../contract.ts';

export default mainContracts('event', {
  'event.cursor_get': unbuiltContract,
  'event.list': unbuiltContract,
  'event.webhook_list': unbuiltContract,
  'event.webhook_save': unbuiltContract,
  'event.webhook_test': unbuiltContract,
  'event.webhook_resume': unbuiltContract,
  'event.webhook_delivery_list': unbuiltContract,
  'event.webhook_remove': unbuiltContract,
});
