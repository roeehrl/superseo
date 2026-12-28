import contracts from '@superseo/api-contract/ops/main/sample';
import { mainRoutes } from '../../declare.ts';
import { answers } from './sample/answers.ts';
import { queries } from './sample/queries.ts';
import { rounds } from './sample/rounds.ts';
import { set } from './sample/set.ts';

export default mainRoutes(contracts, { ...set, ...rounds, ...answers, ...queries });
