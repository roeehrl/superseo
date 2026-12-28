/**
 * What the operations of `product` and `audience` share.
 *
 *   findProduct, mustBeInUse, about     the row of a product, the refusal of an archived one, its record in events
 *   showRows, showProduct               `productRowSchema` and `productSchema` of the contract
 *   createProduct, learn, costOfLearning, stayRegistered     registering, and the Learner (21 section 2)
 *   recognized links                    readLinks, likelyType
 *   versionsOf, newestProfiles          the rows of `product_profile`, the newest first
 *   heldProfiles                        the version that speaks for a product: the confirmed one before a proposal
 *   placesIn, writtenFromOf             where a line, a description or an audience was read
 *   questionsOf, claimsOf, stored...    what its JSON columns hold. A writer parses with the same schemas
 *   showProfile, showVersion, showQuestion, namesOfProfiles     `productProfileSchema` and its parts
 *   askedWindow                         the window of a call, as the metrics take it
 *   roseOf, readSurfaces                what the exposure rose is read from, and its readings
 *   drawDiagram                         the five drawings
 *   findAudience, showAudience(s)       `audienceSchema`
 *   lockAudience                        the row for a change, behind the lock of its product
 *   confirmAudience, mayRemoveAudience, removeAudience     the yes to an audience, and what holds on to one
 *   endStandingFor                      the end of the standing approvals that name another rule of it
 *   saveProfile, answerQuestion         a new version of the profile, and an answer in the newest one
 *   proposedNow                         what waits for that act, with its fingerprint
 *   toConfirm, confirmWords, costOfPlanStart, confirmProfile     the one act that confirms a profile with what it proposes
 *   holdTasks, goOn, heldByPause        the pause of a product (21 section 4)
 *   mayArchive, whatEnds, endWork       what an archive refuses and what it ends
 *   mustBeArchived, whatGoes, deleteWords, deleteProduct     the deletion, by `app.delete_product`
 */
export {
  type Audience,
  aboutAudience,
  confirmAudience,
  endStandingFor,
  findAudience,
  lockAudience,
  mayRemoveAudience,
  removeAudience,
  showAudience,
  showAudiences,
} from './audiences.ts';
export { confirmProfile, confirmWords, costOfPlanStart, proposedNow, toConfirm } from './confirm-profile.ts';
export { deleteProduct, deleteWords, mustBeArchived, whatGoes } from './delete.ts';
export { drawDiagram, roseOf } from './diagram/index.ts';
export { about, findProduct, mustBeInUse, type Product, some } from './find.ts';
export { costOfLearning, createProduct, learn, stayRegistered } from './learn.ts';
export { freeKey, keyOfName, type LikelyType, likelyType, readLinks } from './links.ts';
export {
  claimsOf,
  heldProfiles,
  isAnswered,
  namesOfProfiles,
  newestProfiles,
  type Profile,
  placesIn,
  questionsOf,
  type StoredClaim,
  type StoredQuestion,
  showProfile,
  showQuestion,
  showVersion,
  storedAlternativeSchema,
  storedClaimSchema,
  storedQuestionSchema,
  storedQuoteSchema,
  storedWrittenFromSchema,
  versionsOf,
  writtenFromOf,
} from './profile.ts';
export { answerQuestion, saveProfile } from './save-profile.ts';
export { showProduct, showRows, surfacesOfProduct } from './show.ts';
export {
  countWords,
  endWork,
  goOn,
  heldByPause,
  holdTasks,
  mayArchive,
  whatEnds,
} from './stop.ts';
export {
  type AskedWindow,
  askedWindow,
  firstReadingOn,
  type Rose,
  readSurfaces,
  surfaceNames,
  surfacesOf,
} from './surfaces.ts';
