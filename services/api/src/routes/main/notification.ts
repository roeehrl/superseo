import contracts from '@superseo/api-contract/ops/main/notification';
import { mainRoutes, unbuilt } from '../../declare.ts';

export default mainRoutes(contracts, {
  'notification.list': unbuilt,
  'notification.read_mark': unbuilt,
  'notification.pref_get': unbuilt,
  'notification.pref_set': unbuilt,
  'notification.pref_reset': unbuilt,
  'notification.schedule_get': unbuilt,
  'notification.schedule_set': unbuilt,
  'notification.test_send': unbuilt,
  'notification.device_list': unbuilt,
  'notification.device_register': unbuilt,
  'notification.device_remove': unbuilt,
  'notification.rule_list': unbuilt,
  'notification.delivery_list': unbuilt,
  'notification.snooze': unbuilt,
});
