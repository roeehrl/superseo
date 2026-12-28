import contracts from '@superseo/api-contract/ops/admin/staff';
import { adminRoutes } from '../../declare.ts';
import {
  inviteStaff,
  listStaff,
  removeStaff,
  sayInvite,
  sayRoleSet,
  sayStaffRemoval,
  setStaffRole,
} from '../../domain/people/team.ts';

export default adminRoutes(contracts, {
  'staff.list': { run: (ctx, input) => listStaff(ctx, input) },
  'staff.invite': {
    would: (ctx, input) => sayInvite(ctx, input),
    run: (ctx, input) => inviteStaff(ctx, input),
  },
  'staff.role_set': {
    would: (ctx, input) => sayRoleSet(ctx, input),
    run: (ctx, input) => setStaffRole(ctx, input),
  },
  'staff.remove': {
    would: (ctx, { staff_id }) => sayStaffRemoval(ctx, staff_id),
    run: (ctx, { staff_id }) => removeStaff(ctx, staff_id),
  },
});
