import contracts from '@superseo/api-contract/ops/main/thread';
import { mainRoutes, unbuilt } from '../../declare.ts';

export default mainRoutes(contracts, {
  'thread.list': unbuilt,
  'thread.get': unbuilt,
  'thread.kind_set': unbuilt,
  'thread.reply_draft': unbuilt,
  'thread.reply_send': unbuilt,
  'thread.close': unbuilt,
});
