import contracts from '@superseo/api-contract/ops/main/org';
import { mainRoutes } from '../../declare.ts';
import { aboutRoutes } from './org/about.ts';
import { deletionRoutes } from './org/deletion.ts';
import { exportRoutes } from './org/exports.ts';
import { logRoutes } from './org/logs.ts';
import { pauseRoutes } from './org/pauses.ts';
import { queryRoutes } from './org/queries.ts';
import { searchRoutes } from './org/search.ts';

export default mainRoutes(contracts, {
  ...aboutRoutes,
  ...searchRoutes,
  ...pauseRoutes,
  ...logRoutes,
  ...queryRoutes,
  ...exportRoutes,
  ...deletionRoutes,
});
