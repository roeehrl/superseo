import contracts from '@superseo/api-contract/ops/main/chat';
import { mainRoutes } from '../../declare.ts';
import keep from './chat/keep.ts';
import read from './chat/read.ts';
import write from './chat/write.ts';

export default mainRoutes(contracts, { ...read, ...write, ...keep });
