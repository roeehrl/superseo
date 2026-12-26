import contracts from '@superseo/api-contract/ops/main/product';
import { mainRoutes, unbuilt } from '../../declare.ts';

export default mainRoutes(contracts, {
  'product.list': unbuilt,
  'product.get': unbuilt,
  'product.register': unbuilt,
  'product.links_check': unbuilt,
  'product.diagram_get': unbuilt,
  'product.update': unbuilt,
  'product.learn': unbuilt,
  'product.profile_get': unbuilt,
  'product.profile_save': unbuilt,
  'product.question_answer': unbuilt,
  'product.profile_confirm': unbuilt,
  'product.pause': unbuilt,
  'product.resume': unbuilt,
  'product.archive': unbuilt,
  'product.restore': unbuilt,
  'product.delete': unbuilt,
});
