/** `standing`: scopes that a person approves once. Chapter 28 section 2, chapter 21 section 8.1. */
import contracts from '@superseo/api-contract/ops/main/standing';
import { mainRoutes } from '../../declare.ts';
import {
  decline,
  end,
  give,
  listReleases,
  listStandings,
  pause,
  previewScope,
  propose,
  readStandingApproval,
  renew,
  resume,
  tighten,
  wouldGive,
  wouldRenew,
  wouldResume,
} from '../../domain/releases/index.ts';

export default mainRoutes(contracts, {
  'standing.list': { run: listStandings },
  'standing.get': { run: (ctx, { standing_approval_id }) => readStandingApproval(ctx, standing_approval_id) },
  'standing.preview': { run: previewScope },
  'standing.propose': { run: propose },
  'standing.give': { would: wouldGive, run: give },
  'standing.decline': { run: decline },
  'standing.renew': { would: wouldRenew, run: renew },
  'standing.tighten': { run: tighten },
  'standing.pause': { run: pause },
  'standing.resume': { would: wouldResume, run: resume },
  'standing.end': { run: end },
  'standing.release_list': { run: listReleases },
});
