import contracts from '@superseo/api-contract/ops/main/store';
import { mainRoutes } from '../../declare.ts';
import experiments from './store/experiments.ts';
import listings from './store/listings.ts';
import reviews from './store/reviews.ts';
import terms from './store/terms.ts';

export default mainRoutes(contracts, {
  ...listings,
  ...terms,
  ...reviews,
  ...experiments,
});
