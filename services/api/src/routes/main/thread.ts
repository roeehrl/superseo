import contracts from '@superseo/api-contract/ops/main/thread';
import { mainRoutes } from '../../declare.ts';
import { answering } from './thread/answer.ts';
import { closing } from './thread/close.ts';
import { reading } from './thread/read.ts';
import { sorting } from './thread/sort.ts';

export default mainRoutes(contracts, { ...reading, ...sorting, ...answering, ...closing });
