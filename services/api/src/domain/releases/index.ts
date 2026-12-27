/**
 * Approvals, standing approvals, decisions and the weekly review, for the groups `approval`, `standing`, `decision`
 * and `weekly`, and for the other areas that show one of them. The rules themselves are in `domain/release`.
 *
 *   listApprovals, readApproval, showApprovals     a row of `approvals` as `approval.list` and `approval.get` have it
 *   askForRelease, releaseApproved                 the item of `approval.request`, and what its yes sets off
 *   buildTextPayload, wantedOf                     the payload built again, which the sender holds against the stored one
 *   listStandings, readStandingApproval, showStanding   a standing approval, in a list and whole
 *   findApproval, findStanding                     one row, in the scope of the caller
 *   wouldApprove, approve, sendBack, cancel        the decisions about one item
 *   propose, wouldGive, give, decline              the changes of a proposal
 *   wouldRenew, renew, tighten, pause, end, wouldResume, resume   the changes of one that was given
 *   listReleases                                   what left under one, what will, what was stopped, what was held
 *   previewScope, pickExamples, showExamples       what a scope would do, and its three drafts
 *   fillExamples, fillOpenProposals                the drafts that an open proposal lacked, once they passed their checks
 *   checkPossible, heldBy                          why a scope is no longer possible, and what a send waits for now
 *   scopeInput, capsGiven, storedScope, shownScope the scope as the API has it and as it is stored
 *   pageOfDecisions, showDecisions, decisionId, readDecisionId   decisions and their ids
 *   undo                                           one that was taken by default waits for a person again
 *   weekFor, readWeek, keepOpened, closeWeek       the week of a review
 *   approversOf, callerMayApprove, leftUntil       who may say yes, and until when a person left it
 */
export { findApproval, isTold, type ShownApproval, showApprovals, whyItWaits } from './approvals.ts';
export { approversOf, callerMayApprove } from './approvers.ts';
export { closeWeek } from './close-week.ts';
export { proposedFor, wouldCover } from './covering.ts';
export { approve, cancel, sendBack, wouldApprove } from './decide.ts';
export {
  type DecisionRef,
  decisionId,
  pageOfDecisions,
  readDecisionId,
  type ShownDecision,
  showDecisions,
  waitHours,
} from './decisions.ts';
export {
  examplesOf,
  fillExamples,
  fillOpenProposals,
  missingExamples,
  pickExamples,
  showExamples,
} from './examples.ts';
export { checkPossible, heldBy } from './held-by.ts';
export { leftUntil } from './left-until.ts';
export { listApprovals, listStandings } from './lists.ts';
export { capsGiven, previewScope, scopeInput } from './preview.ts';
export { listReleases } from './release-list.ts';
export {
  askForRelease,
  buildTextPayload,
  releaseApproved,
  requestActsOn,
  type TextPayload,
  type Wanted,
  wantedOf,
} from './request.ts';
export { campaignOf, sentenceOf, shownScope, storedScope } from './scope-words.ts';
export { end, pause, renew, resume, tighten, wouldRenew, wouldResume } from './standing-act.ts';
export { decline, give, propose, wouldGive } from './standing-change.ts';
export { type StandingRef, standingRefs } from './standing-refs.ts';
export { findStanding, readingDesk, type ShownStanding, showStanding, showStandings } from './standings.ts';
export { undo } from './undo.ts';
export { keepOpened, readWeek, type Week, weekFor } from './weekly.ts';
export { readApproval, readStandingApproval } from './whole.ts';
