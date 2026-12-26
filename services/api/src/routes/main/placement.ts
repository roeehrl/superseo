import contracts from '@superseo/api-contract/ops/main/placement';
import { mainRoutes, unbuilt } from '../../declare.ts';

export default mainRoutes(contracts, {
  'placement.list': unbuilt,
  'placement.get': unbuilt,
  'placement.record': unbuilt,
  'placement.verify': unbuilt,
  'placement.check': unbuilt,
  'placement.removal_record': unbuilt,
  'placement.send_retry': unbuilt,
  'placement.reply_list': unbuilt,
  'placement.export': unbuilt,
});
