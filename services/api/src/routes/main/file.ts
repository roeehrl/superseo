import contracts from '@superseo/api-contract/ops/main/file';
import { mainRoutes, unbuilt } from '../../declare.ts';

export default mainRoutes(contracts, {
  'file.list': unbuilt,
  'file.get': unbuilt,
  'file.upload_start': unbuilt,
  'file.delete': unbuilt,
});
