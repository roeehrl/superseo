import contracts from '@superseo/api-contract/ops/main/event';
import { mainRoutes, unbuilt } from '../../declare.ts';

export default mainRoutes(contracts, {
  'event.cursor_get': unbuilt,
  'event.list': unbuilt,
  'event.webhook_list': unbuilt,
  'event.webhook_save': unbuilt,
  'event.webhook_test': unbuilt,
  'event.webhook_resume': unbuilt,
  'event.webhook_delivery_list': unbuilt,
  'event.webhook_remove': unbuilt,
});
