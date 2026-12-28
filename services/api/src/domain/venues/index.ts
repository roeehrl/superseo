/**
 * What the operations of `venue` share, on both servers. Chapters 13, 16 section 12 and 27 section 6.
 *
 *   findEntry, refOf, venueDiffShape     a rulebook entry, how a place is named, and the shape of a change's diff
 *   placeOf, placesOf, routeInForce      an entry as it holds for the organization: routes, tier, pacing, pause
 *   heldFor                              the routes and the tier there for one account
 *   limitsOf, paceLeft, autopostPace     the pace in a place, what is left of it, and half of it
 *   showVenues, showVenue, autopostSite  `venue.list` and `venue.get`
 *   showOverride, tighten                the organization's override, and what an admin makes stricter
 *   findTie, showTie, tiesOf, setTie     a product's tie to a place
 *   searchPlace, sourceOf                searching a place by its listening route
 *   showListening, setListening          what is listened for there
 *   reportEntry, askForPlace, requestsOf what is asked of the platform, and what became of it
 *   sayAutopost, setAutopost             "Let the platform post here as me", for one account in one place
 *   readAddress                          which conversation an address is, and in which place
 *   listOpportunities, showOpportunity,  the conversations that were found, and the shapes of `reasons` and `risks`
 *     showWhole, reasonsShape, risksShape
 *   addConversation, dismissConversation, queueConversation, queueActsOn, whyNotQueued
 *   listListings, askToCheck, listingFactsShape   the product's entries in directories, registries and lists
 *   listingKinds, listingKindOf, expectListing    which work and which place has such an entry, and its first row
 *   readPlaceIn, pageIn                  pages of a list that is not the newest first
 *   showAdminRows, showAdminVenue, ...   the rulebook of the admin app, its checks and the changes that wait
 *   propose, approveChange, rejectChange a change of an entry from its proposal to its decision
 *   comparedWith, columnsOf              whether a change is stricter, and its values as the table takes them
 *   carryChange                          what a change means in one organization, for the job `venue.apply_change`
 */
export {
  captureFolder,
  datedChanges,
  findChange,
  pageReadShape,
  showAdminRows,
  showAdminVenue,
  showAskedOf,
  showChecks,
  showProposals,
  showReports,
  waitingChanges,
} from './admin.ts';
export { queueActsOn, queueConversation, whyNotQueued } from './answer.ts';
export { sayAutopost, setAutopost } from './autopost.ts';
export {
  approveChange,
  checkCostMost,
  type Decided,
  propose,
  rejectChange,
  sayApprove,
  waitingChange,
} from './changes.ts';
export { columnsBefore, columnsOf, comparedWith } from './columns.ts';
export { type Carried, carryChange } from './consequences.ts';
export { type Address, readAddress } from './conversation.ts';
export { pageIn, readPlaceIn } from './cursor.ts';
export {
  changedFields,
  changedFrom,
  type Entry,
  findEntry,
  refOf,
  type VenueDiff,
  type Verification,
  venueDiffShape,
  verificationOf,
} from './entry.ts';
export { addConversation, dismissConversation } from './found.ts';
export { setListening, showListening } from './listening.ts';
export { expectListing, listingKindOf, listingKinds } from './listing-row.ts';
export {
  askToCheck,
  findListing,
  listingFactsShape,
  listListings,
  rulesOf,
  showListing,
} from './listings.ts';
export {
  freshnessOf,
  listOpportunities,
  reasonsShape,
  risksShape,
  showOpportunity,
  showWhole,
} from './opportunities.ts';
export { type Held, heldFor, placeOf, placesOf, routeInForce, showOverride, tierHeld } from './override.ts';
export { autopostPace, limitsOf, paceLeft } from './pacing.ts';
export {
  askForPlace,
  plainAddress,
  queueCheckOf,
  readAgainAfter,
  reportEntry,
  requestsOf,
  showRequest,
} from './requests.ts';
export { autopostSite, showVenue, showVenues } from './rows.ts';
export { searchPlace } from './search.ts';
export { sourceOf } from './sources.ts';
export { findTie, setTie, showTie, tiesOf } from './ties.ts';
export { tighten } from './tighten.ts';
