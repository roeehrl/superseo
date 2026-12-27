/** A single email to one person. Chapter 14 section 6.6. */
import contracts, { notePayloadSchema } from '@superseo/api-contract/ops/main/outreach';
import { mainPart, person } from '../../../declare.ts';
import { askNote, noteActsOn, sendNote } from '../../../domain/outreach/index.ts';

export const note = mainPart(contracts, {
  'outreach.note_send': person({
    payload: notePayloadSchema,
    acts_on: (ctx, input: { draft_version_id: string }) => noteActsOn(ctx, input.draft_version_id),
    request: askNote,
    run: sendNote,
  }),
});
