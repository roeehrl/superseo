/** Collected numbers with their lineage. Chapter 15, chapter 09 section 7. */
import contracts from '@superseo/api-contract/ops/main/metric';
import { mainRoutes } from '../../declare.ts';
import checks from './metric/checks.ts';
import paid from './metric/paid.ts';
import recorded from './metric/recorded.ts';
import search from './metric/search.ts';
import sources from './metric/sources.ts';
import values from './metric/values.ts';

export default mainRoutes(contracts, {
  ...values,
  ...sources,
  ...paid,
  ...recorded,
  ...checks,
  ...search,
});
