import contracts from '@superseo/api-contract/ops/main/chat';
import { mainRoutes, unbuilt } from '../../declare.ts';

export default mainRoutes(contracts, {
  'chat.thread_list': unbuilt,
  'chat.thread_get': unbuilt,
  'chat.thread_open': unbuilt,
  'chat.send': unbuilt,
  'chat.thread_share': unbuilt,
  'chat.thread_unshare': unbuilt,
  'chat.thread_archive': unbuilt,
  'chat.thread_delete': unbuilt,
});
