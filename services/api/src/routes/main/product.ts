import contracts from '@superseo/api-contract/ops/main/product';
import { mainRoutes } from '../../declare.ts';
import { change } from './product/change.ts';
import { lifecycle } from './product/lifecycle.ts';
import { profile } from './product/profile.ts';
import { read } from './product/read.ts';

export default mainRoutes(contracts, { ...read, ...change, ...profile, ...lifecycle });
