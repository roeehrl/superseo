/**
 * Nobody at a lead that replied gets a further step: chapter 14 section 6.3, chapter 21 section 12. It is done the
 * moment their mail is stored, whatever it says and whoever reads it.
 */
import { deskOf, follow } from '@superseo/api/domain/release/desk';
import type { ThreadRow } from '@superseo/api/leads';
import { openStates, stopPeople } from '@superseo/api/outreach';

import type { WriteContext } from '../api.ts';

export async function stopForReply(ctx: WriteContext, thread: ThreadRow): Promise<void> {
  const desk = deskOf(ctx);
  const places = await ctx.trx
    .selectFrom('sequence_enrollments')
    .select(['id', 'lead_person_id', 'thread_id'])
    .where('org_id', '=', ctx.orgId)
    .where('lead_id', '=', thread.lead_id)
    .where('state', 'in', openStates)
    .orderBy('id')
    .execute();
  const colleagues: string[] = [];
  for (const { id, lead_person_id, thread_id } of places) {
    if (thread_id !== thread.id && lead_person_id !== thread.lead_person_id) {
      colleagues.push(id);
      continue;
    }
    await follow(desk, 'sequence_enrollments', id, {
      from: openStates,
      to: 'replied',
      set: { held_reason: null },
    });
    const unsent = await ctx.trx
      .selectFrom('sequence_messages')
      .select('id')
      .where('org_id', '=', ctx.orgId)
      .where('enrollment_id', '=', id)
      .where('state', '=', 'planned')
      .execute();
    for (const message of unsent) {
      await follow(desk, 'sequence_messages', message.id, {
        from: ['planned'],
        to: 'cancelled',
        set: { state_reason: 'They replied' },
      });
    }
  }
  await stopPeople(desk, colleagues, 'colleague_replied', 'A colleague replied');
}
