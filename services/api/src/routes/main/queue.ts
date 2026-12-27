import contracts from '@superseo/api-contract/ops/main/queue';
import { mainRoutes } from '../../declare.ts';
import { readCalendar } from '../../domain/tasks_drafts/calendar.ts';
import { readQueue } from '../../domain/tasks_drafts/queue.ts';
import { refreshQueue } from '../../domain/tasks_drafts/refresh.ts';
import { getRunway } from '../../domain/tasks_drafts/runway.ts';

export default mainRoutes(contracts, {
  'queue.get': { run: readQueue },
  'queue.calendar': { run: readCalendar },
  'queue.refresh': { run: refreshQueue },
  'queue.runway_get': { run: getRunway },
});
