/** The working memory of the Orchestrator and of the supervisors. Chapter 05 section 5, chapter 22 section 17. */
import { runMachine } from '@superseo/api-contract/manifest/machines/run';
import { refuse } from '@superseo/api-contract/ops';
import contracts, { type agentNoteSchema } from '@superseo/api-contract/ops/main/agent';
import { type RawBuilder, sql } from 'kysely';
import type { z } from 'zod';
import { type ActorRef, actorsOf } from '../../../actors.ts';
import type { ReadContext, WriteContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import {
  agentLabel,
  type FoundAgent,
  findAgent,
  findThread,
  labelOf,
  productAgent,
  productRef,
} from '../../../domain/conversations/index.ts';
import { takeOutsideOfText } from '../../../domain/runs/index.ts';
import { isAfter, readCursor, toPage } from '../../../page.ts';

type Note = z.infer<typeof agentNoteSchema>;

interface NoteRow {
  readonly id: string;
  readonly agent_id: string;
  readonly note_id: string;
  readonly version: number;
  readonly newest: number;
  readonly body: string;
  readonly source: Note['source'];
  readonly source_thread_id: string | null;
  readonly thread_title: string | null;
  readonly run_id: string | null;
  readonly written_by: string | null;
  readonly written_via_login_id: string | null;
  readonly removed_at: Date | null;
  readonly created_at: Date;
  readonly agent_kind: Note['agent']['kind'];
  readonly product_id: string | null;
  readonly product_key: string | null;
  readonly product_name: string | null;
}

/** The title of a chat is there only for who may read the chat: the policies of the table see to it. */
async function readNotes(ctx: ReadContext, where: RawBuilder<unknown>, limit?: number): Promise<NoteRow[]> {
  const { rows } = await sql<NoteRow>`
    select n.* from (
      select n.*, max(n.version) over (partition by n.note_id) as newest, a.kind as agent_kind, a.product_id,
        p.key as product_key, p.name as product_name, t.title as thread_title
      from agent_notes n
      join agents a on a.org_id = n.org_id and a.id = n.agent_id
      left join products p on p.org_id = a.org_id and p.id = a.product_id
      left join chat_threads t on t.org_id = n.org_id and t.id = n.source_thread_id
      where n.org_id = ${ctx.orgId}
    ) n where ${where}
    order by n.created_at desc, n.id desc ${limit === undefined ? sql`` : sql`limit ${limit}`}`.execute(
    ctx.trx,
  );
  return rows;
}

async function showNotes(ctx: ReadContext, rows: readonly NoteRow[]): Promise<(row: NoteRow) => Note> {
  const writer = (row: NoteRow): ActorRef =>
    row.written_by === null ? { run: row.run_id } : { by: row.written_by, via: row.written_via_login_id };
  const named = await actorsOf(ctx, rows.map(writer));
  return (row) => {
    // What an agent kept word for word from outside stays that for whoever reads the note.
    const { value: body, outside } = takeOutsideOfText(row.body);
    for (const quoted of outside) ctx.outside(quoted);
    return {
      note_id: row.note_id,
      version: row.version,
      is_current: row.version === row.newest && row.removed_at === null,
      agent: {
        id: row.agent_id,
        kind: row.agent_kind,
        name: agentLabel(row.agent_kind, null, row.product_name),
      },
      product: productRef(row),
      body,
      source: row.source,
      thread: row.source_thread_id === null ? null : { id: row.source_thread_id, title: row.thread_title },
      written_by: named(writer(row)),
      created_at: row.created_at.toISOString(),
      removed_at: row.removed_at?.toISOString() ?? null,
    };
  };
}

/** Its newest version, held until the transaction ends, so that two calls do not each write a next one. */
async function holdNote(ctx: WriteContext, noteId: string): Promise<NoteRow> {
  await sql`select pg_advisory_xact_lock(hashtextextended(${`${ctx.orgId}/note/${noteId}`}, 0))`.execute(
    ctx.trx,
  );
  const [note] = await readNotes(ctx, sql`n.note_id = ${noteId} and n.version = n.newest`);
  if (note === undefined) throw refuse.notFound('note');
  ctx.inScope(note.product_id);
  return note;
}

const hasMemory = (agent: FoundAgent): FoundAgent => {
  if (agent.kind === 'custom') {
    throw refuse.invalid('agent_id', 'Only the Orchestrator and the supervisors keep notes.');
  }
  return agent;
};

/** The agent that calls, when it is one that keeps notes. Null for a person. */
async function callingAgent(ctx: WriteContext): Promise<FoundAgent | null> {
  const { caller } = ctx;
  if (caller.kind !== 'platform_agent') return null;
  if (caller.agentType !== 'orchestrator' && caller.agentType !== 'supervisor') {
    throw refuse.never({ text: 'Only the Orchestrator and a supervisor keep notes.' });
  }
  return productAgent(ctx, caller.productId);
}

const notItsOwn = () =>
  refuse.never({ text: 'An agent keeps notes for itself alone. Leave the others as they are.' });

/** In whose memory a new note goes. */
async function memoryOf(
  ctx: WriteContext,
  given: { readonly agent_id?: string | undefined; readonly product_id?: string | undefined },
): Promise<FoundAgent> {
  const calling = await callingAgent(ctx);
  if (calling !== null) {
    if ((given.agent_id ?? calling.id) !== calling.id) throw notItsOwn();
    if ((given.product_id ?? calling.product_id) !== calling.product_id) throw notItsOwn();
    return calling;
  }
  if (given.agent_id === undefined) return productAgent(ctx, given.product_id ?? null);
  const agent = hasMemory(await findAgent(ctx, given.agent_id));
  if (given.product_id !== undefined && given.product_id !== agent.product_id) {
    throw refuse.invalid('product_id', 'The agent works for another product. Name the agent alone.');
  }
  return agent;
}

/**
 * The chat that the run of an agent answers in. The policies hide a private one from the agent, so whether it is
 * still there is read from the run: deleting a chat stops the runs that answer in it.
 */
async function answersIn(ctx: WriteContext): Promise<string | null> {
  const { rows } = await sql<{ thread_id: string | null }>`
    select trigger_detail->>'thread_id' as thread_id from runs
    where org_id = ${ctx.orgId} and id = ${ctx.who.run_id}::uuid
      and state <> all(${runMachine.states.flatMap((state) => ('end' in state ? [state.key] : []))}::text[])
    for share`.execute(ctx.trx);
  return rows[0]?.thread_id ?? null;
}

export default mainPart(contracts, {
  'agent.note_list': {
    async run(ctx, input) {
      const productId = input.product_id ?? ctx.productId;
      if (input.agent_id !== undefined) hasMemory(await findAgent(ctx, input.agent_id));
      if (input.product_id !== undefined) await productAgent(ctx, input.product_id);
      if (input.thread_id !== undefined) await findThread(ctx, input.thread_id);
      const rules = [
        input.note_id === undefined
          ? sql`n.version = n.newest and n.removed_at is null`
          : sql`n.note_id = ${input.note_id}`,
        ...(input.agent_id === undefined ? [] : [sql`n.agent_id = ${input.agent_id}`]),
        ...(productId === null ? [] : [sql`n.product_id = ${productId}`]),
        ...(input.thread_id === undefined ? [] : [sql`n.source_thread_id = ${input.thread_id}`]),
        ...(input.source === undefined ? [] : [sql`n.source = ${input.source}`]),
        isAfter('n.created_at', 'n.id', readCursor(input.cursor)),
      ];
      const rows = await readNotes(ctx, sql.join(rules, sql` and `), input.limit + 1);
      if (input.note_id !== undefined && input.cursor === undefined && rows.length === 0) {
        throw refuse.notFound('note');
      }
      return toPage(
        rows,
        input.limit,
        (row) => [row.created_at, row.id],
        await showNotes(ctx, rows.slice(0, input.limit)),
      );
    },
  },

  'agent.note_save': {
    async run(ctx, input) {
      const { note_id: noteId, body, thread_id: givenThread } = input;
      const isAgent = ctx.caller.kind === 'platform_agent';
      const answering = isAgent ? await answersIn(ctx) : null;
      if (givenThread !== undefined && givenThread !== answering) await findThread(ctx, givenThread);
      const threadId = givenThread ?? answering;
      const before = noteId === undefined ? null : await holdNote(ctx, noteId);
      let agent: FoundAgent;
      if (before === null) agent = await memoryOf(ctx, input);
      else {
        agent = await findAgent(ctx, before.agent_id);
        const calling = await callingAgent(ctx);
        if (calling !== null && calling.id !== agent.id) throw notItsOwn();
        if ((input.agent_id ?? agent.id) !== agent.id) {
          throw refuse.invalid('agent_id', 'The note is in the memory of another agent. Leave this out.');
        }
        if ((input.product_id ?? agent.product_id) !== agent.product_id) {
          throw refuse.invalid('product_id', 'The note is in the memory of another agent. Leave this out.');
        }
        if (before.removed_at !== null && isAgent) {
          throw refuse.state('removed', 'A person took this note away. Do not write it again.');
        }
        if (before.removed_at === null && before.body === body) {
          ctx.unchanged();
          return (await showNotes(ctx, [before]))(before);
        }
      }
      const id = ctx.ids.next();
      const saved = await ctx.trx
        .insertInto('agent_notes')
        .values({
          id,
          org_id: ctx.orgId,
          agent_id: agent.id,
          note_id: before?.note_id ?? ctx.ids.next(),
          version: (before?.version ?? 0) + 1,
          body,
          // A note that was kept from a chat stays that when its words change.
          source: threadId !== null ? 'chat' : (before?.source ?? (isAgent ? 'agent' : 'person')),
          source_thread_id: threadId ?? before?.source_thread_id ?? null,
          run_id: ctx.who.run_id,
          written_by: ctx.who.membership_id,
          written_via_login_id: ctx.who.login_id,
          created_at: ctx.now,
        })
        .returning(['note_id', 'version'])
        .executeTakeFirstOrThrow();
      ctx.record({
        kind: 'agent_note',
        id: saved.note_id,
        name: `Note of the ${labelOf(agent)}`,
        product_id: agent.product_id,
      });
      ctx.audit({ details: { version: saved.version } });
      const [row] = await readNotes(ctx, sql`n.id = ${id}`);
      if (row === undefined) throw new Error('A note that was saved is not there');
      return (await showNotes(ctx, [row]))(row);
    },
  },

  'agent.note_remove': {
    async run(ctx, { note_id: noteId }) {
      const note = await holdNote(ctx, noteId);
      const calling = await callingAgent(ctx);
      if (calling !== null && calling.id !== note.agent_id) throw notItsOwn();
      const { version } = note;
      if (note.removed_at !== null) {
        ctx.unchanged();
        return { note_id: noteId, version, removed_at: note.removed_at.toISOString() };
      }
      await ctx.trx
        .updateTable('agent_notes')
        .set({ removed_at: ctx.now, removed_by: ctx.who.membership_id })
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', note.id)
        .execute();
      ctx.record({
        kind: 'agent_note',
        id: noteId,
        name: `Note of the ${agentLabel(note.agent_kind, null, note.product_name)}`,
        product_id: note.product_id,
      });
      ctx.audit({ details: { version } });
      return { note_id: noteId, version, removed_at: ctx.now.toISOString() };
    },
  },
});
