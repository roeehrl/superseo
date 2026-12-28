/** The shapes of the ledger that these jobs write, from the contracts that read them. */
import {
  type ItemChangeInProposal,
  type ProposalEvidence,
  proposalDiffSchema,
  sharedLessonRecordSchema,
} from '@superseo/api-contract/ops/admin/review';
import type { z } from 'zod';

export { type ItemChangeInProposal, type ProposalEvidence, proposalDiffSchema, sharedLessonRecordSchema };
export type SharedLessonRecord = z.infer<typeof sharedLessonRecordSchema>;
