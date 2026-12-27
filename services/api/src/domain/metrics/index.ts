/**
 * Numbers with their lineage. Chapter 15.
 *
 *   windowOf, daysBefore                  windows of days
 *   readReference, parseReference, writeReference   the lineage reference of a value
 *   subjectsOf, checkMetrics, placeOf     which metrics of which products
 *   readValues, readOne, valuesOf         the numbers. Every number that is shown comes from here
 *   lineageOf                             what stands behind one
 *   marksIn, marksPage, showMarks, breakBetween, updateThatFreezes   the marks
 *   findSource, showSources, missingSources, countStandings, scheduleOf, nextRun   the sources
 *   selectRuns, showRuns                  the runs of the collectors
 *   sourceName, collectorEntry, showDefinition   the catalog
 *
 * Beside this file: `search.ts` for what a search engine counted, `queries.ts` for the groups of queries, `links.ts`
 * for the earned links, `insights.ts` and `evidence.ts` for insights, `checks.ts`, `export.ts` and `cursor.ts`.
 */
export { collectorEntry, definitionKey, showDefinition, sourceName } from './catalog.ts';
export { lineageOf } from './lineage.ts';
export {
  breakBetween,
  type Mark,
  markPlaceSchema,
  marksIn,
  marksPage,
  showMarks,
  updateThatFreezes,
} from './marks.ts';
export { parseReference, type Reference, readReference, writeReference } from './reference.ts';
export { isBrowserSource, type RunRow, selectRuns, showRuns } from './runs.ts';
export {
  type ConnectionFacts,
  connectionsOf,
  countStandings,
  findSource,
  isUsable,
  missingSources,
  needsConnection,
  nextRun,
  providerName,
  type SourceRecord,
  scheduleOf,
  showSources,
} from './sources.ts';
export { checkMetrics, placeOf, subjectsOf } from './subjects.ts';
export type { Read, Value } from './types.ts';
export { dimensionKey, readOne, readValues, valuesOf } from './values.ts';
export {
  daysBefore,
  lastDays,
  lengthOf,
  timeZoneOf,
  type Window,
  windowOf,
  windowOfReference,
} from './window.ts';
