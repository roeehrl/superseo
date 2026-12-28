/**
 * The machines of chapter 21 sections 18 to 28, in the order of the chapter, then those of the records that
 * chapter 27 gives a state and chapter 21 does not name.
 *
 * The standing approval (section 8.1) is in `standing_approval.ts`, with its trips. A decision taken by
 * default, a pause, "runs alone until" and the weekly review store no state of their own, so each has a form
 * of its own and is not in the list.
 *
 * Chapter 27 also gives `tracked_queries`, `listening_queries`, `collector_runs` and `feature_switches` a
 * state and no chapter gives its values, so they have no machine.
 */
import { z } from 'zod';
import { abuseFlagMachine } from './abuse_flag.ts';
import { accountStandingMachine } from './account_standing.ts';
import { assetMachine } from './asset.ts';
import { auditFindingMachine } from './audit_finding.ts';
import { factMachine } from './fact.ts';
import { fileMachine } from './file.ts';
import { insightMachine } from './insight.ts';
import { installPathMachine } from './install_path.ts';
import { instructionVersionMachine } from './instruction_version.ts';
import { invitationMachine } from './invitation.ts';
import { knowledgeItemMachine } from './knowledge_item.ts';
import { learningProposalMachine } from './learning_proposal.ts';
import { lessonMachine } from './lesson.ts';
import { metricSourceMachine } from './metric_source.ts';
import { noticeMachine } from './notice.ts';
import { opportunityMachine } from './opportunity.ts';
import { pageSetMachine } from './page_set.ts';
import { platformApprovalMachine } from './platform_approval.ts';
import { platformStaffMachine } from './platform_staff.ts';
import { playbookVersionMachine } from './playbook_version.ts';
import { productVenueMachine } from './product_venue.ts';
import { promptMachine } from './prompt.ts';
import { promptSetMachine } from './prompt_set.ts';
import { providerNoticeMachine } from './provider_notice.ts';
import { readingMachine } from './reading.ts';
import { revisionMachine } from './revision.ts';
import { rulebookEntryMachine } from './rulebook_entry.ts';
import { runnerReleaseMachine } from './runner_release.ts';
import { sampleMachine } from './sample.ts';
import { sampleRoundMachine } from './sample_round.ts';
import type { RecordMachine } from './shape.c.ts';
import { sitePageMachine } from './site_page.ts';
import { storeExperimentMachine } from './store_experiment.ts';
import { taskGateMachine } from './task_gate.ts';
import { venueListingMachine } from './venue_listing.ts';
import { webhookMachine } from './webhook.ts';
import { webhookDeliveryMachine } from './webhook_delivery.ts';

export * from './abuse_flag.ts';
export * from './account_standing.ts';
export * from './asset.ts';
export * from './audit_finding.ts';
export * from './decision.ts';
export * from './fact.ts';
export * from './file.ts';
export * from './insight.ts';
export * from './install_path.ts';
export * from './instruction_version.ts';
export * from './invitation.ts';
export * from './knowledge_item.ts';
export * from './learning_proposal.ts';
export * from './lesson.ts';
export * from './metric_source.ts';
export * from './notice.ts';
export * from './opportunity.ts';
export * from './page_set.ts';
export * from './pause.ts';
export * from './platform_approval.ts';
export * from './platform_staff.ts';
export * from './playbook_version.ts';
export * from './product_venue.ts';
export * from './prompt.ts';
export * from './prompt_set.ts';
export * from './provider_notice.ts';
export * from './reading.ts';
export * from './revision.ts';
export * from './rulebook_entry.ts';
export * from './runner_release.ts';
export * from './runway.ts';
export * from './sample.ts';
export * from './sample_round.ts';
export * from './shape.c.ts';
export * from './site_page.ts';
export * from './store_experiment.ts';
export * from './task_gate.ts';
export * from './venue_listing.ts';
export * from './webhook.ts';
export * from './webhook_delivery.ts';
export * from './weekly_review.ts';

export const recordMachines = {
  sample_round: sampleRoundMachine,
  sample: sampleMachine,
  prompt_set: promptSetMachine,
  insight: insightMachine,
  revision: revisionMachine,
  lesson: lessonMachine,
  knowledge_item: knowledgeItemMachine,
  learning_proposal: learningProposalMachine,
  fact: factMachine,
  site_page: sitePageMachine,
  audit_finding: auditFindingMachine,
  page_set: pageSetMachine,
  prompt: promptMachine,
  venue_listing: venueListingMachine,
  store_experiment: storeExperimentMachine,
  asset: assetMachine,
  task_gate: taskGateMachine,
  install_path: installPathMachine,
  opportunity: opportunityMachine,
  product_venue: productVenueMachine,
  account_standing: accountStandingMachine,
  metric_source: metricSourceMachine,
  reading: readingMachine,
  playbook_version: playbookVersionMachine,
  instruction_version: instructionVersionMachine,
  webhook: webhookMachine,
  rulebook_entry: rulebookEntryMachine,
  notice: noticeMachine,
  invitation: invitationMachine,
  file: fileMachine,
  webhook_delivery: webhookDeliveryMachine,
  abuse_flag: abuseFlagMachine,
  platform_staff: platformStaffMachine,
  platform_approval: platformApprovalMachine,
  provider_notice: providerNoticeMachine,
  runner_release: runnerReleaseMachine,
} as const satisfies Record<string, RecordMachine>;

export type RecordMachineKey = keyof typeof recordMachines;
export const recordMachineSchema = z.enum(
  Object.keys(recordMachines) as [RecordMachineKey, ...RecordMachineKey[]],
);

export type RecordMachineEvent = (typeof recordMachines)[RecordMachineKey]['events'][number];

export const recordMachine = (key: RecordMachineKey): RecordMachine => recordMachines[key];
