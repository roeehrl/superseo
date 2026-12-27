/**
 * What the operations of `plan`, `campaign` and `revision` share.
 *
 *   showPlan                          `plan.get`
 *   findPlan, openPlan                the row of a product's plan. The second makes it with its first version
 *   recordPlanChange                  writes down what was done to an item, in the version of whoever did it
 *   earlierVersions, currentVersion, showVersion, makerOf     the versions of a plan
 *   findItem, showItems, showItemFull, aboutItem     a plan item: its row, `planItemSchema`, `planItemFullSchema`
 *   proposeItem, reviseItem           a new item, and a change of one that waits
 *   findCampaign, showCampaigns, showCampaignFull, aboutCampaign     the same for a campaign
 *   saveCampaign, confirmCampaign     a campaign that is made or changed, and the yes to it. `apply-revision.ts` has
 *                                     what a revision does to it, and the way back from one that was undone
 *   findRevision, showRevisions, showRevisionFull, aboutRevision     the same for a revision
 *   proposeRevision                   a new revision, in the place of an open one on its subject
 *   acceptItem, disputeItem, withdrawItem, closeItem     the answers to an item and its ends
 *   replan, costOfPlanning            the Planner now, on the whole plan or one item, and the budget of that run
 *   pauseCampaign, resumeCampaign, finishCampaign, discardCampaign, discardWords     the states of a campaign
 *   acceptRevision, rejectRevision, discussRevision     the answers to a revision
 *   itemDisputed, campaignPaused      why a task is held (`held-work.ts`)
 *   gatesInPlaces, placeKey           what the plan waits for before a product goes to a place
 *   showWaiting, wasUndone            the fields of a decision that waits, and whether a person took it back
 *   runOf, proposerOf                 the run that proposes, and who proposed a record
 */
export { confirmCampaign, saveCampaign } from './campaign-save.ts';
export {
  discardCampaign,
  discardWords,
  finishCampaign,
  pauseCampaign,
  resumeCampaign,
} from './campaign-state.ts';
export {
  aboutCampaign,
  type CampaignRow,
  findCampaign,
  showCampaignFull,
  showCampaigns,
} from './campaigns.ts';
export { acceptItem, closeItem, disputeItem, withdrawItem } from './decide-item.ts';
export { acceptRevision, discussRevision, rejectRevision } from './decide-revision.ts';
export { campaignPaused, itemDisputed } from './held-work.ts';
export { aboutItem, findItem, type ItemRow, showItemFull, showItems } from './items.ts';
export { threadsOf } from './names.ts';
export { gatesInPlaces, placeKey } from './place-gates.ts';
export { showPlan } from './plan.ts';
export {
  currentVersion,
  earlierVersions,
  findPlan,
  makerOf,
  openPlan,
  type PlanRow,
  recordPlanChange,
  showVersion,
} from './plan-row.ts';
export { proposeItem, reviseItem } from './propose-item.ts';
export { proposeRevision } from './propose-revision.ts';
export { costOfPlanning, replan } from './replan.ts';
export {
  aboutRevision,
  findRevision,
  type RevisionRow,
  restsOn,
  showRevisionFull,
  showRevisions,
} from './revisions.ts';
export { proposerOf, runOf } from './run.ts';
export { showWaiting, wasUndone } from './waiting.ts';
