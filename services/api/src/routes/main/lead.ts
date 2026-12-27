import contracts from '@superseo/api-contract/ops/main/lead';
import { mainRoutes } from '../../declare.ts';
import { adding } from './lead/add.ts';
import { closing } from './lead/close.ts';
import { facts } from './lead/facts.ts';
import { people } from './lead/people.ts';
import { reading } from './lead/read.ts';
import { records } from './lead/records.ts';
import { stages } from './lead/stage.ts';
import { update } from './lead/update.ts';

export default mainRoutes(contracts, {
  ...reading,
  ...adding,
  ...update,
  ...people,
  ...facts,
  ...stages,
  ...closing,
  ...records,
});
