import contracts from '@superseo/api-contract/ops/admin/approval';
import { adminRoutes } from '../../declare.ts';
import {
  approveRequest,
  listRequests,
  logRead,
  organizationOfRequest,
  readRequest,
  rejectRequest,
  sayApproval,
} from '../../domain/people/requests.ts';

export default adminRoutes(contracts, {
  'approval.list': { run: (ctx, input) => listRequests(ctx, input) },
  'approval.get': {
    // A read of one organization's request is in that organization's access log, whether or not the call names it.
    leaves_log: true,
    async run(ctx, input) {
      const request = await readRequest(ctx, input);
      if (input.org_id === undefined) await logRead(ctx, input.approval_id);
      return request;
    },
  },
  'approval.approve': {
    organization: (trx, { approval_id }) => organizationOfRequest(trx, approval_id),
    would: (ctx, input) => sayApproval(ctx, input),
    run: (ctx, input) => approveRequest(ctx, input),
  },
  'approval.reject': {
    organization: (trx, { approval_id }) => organizationOfRequest(trx, approval_id),
    run: (ctx, input) => rejectRequest(ctx, input),
  },
});
