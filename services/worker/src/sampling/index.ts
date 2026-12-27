/** Asking the answer engines, and reading the places of a product on a results page. Chapters 09, 10, 11 and 15. */
export {
  type AnswerEngine,
  type Answered,
  type ApiEngine,
  type AskedAnswer,
  apiEngine,
  type BrowserEngine,
  browserEngine,
  type FailedReason,
  type KeptAnswer,
  type Question,
  type Source,
  type ThroughApi,
  type ThroughBrowser,
} from './engine.ts';
export {
  type HowRead,
  type Kept,
  keepFailure,
  keepReading,
  type Reading,
  type Standing,
  standingOf,
  type ToKeep,
  type TrackedQuery,
  trackedQuery,
} from './keep.ts';
export { type Engines, loadEngines } from './load.ts';
export {
  isAsAsked,
  isOwn,
  type ResultsPage,
  readResults,
  resultsAddress,
  resultsPageVersion,
} from './results-page.ts';
