/** `weekly`: the weekly review. Chapter 28 section 7, chapter 21 section 28. */
import contracts from '@superseo/api-contract/ops/main/weekly';
import { mainRoutes } from '../../declare.ts';
import { closeWeek, readWeek } from '../../domain/releases/index.ts';

export default mainRoutes(contracts, {
  // `opens` keeps when a person opened the week for the first time. It is a log of who read what, like the access log.
  'weekly.get': { leaves_log: true, run: readWeek },
  'weekly.close': { run: closeWeek },
});
