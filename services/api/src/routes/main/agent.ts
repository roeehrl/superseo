import contracts from '@superseo/api-contract/ops/main/agent';
import { mainRoutes } from '../../declare.ts';
import change from './agent/change.ts';
import directive from './agent/directive.ts';
import note from './agent/note.ts';
import read from './agent/read.ts';

export default mainRoutes(contracts, { ...read, ...change, ...directive, ...note });
