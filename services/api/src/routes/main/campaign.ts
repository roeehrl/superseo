import contracts from '@superseo/api-contract/ops/main/campaign';
import { mainRoutes, unbuilt } from '../../declare.ts';

export default mainRoutes(contracts, {
  'campaign.list': unbuilt,
  'campaign.get': unbuilt,
  'campaign.save': unbuilt,
  'campaign.confirm': unbuilt,
  'campaign.pause': unbuilt,
  'campaign.resume': unbuilt,
  'campaign.finish': unbuilt,
  'campaign.discard': unbuilt,
});
