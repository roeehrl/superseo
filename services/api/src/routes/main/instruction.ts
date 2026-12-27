import contracts from '@superseo/api-contract/ops/main/instruction';
import { mainRoutes } from '../../declare.ts';
import cases from './instruction/cases.ts';
import read from './instruction/read.ts';
import serve from './instruction/serve.ts';
import write from './instruction/write.ts';

export default mainRoutes(contracts, {
  ...read,
  ...write,
  ...serve,
  ...cases,
});
