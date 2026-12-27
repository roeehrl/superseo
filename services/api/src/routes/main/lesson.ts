import contracts from '@superseo/api-contract/ops/main/lesson';
import { mainRoutes } from '../../declare.ts';
import decide from './lesson/decide.ts';
import propose from './lesson/propose.ts';
import read from './lesson/read.ts';

export default mainRoutes(contracts, {
  ...read,
  ...propose,
  ...decide,
});
