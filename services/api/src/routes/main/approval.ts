/** `approval`: requests for a yes, and what left under a standing approval. Chapter 21 section 8, 24 section 7. */
import contracts, { releasePayloadSchema } from '@superseo/api-contract/ops/main/approval';
import { mainRoutes, person } from '../../declare.ts';
import {
  approve,
  askForRelease,
  cancel,
  listApprovals,
  readApproval,
  releaseApproved,
  requestActsOn,
  sendBack,
  wouldApprove,
} from '../../domain/releases/index.ts';

export default mainRoutes(contracts, {
  'approval.list': { run: listApprovals },
  'approval.get': { run: (ctx, { approval_id }) => readApproval(ctx, approval_id) },
  'approval.request': person({
    payload: releasePayloadSchema,
    acts_on: requestActsOn,
    request: askForRelease,
    run: releaseApproved,
  }),
  'approval.cancel': { run: cancel },
  'approval.give': { would: wouldApprove, run: approve },
  'approval.send_back': { run: sendBack },
});
