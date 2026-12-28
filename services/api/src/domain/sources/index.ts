/**
 * What the operations of `source` and others share.
 *
 *   recognizeLink(text)                 what a pasted link is, from its address alone
 *   reach(ctx, link)                    whether it answers. For a READ such as `product.links_check`
 *   storeSource(ctx, { product_id, from })     makes a source, for `source.add` and `product.register`
 *   markRead(call, sourceId, reading)   how a reading went, and the mark on the facts when it says something else
 *   recordAudit(call, machines, audit)  stores what an Auditor returned. As the product's supervisor
 *   recordAuditRun(call, machines, runId)      the same from what the run stored, for whoever ends a run
 *
 * For the jobs that ask GitHub, the IndexNow engines and the coding agents. Each `...To...` answers what is
 * asked, or null when nothing waits, and each `record...` stores the answer:
 *   send.pull_request     pullRequestToOpen, recordPullRequest, recordReplaced, refuseRepository
 *   placement.verify      recordMerged, once GitHub says that a person merged one
 *   send.release_draft    releaseDraftToSave, recordReleaseDraft, refuseRepository
 *   send.labels           labelsToSet, recordLabels
 *   send.indexnow         indexNowToSubmit, recordIndexNow
 *   trial.run             trialAgents, installInstruction, trialMostMicros
 */
export {
  type AuditToRecord,
  enginesOf,
  everFailed,
  everFailedInSql,
  type Finding,
  findingsOf,
  hasSourceInSql,
  type RecordedAudit,
  type ReturnedFinding,
  recordAudit,
  recordAuditRun,
  runningAudit,
  showAudit,
  showFindings,
} from './audits.ts';
export { historyOf } from './history.ts';
export {
  askIndexNow,
  indexNowToSubmit,
  keyFile,
  type Notice,
  type NoticeToSubmit,
  noticesOf,
  type OwnSite,
  pauseMs,
  recordIndexNow,
  sitesOf,
  toldLately,
  touchedBy,
} from './indexnow.ts';
export {
  listingAddress,
  plainAddress,
  recognizeLink,
  repositoryAddress,
  repositoryPattern,
  whatIs,
} from './links.ts';
export {
  indexedInSql,
  type PageWindow,
  pagesByClicks,
  pageTotals,
  queriesOf,
  type SitePage,
  showPages,
  showWindow,
  sixWindows,
  windowOf,
} from './pages.ts';
export {
  changesOf,
  checkLeftAlone,
  mayOpen,
  openMost,
  type PullRequestFilter,
  type PullRequestToOpen,
  pullRequestToOpen,
  readPullRequests,
  recordMerged,
  recordPullRequest,
  recordReplaced,
  showPullRequests,
} from './pull-requests.ts';
export { dataOf, logReading, longestText, type Reachable, reach, readSource } from './reach.ts';
export {
  askRepository,
  type Draft,
  type DraftVersion,
  findDraft,
  namedRepository,
  type OwnRepository,
  ownRepository,
  readyVersion,
  refuseRepository,
  taskIsOpen,
} from './repository.ts';
export {
  type LabelChanges,
  labelChanges,
  labelChangesOf,
  labelsToSet,
  recordLabels,
  recordReleaseDraft,
  releaseDraftToSave,
  type ToWrite,
} from './repository-writes.ts';
export { type PageSet, showPageSets } from './sets.ts';
export { findSource, mustBeThere, nameOf, showProduct, showSource, showSources, workOn } from './show.ts';
export {
  markFacts,
  markRead,
  type Reading,
  type SeenRepository,
  type Source,
  type SourceToStore,
  seenRepository,
  storeSource,
  whyUnseen,
} from './store.ts';
export {
  checkCommandOf,
  installInstruction,
  showTrials,
  startingAgents,
  type Trial,
  type TrialKind,
  trialAgent,
  trialAgents,
  trialEstimate,
  trialMostMicros,
  trialStateInSql,
} from './trials.ts';
