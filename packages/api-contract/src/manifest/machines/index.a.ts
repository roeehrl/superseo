/** The machines of chapter 21 sections 2 to 9, in the chapter's order. */
import { approvalRequestMachine } from './approval_request.ts';
import { campaignMachine } from './campaign.ts';
import { checkResultMachine } from './check_result.ts';
import { draftMachine } from './draft.ts';
import { placementMachine } from './placement.ts';
import { planItemMachine } from './plan_item.ts';
import { productMachine } from './product.ts';
import { standingApprovalMachine } from './standing_approval.ts';
import { taskMachine } from './task.ts';

export * from './approval_request.ts';
export * from './campaign.ts';
export * from './check_result.ts';
export * from './draft.ts';
export * from './placement.ts';
export * from './plan_item.ts';
export * from './product.ts';
export * from './shape.a.ts';
export * from './standing_approval.ts';
export * from './task.ts';

export const machinesOfWork = {
  product: productMachine,
  plan_item: planItemMachine,
  task: taskMachine,
  campaign: campaignMachine,
  draft: draftMachine,
  check_result: checkResultMachine,
  approval_request: approvalRequestMachine,
  standing_approval: standingApprovalMachine,
  placement: placementMachine,
} as const;

export type MachineOfWork = keyof typeof machinesOfWork;
