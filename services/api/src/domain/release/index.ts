/**
 * What the handlers and the jobs call of the release rule. The two ports are in `port.ts`, and the pipeline
 * calls them. A handler makes its desk with `deskOf(ctx)`, a job with `deskFor(call, ports.machines, hard)`.
 */
export { approvalLink } from './answers.ts';
export { approverRule, mayNotApprove, type NeedsYes, standsBehind } from './approvers.ts';
export { type Desk, deskFor, deskOf } from './desk.ts';
export { type LeavesFrom, pauseOn } from './pauses.ts';
export { holdsMessage, inputHash, payloadHash, shownHash } from './payload.ts';
export {
  isInOwnThread,
  type Pacing,
  type Place,
  postsAs,
  readPlace,
  readPlaces,
  tierOn,
} from './place.ts';
export { approvePlatform, platformOwner, rejectPlatform } from './platform.ts';
export { approvedAsWritten } from './proposals.ts';
export {
  type AboutRequest,
  cancelAbout,
  cancelApproval,
  giveApproval,
  newerVersion,
  sendBackApproval,
  showsHash,
} from './requests.ts';
export { type ApprovalRow, isSilent, type Reading, type WaitsBecause } from './rows.ts';
export { readScope, scopeFingerprint, scopeSentence, standingScopes } from './scope.ts';
export {
  beginSending,
  type Leave,
  markRefused,
  markSent,
  mayLeave,
  messageMayLeave,
} from './sender.ts';
export { promotes } from './slots.ts';
export {
  capCeiling,
  declineStanding,
  describeScope,
  describeStanding,
  endStanding,
  giveStanding,
  markRuleRead,
  type Proposal,
  pauseStanding,
  proposeStanding,
  readStanding,
  renewStanding,
  resumeStanding,
  type ScopeInput,
  setExamples,
  type Tighter,
  tightenStanding,
} from './standing.ts';
export { type StandingRow, spend } from './standing-stop.ts';
export { finishReading, giveUpReading, type ReadVersion, recheckWaiting } from './step.ts';
export { expireStanding, type Swept, sweepReleases } from './timers.ts';
export { countMiss, pauseAutopost, pauseWhereGiverGone, tripStanding, wouldPauseUnder } from './trips.ts';
