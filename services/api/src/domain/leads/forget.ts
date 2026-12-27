/** What becomes of the texts that rest on a fact which a person takes away. Chapter 14 section 17. */
import { json } from '@superseo/db';
import { sql } from 'kysely';
import type { WriteContext } from '../../context.ts';
import { keepText, openStates, unsentStates, writeMessages } from '../outreach/index.ts';
import { deskOf, follow } from '../release/desk.ts';
import { cancelAbout } from '../release/requests.ts';
import { withdrawAnswer } from './stop.ts';

const gone = 'A fact that it rests on was taken away';

export interface Forgotten {
  readonly messages_held: number;
  readonly sequences_returned: readonly string[];
  readonly drafts_stale: readonly string[];
}

const messagesOn = (ctx: WriteContext, factId: string) =>
  ctx.trx
    .selectFrom('sequence_messages as m')
    .innerJoin('sequence_enrollments as e', (join) =>
      join.onRef('e.org_id', '=', 'm.org_id').onRef('e.id', '=', 'm.enrollment_id'),
    )
    .innerJoin('sequences as s', (join) =>
      join.onRef('s.org_id', '=', 'm.org_id').onRef('s.id', '=', 'm.sequence_id'),
    )
    .select(['m.id', 'm.enrollment_id', 's.id as sequence_id', 's.state'])
    .where('m.org_id', '=', ctx.orgId)
    .where('m.lead_fact_id', '=', factId)
    .where('m.state', 'in', unsentStates)
    .where('e.state', 'in', openStates)
    .orderBy('s.id')
    .orderBy('m.id')
    .execute();

/**
 * Holds what had not left. In Draft nothing leaves, and the start of the sequence is refused until the sentence is
 * written anew, so that the person keeps their place there. A paused sequence goes back like one that runs: resumed as
 * it was, it would send the sentence.
 */
async function holdMessages(ctx: WriteContext, factId: string) {
  const desk = deskOf(ctx);
  const messages = await messagesOn(ctx, factId);
  const sequences = new Map(messages.map(({ sequence_id, state }) => [sequence_id, state]));
  const returned: string[] = [];
  for (const [id, state] of sequences) {
    if (state === 'draft') continue;
    await cancelAbout(desk, { record: { kind: 'sequence', id } }, { reason: gone, keepsRecords: true });
    await follow(desk, 'sequences', id, {
      from: ['waiting_for_approval', 'running', 'paused', 'paused_itself'],
      to: 'draft',
      set: { approval_id: null, payload_hash: null, state_reason: `${gone}. It needs a new approval.` },
      event: 'sequence.returned',
      params: { lead_fact_id: factId },
    });
    // The pause that held them is over with the return. An away note and a mailbox end their own holds.
    const held = await ctx.trx
      .selectFrom('sequence_enrollments')
      .select('id')
      .where('org_id', '=', ctx.orgId)
      .where('sequence_id', '=', id)
      .where('state', '=', 'held')
      .where('held_reason', '=', 'sequence_stopped_itself')
      .orderBy('id')
      .execute();
    for (const place of held) {
      await follow(desk, 'sequence_enrollments', place.id, {
        from: ['held'],
        to: 'scheduled',
        set: { held_reason: null, held_until: null },
      });
    }
    await writeMessages(ctx, id);
    await keepText(ctx, id);
    returned.push(id);
  }
  return { messages_held: messages.length, sequences_returned: returned };
}

const unsentDrafts = ['drafting', 'flagged', 'ready', 'waiting_approval', 'approved'] as const;

/**
 * The answers and the notes that state it, those whose checks run or failed too: a check that began before may still
 * pass. None of them goes out as it is, and a request for one is withdrawn.
 */
async function spoilDrafts(ctx: WriteContext, factId: string): Promise<string[]> {
  const desk = deskOf(ctx);
  const { rows } = await sql<{ id: string; thread_id: string | null; thread_draft_id: string | null }>`
    select d.id, t.id as thread_id, t.draft_id as thread_draft_id
    from drafts d left join mail_threads t on t.org_id = d.org_id and t.id = d.mail_thread_id
    where d.org_id = ${ctx.orgId} and d.lead_person_id is not null
      and d.state = any(${[...unsentDrafts]}::text[])
      and exists (select from draft_versions v where v.org_id = d.org_id and v.draft_id = d.id
        and v.facts_used @> ${json([{ lead_fact_id: factId }])}
        and (v.version = (select max(n.version) from draft_versions n
            where n.org_id = d.org_id and n.draft_id = d.id)
          or exists (select from approvals a where a.org_id = v.org_id and a.draft_version_id = v.id
            and a.state in ('pending', 'approved'))))
    order by d.id`.execute(ctx.trx);
  const stale: string[] = [];
  for (const { id, thread_id, thread_draft_id } of rows) {
    if (thread_id !== null && thread_draft_id === id) {
      await withdrawAnswer(desk, { id: thread_id, draft_id: id }, gone);
    } else await cancelAbout(desk, { draft_id: id }, { reason: gone });
    const moved = await follow(desk, 'drafts', id, {
      from: unsentDrafts,
      to: 'stale',
      set: { stale_reason: gone },
      event: 'draft.stale',
    });
    if (moved !== null) stale.push(id);
  }
  return stale;
}

export async function forgetFact(ctx: WriteContext, factId: string): Promise<Forgotten> {
  const held = await holdMessages(ctx, factId);
  return { ...held, drafts_stale: await spoilDrafts(ctx, factId) };
}
