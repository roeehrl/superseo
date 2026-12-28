import contracts from '@superseo/api-contract/ops/main/budget';
import { mainRoutes } from '../../declare.ts';
import { quota } from './budget/quota.ts';
import { change } from './budget/set.ts';
import { spend } from './budget/spend.ts';

export default mainRoutes(contracts, { ...spend, ...quota, ...change });
