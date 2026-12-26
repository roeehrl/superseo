import contracts from '@superseo/api-contract/ops/main/decision';
import { mainRoutes, unbuilt } from '../../declare.ts';

export default mainRoutes(contracts, {
  'decision.list': unbuilt,
  'decision.undo': unbuilt,
});
