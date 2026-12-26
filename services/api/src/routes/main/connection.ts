import contracts from '@superseo/api-contract/ops/main/connection';
import { mainRoutes, unbuilt } from '../../declare.ts';

export default mainRoutes(contracts, {
  'connection.catalog': unbuilt,
  'connection.list': unbuilt,
  'connection.get': unbuilt,
  'connection.connect': unbuilt,
  'connection.reconnect': unbuilt,
  'connection.check': unbuilt,
  'connection.update': unbuilt,
  'connection.pause': unbuilt,
  'connection.resume': unbuilt,
  'connection.disconnect': unbuilt,
});
