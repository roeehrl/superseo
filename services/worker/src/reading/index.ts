/** Reading the web in a job: a page, a session that a job works by itself, and one that an Operator works. */
export { markRead } from '@superseo/api/sources';
export { type OperatorFound, type OperatorRead, type OperatorToAsk, readWithOperator } from './operator.ts';
export { type FromOutside, type PageToRead, type ReadPage, readPage, type UnreadPage } from './page.ts';
export { fetcherName, mayCrawl, rulesFor } from './robots.ts';
export {
  dataOf,
  isLater,
  readWhole,
  type SeenPage,
  type SessionEnd,
  type SessionToWork,
  type Worked,
  type WorkingSession,
  withSession,
} from './session.ts';
