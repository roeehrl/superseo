/**
 * What the operations about shared knowledge share, on both servers. Chapters 16 and 18b section 5.12.
 *
 *   items, findItem, contentOf          an item with what last happened to it, and the part a proposal can change
 *   knowledgeSurfaces, productTypes    the closed lists, for the routes of the admin server
 *   readContent, diffOf, stored         `knowledge_versions`: its content and its difference
 *   readVersions, readSources           the versions and the sources of items
 *   showSource                          a source without its quote, which goes to `outside`
 *   ownItems, visibleItems, sayOf       the items as an organization has them, and as its level shows them
 *   showOwnRows, showOwnItem            `knowledge.list`, `knowledge.search` and `knowledge.get` of the main server
 *   showAdminItems, showAdminItem       the same on the admin server
 *   knowledgeCaptureKey                 where the copy stands of a page that a research run read
 *   touchesOf                           how much rests on items, over all organizations, as counts
 *   findProposal, diffOfProposal        a proposal of the platform and what it would change
 *   needsComparison                     whether it has to win a comparison before it is approved
 *   showProposalRows, showProposal      `review.list` and `review.get`
 *   saySo, takeBack                     a pin or a veto, and what it does to the plans
 *   propose, approve, reject, rollBack  the review queue, with `would...` for what a call would do
 *   retireNow                           `knowledge.retire_now`
 *   searchItems, vectorOf               `knowledge.search`: by meaning, or by the words
 *   nextResearch                        the research run that is due next
 *   holdVetoed                          keeps back a task that was let go while its organization vetoes its basis
 *   carryKnowledge                      what a decision means in one organization, for the job `knowledge.apply_change`
 */
export { showAdminItem, showAdminItems, type Touches, touchesOf } from './admin.ts';
export { knowledgeCaptureKey } from './captures.ts';
export {
  approve,
  propose,
  reject,
  retireNow,
  rollBack,
  wouldApprove,
  wouldRetire,
  wouldRollBack,
} from './decide.ts';
export {
  contentOf,
  diffOf,
  findItem,
  type ItemRow,
  items,
  knowledgeSurfaces,
  playbooksOf,
  productTypes,
  readContent,
  readSources,
  readVersions,
  showDiff,
  showSource,
  sourceName,
  stored,
  supportOf,
} from './item.ts';
export {
  type OwnRow,
  ownItems,
  productAsked,
  type Say,
  sayOf,
  showOwnItem,
  showOwnRows,
  stillPlanned,
  visibleItems,
} from './own.ts';
export { type CarriedKnowledge, carryKnowledge, holdVetoed, vetoedReason } from './plans.ts';
export {
  diffOfProposal,
  evidenceOf,
  findProposal,
  itemIdsOf,
  needsComparison,
  type StoredProposal,
  showProposal,
  showProposalRefs,
  showProposalRows,
  sourceInSql,
  waitingStates,
} from './proposals.ts';
export { nextResearch } from './research.ts';
export { saySo, takeBack } from './say.ts';
export { searchItems, vectorOf } from './search.ts';
