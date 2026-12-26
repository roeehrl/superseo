import contracts from '@superseo/api-contract/ops/main/lesson';
import { mainRoutes, unbuilt } from '../../declare.ts';

export default mainRoutes(contracts, {
  'lesson.list': unbuilt,
  'lesson.get': unbuilt,
  'lesson.shared_get': unbuilt,
  'lesson.propose': unbuilt,
  'lesson.accept': unbuilt,
  'lesson.reject': unbuilt,
  'lesson.rollback': unbuilt,
});
