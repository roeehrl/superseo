/** Lifting an entry of the do-not-contact list, and putting many on it: chapter 14 section 7. */
import { type InputOf, RefusedError, refuse } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/main/suppression';
import type { ReadContext, WriteContext } from '../../context.ts';
import { type Act, byWhom, deskOf } from '../release/desk.ts';
import {
  byRecipient,
  type EntryKind,
  type EntryRow,
  type EntrySource,
  entriesFor,
  entryName,
  leadsUnder,
  plainValue,
  putOnList,
  readTarget,
  wroteSince,
} from './list.ts';
import { keepTextsOfFewer } from './text-draft.ts';

type ImportInput = InputOf<(typeof contracts)['operations']['suppression.import']>;

/** `suppression.import`. A row that cannot be read is answered with its place, and the others go on the list. */
export async function importEntries(ctx: WriteContext, input: ImportInput, source: EntrySource) {
  const left_out: { row: number; value: string; why: string }[] = [];
  const wanted = new Map<string, { kind: EntryKind; value: string; reason: string }>();
  let repeated = 0;
  for (const [index, { kind, value, reason }] of input.entries.entries()) {
    try {
      const target =
        kind === undefined ? readTarget(value, 'value') : { kind, value: plainValue(kind, value) };
      const key = `${target.kind}:${target.value}`;
      if (wanted.has(key)) repeated += 1;
      else wanted.set(key, { ...target, reason: reason || input.reason });
    } catch (error) {
      if (!(error instanceof RefusedError)) throw error;
      left_out.push({ row: index + 1, value, why: error.message });
    }
  }
  const added: string[] = [];
  let were_there = repeated;
  const stopped = { people: 0, messages: 0 };
  const fewer = new Set<string>();
  for (const entry of wanted.values()) {
    const done = await putOnList(deskOf(ctx), { ...entry, source });
    if (done.was_there) were_there += 1;
    else added.push(done.entry.id);
    for (const id of done.stopped.sequence_ids) fewer.add(id);
    stopped.people += done.stopped.people;
    stopped.messages += done.stopped.messages;
  }
  await keepTextsOfFewer(ctx, [...fewer]);
  const [first] = added;
  if (first === undefined && stopped.people === 0) ctx.unchanged();
  else {
    if (first !== undefined) {
      ctx.record({ kind: 'suppression', id: first, name: `${added.length} on the do-not-contact list` });
    }
    ctx.audit({ details: { added: added.length, were_there, left_out: left_out.length } });
  }
  return { added: added.length, were_there, left_out, stopped };
}

/** The open entry, for whoever may lift it, or why nobody may. */
export async function findToLift(ctx: ReadContext, id: string, lock = false): Promise<EntryRow> {
  const query = ctx.trx
    .selectFrom('suppression')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id);
  const entry = await (lock ? query.forUpdate() : query).executeTakeFirst();
  if (entry === undefined) throw refuse.notFound('entry');
  if (entry.lifted_at !== null) {
    throw refuse.state('lifted', 'It is not on the list any more.', 'suppression.list');
  }
  if (byRecipient.has(entry.source as EntrySource) && !(await wroteSince(ctx.trx, ctx.orgId, entry))) {
    throw refuse.guardrail(
      'do_not_contact',
      'The recipient put it there. It can be lifted only after they write again from this address.',
    );
  }
  return entry;
}

/** `suppression.remove`. Nobody who was stopped starts again: a new sequence is a new decision. */
export async function liftEntry(ctx: WriteContext, id: string, reason: string) {
  const entry = await findToLift(ctx, id, true);
  const { leads, still } = await takeOff(deskOf(ctx), entry, reason, 'person');
  ctx.record({ kind: 'suppression', id: entry.id, name: entryName(entry) });
  ctx.audit({ reason, details: { source: entry.source, leads: leads.length } });
  return { entry, lifted_at: ctx.now, leads, still };
}

/** The entry holds nobody any more. Who may do that is for the caller to say. */
export async function takeOff(desk: Act, entry: EntryRow, reason: string, actor: 'person' | 'recipient') {
  const { trx, orgId, now } = desk;
  const { by, via } = byWhom(desk);
  const under = await leadsUnder(trx, orgId, { kind: entry.kind as EntryKind, value: entry.value });
  await trx
    .updateTable('suppression')
    .set({ lifted_at: now, lifted_by: by, lift_reason: reason })
    .where('org_id', '=', orgId)
    .where('id', '=', entry.id)
    .execute();
  const target = { kind: entry.kind as EntryKind, value: entry.value };
  const still = await entriesFor(trx, orgId, target);
  // An address of a domain that was lifted may have an entry of its own, so each lead is asked for itself.
  const leads: typeof under = [];
  for (const lead of under) {
    if (await isHeld(desk, lead.id)) continue;
    leads.push(lead);
    await trx
      .insertInto('lead_events')
      .values({
        org_id: orgId,
        lead_id: lead.id,
        kind: 'unsuppressed',
        happened_at: now,
        actor_kind: actor,
        done_by: by,
        done_via_login_id: via,
        details: JSON.stringify({ suppression_id: entry.id, kind: entry.kind, source: entry.source }),
      })
      .execute();
    await desk.call.emit({
      name: 'lead.unsuppressed',
      record: { kind: 'lead', id: lead.id },
      product_id: lead.product_id,
      params: { suppression_id: entry.id },
    });
  }
  return { leads, still };
}

/** Whether every address of a lead, or the domain of one without an address, is on the list still. */
async function isHeld(ctx: Pick<ReadContext, 'trx' | 'orgId'>, leadId: string): Promise<boolean> {
  const lead = await ctx.trx
    .selectFrom('leads')
    .select('domain')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', leadId)
    .executeTakeFirstOrThrow();
  const people = await ctx.trx
    .selectFrom('lead_people')
    .select('email')
    .where('org_id', '=', ctx.orgId)
    .where('lead_id', '=', leadId)
    .where('removed_at', 'is', null)
    .where('email', 'is not', null)
    .execute();
  const targets: { kind: EntryKind; value: string }[] = people.flatMap(({ email }) =>
    email === null ? [] : [{ kind: 'address' as const, value: email.toLowerCase() }],
  );
  if (targets.length === 0 && lead.domain !== null) {
    targets.push({ kind: 'domain', value: lead.domain.toLowerCase() });
  }
  if (targets.length === 0) return false;
  for (const target of targets) {
    if ((await entriesFor(ctx.trx, ctx.orgId, target)).length === 0) return false;
  }
  return true;
}
