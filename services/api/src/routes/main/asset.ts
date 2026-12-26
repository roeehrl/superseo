import contracts from '@superseo/api-contract/ops/main/asset';
import { mainRoutes, unbuilt } from '../../declare.ts';

export default mainRoutes(contracts, {
  'asset.list': unbuilt,
  'asset.get': unbuilt,
  'asset.save': unbuilt,
  'asset.capture_plan_get': unbuilt,
  'asset.capture_plan_save': unbuilt,
  'asset.capture_start': unbuilt,
  'asset.remove': unbuilt,
});
