/** `notification` of the main registry: Notices, their rules and deliveries, and devices */
import { mainContracts, unbuiltContract } from '../contract.ts';

export default mainContracts('notification', {
  'notification.list': unbuiltContract,
  'notification.read_mark': unbuiltContract,
  'notification.pref_get': unbuiltContract,
  'notification.pref_set': unbuiltContract,
  'notification.pref_reset': unbuiltContract,
  'notification.schedule_get': unbuiltContract,
  'notification.schedule_set': unbuiltContract,
  'notification.test_send': unbuiltContract,
  'notification.device_list': unbuiltContract,
  'notification.device_register': unbuiltContract,
  'notification.device_remove': unbuiltContract,
  'notification.rule_list': unbuiltContract,
  'notification.delivery_list': unbuiltContract,
  'notification.snooze': unbuiltContract,
});
