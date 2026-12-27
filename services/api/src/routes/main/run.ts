import contracts from '@superseo/api-contract/ops/main/run';
import { mainRoutes } from '../../declare.ts';
import { activity } from './run/activity.ts';
import { change } from './run/change.ts';
import { read } from './run/read.ts';
import { traces } from './run/traces.ts';

export default mainRoutes(contracts, { ...read, ...activity, ...change, ...traces });
