import contracts from '@superseo/api-contract/ops/main/source';
import { mainRoutes } from '../../declare.ts';
import audits from './source/audits.ts';
import installs from './source/installs.ts';
import pageSets from './source/page-sets.ts';
import pages from './source/pages.ts';
import pullRequests from './source/pull-requests.ts';
import repository from './source/repository.ts';
import sources from './source/sources.ts';
import trials from './source/trials.ts';

export default mainRoutes(contracts, {
  ...sources,
  ...audits,
  ...pages,
  ...pageSets,
  ...pullRequests,
  ...repository,
  ...installs,
  ...trials,
});
