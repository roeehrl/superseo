/** Recording a lead with its source. Chapter 14 sections 3.3 and 5, chapter 21 section 10 row 1. */
import { refuse } from '@superseo/api-contract/ops';
import type { LeadKind, LeadNotTaken, LeadSource, newLeadSchema } from '@superseo/api-contract/ops/main/lead';
import type { Leads } from '@superseo/db';
import type { Updateable } from 'kysely';
import type { z } from 'zod';
import type { ReadContext, WriteContext } from '../../context.ts';
import { entriesFor, plainValue } from '../outreach/index.ts';
import { deskOf } from '../release/desk.ts';
import { checkFacts, recordFacts } from './facts.ts';
import { addPeople, type EmailCheckResult, type ReadyPerson, readPerson } from './people.ts';
import { addedTo, placeAndSize } from './place-and-size.ts';
import { findLead, type LeadRow, toStoredSource, writeLine } from './shared.ts';

type NewLead = z.output<typeof newLeadSchema>;

/** What every lead of a call has in common. The ids were looked up before. */
export interface Batch {
  readonly product_id: string;
  readonly campaign_id: string | null;
  readonly audience_id: string | null;
  readonly source: LeadSource;
  readonly owner_member_id: string | null;
  readonly referred_from: LeadRow | null;
  readonly run_id: string | null;
}

/** A lead whose every check has passed. Nothing is written yet, so a list can leave one out and go on. */
export interface ReadyLead {
  readonly given: NewLead;
  readonly domain: string | null;
  readonly kind: LeadKind;
  readonly people: readonly ReadyPerson[];
  readonly about: ReturnType<typeof placeAndSize>;
}

function checkSource(given: NewLead, batch: Batch, field: string): void {
  if (batch.source === 'referred') return;
  if (batch.source === 'found') {
    if (given.source_url == null) {
      throw refuse.invalid(`${field}source_url`, 'Give the public page where the run found it.');
    }
    return;
  }
  const says = given.source_url != null || (given.source_note ?? '') !== '';
  if (!says && !given.people.some((person) => person.known_contact === true)) {
    throw refuse.invalid(
      `${field}source_url`,
      'Say where it comes from: a public page, a source_note, or a person of it whom you know.',
    );
  }
}

/** Refuses a domain that is on the do-not-contact list. Answers its plain form. */
export async function checkDomain(ctx: ReadContext, given: string, field: string): Promise<string> {
  const domain = plainValue('domain', given, field);
  const [entry] = await entriesFor(ctx.trx, ctx.orgId, { kind: 'domain', value: domain });
  if (entry !== undefined) {
    throw refuse.guardrail('do_not_contact', `${entry.value} is on the do-not-contact list.`, {
      operation: 'suppression.check',
    });
  }
  return domain;
}

export async function readLead(
  ctx: ReadContext,
  given: NewLead,
  batch: Batch,
  at: {
    readonly field: string;
    readonly needs_source: boolean;
    readonly emailChecks?: ReadonlyMap<string, EmailCheckResult>;
  } = { field: '', needs_source: true },
): Promise<ReadyLead> {
  checkSource(given, batch, at.field);
  checkFacts(given.facts);
  const kind = given.kind ?? (batch.referred_from?.kind as LeadKind | undefined) ?? 'buyer';
  if (given.editor_type != null && kind !== 'editor') {
    throw refuse.invalid(`${at.field}editor_type`, 'Only a lead of the kind editor has one.');
  }
  const domain =
    given.domain == null || given.domain === ''
      ? null
      : await checkDomain(ctx, given.domain, `${at.field}domain`);
  const people: ReadyPerson[] = [];
  for (const [index, person] of given.people.entries()) {
    const emailCheck = person.email == null ? undefined : at.emailChecks?.get(person.email);
    const ready = await readPerson(ctx, person, {
      field: `${at.field}people.${index}.`,
      needs_source: at.needs_source,
      ...(emailCheck === undefined ? {} : { emailCheck }),
    });
    if (ready.email != null && people.some(({ email }) => email === ready.email)) {
      throw refuse.invalid(`${at.field}people.${index}.email`, 'Two people of this lead have one address.');
    }
    people.push(ready);
  }
  return { given, domain, kind, people, about: placeAndSize(ctx, given, at.field) };
}

/** The lead that the product has already: the same domain, or without one the same name. */
const findSame = (ctx: ReadContext, productId: string, { given, domain }: ReadyLead) =>
  ctx.trx
    .selectFrom('leads')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', productId)
    .where((eb) =>
      domain === null
        ? eb(eb.fn('lower', ['name']), '=', given.name.toLowerCase())
        : eb.or([
            eb('domain', '=', domain),
            eb.and([eb('domain', 'is', null), eb(eb.fn('lower', ['name']), '=', given.name.toLowerCase())]),
          ]),
    )
    // One without a domain is the same by its name only while no other has the domain.
    .orderBy((eb) => eb('domain', 'is', null))
    .orderBy('created_at')
    .orderBy('id')
    .forUpdate()
    .executeTakeFirst();

export interface AddedLead {
  readonly row: LeadRow;
  readonly was_there: boolean;
  /** Something of it was new: people, a fact, or the whole lead. */
  readonly changed: boolean;
  /** What was given and differs from what the lead says already, which stays. */
  readonly not_taken: LeadNotTaken[];
}

/** What the lead does not say yet is filled in, and nothing that it says is written over. */
async function fillIn(ctx: WriteContext, same: LeadRow, ready: ReadyLead, batch: Batch) {
  const { given, domain } = ready;
  const offered = {
    domain,
    country: given.country ?? null,
    source_url: given.source_url ?? null,
    campaign_id: batch.campaign_id,
    audience_id: batch.audience_id,
    owner_member_id: batch.owner_member_id,
  } as const;
  const read = addedTo(same, ready.about);
  const set: Updateable<Leads> = { ...read.set };
  const not_taken: LeadNotTaken[] = [...read.not_taken];
  for (const key of Object.keys(offered) as (keyof typeof offered)[]) {
    const value = offered[key];
    if (value === null || value === same[key]) continue;
    if (same[key] === null) set[key] = value;
    else not_taken.push(key);
  }
  if (given.name.toLowerCase() !== same.name.toLowerCase()) not_taken.push('name');
  if (given.kind !== undefined && given.kind !== same.kind) not_taken.push('kind');
  if (given.editor_type != null && given.editor_type !== same.editor_type) not_taken.push('editor_type');
  const isFilled = Object.keys(set).length > 0;
  if (isFilled) {
    await ctx.trx
      .updateTable('leads')
      .set(set)
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', same.id)
      .execute();
  }
  return { isFilled, not_taken };
}

/** Where it was met this time goes on the timeline, once. */
async function noteSource(ctx: WriteContext, leadId: string, note: string, batch: Batch): Promise<boolean> {
  if (note === '') return false;
  const said = await ctx.trx
    .selectFrom('lead_events')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('lead_id', '=', leadId)
    .where('kind', 'in', ['found', 'note'])
    .where('note', '=', note)
    .limit(1)
    .executeTakeFirst();
  if (said !== undefined) return false;
  await writeLine(deskOf(ctx), leadId, {
    kind: 'note',
    note,
    ...(batch.run_id === null ? {} : { run_id: batch.run_id }),
    details: { source: batch.source },
  });
  return true;
}

/** Writes it. The caller holds the product, so that two calls at once cannot both add the same lead. */
export async function addLead(ctx: WriteContext, ready: ReadyLead, batch: Batch): Promise<AddedLead> {
  const { given, domain, kind, people } = ready;
  const same = await findSame(ctx, batch.product_id, ready);
  if (same !== undefined) {
    // It is not added twice, and what was read about it now is not lost.
    const { added, renewed, changed } = await recordFacts(ctx, same.id, given.facts, batch);
    const more = await addPeople(ctx, same.id, people);
    const { isFilled, not_taken } = await fillIn(ctx, same, ready, batch);
    const isNoted = await noteSource(ctx, same.id, given.source_note ?? '', batch);
    const isNew = isFilled || isNoted || added + renewed + changed + more.length > 0;
    return { row: same, was_there: true, changed: isNew, not_taken };
  }
  const { id } = await ctx.trx
    .insertInto('leads')
    .values({
      org_id: ctx.orgId,
      product_id: batch.product_id,
      campaign_id: batch.campaign_id,
      audience_id: batch.audience_id,
      kind,
      editor_type: given.editor_type ?? null,
      name: given.name,
      domain,
      country: given.country ?? null,
      ...ready.about,
      source: toStoredSource(batch.source),
      source_url: given.source_url ?? null,
      referred_from_lead_id: batch.referred_from?.id ?? null,
      owner_member_id: batch.owner_member_id,
      stage: 'found',
      stage_changed_at: ctx.now,
      created_by: ctx.who.membership_id,
      created_via_login_id: ctx.who.login_id,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  await recordFacts(ctx, id, given.facts, batch);
  await addPeople(ctx, id, people);
  await writeLine(deskOf(ctx), id, {
    kind: 'found',
    to_stage: 'found',
    note: given.source_note === undefined || given.source_note === '' ? null : given.source_note,
    ...(batch.run_id === null ? {} : { run_id: batch.run_id }),
    details: {
      source: batch.source,
      ...(batch.referred_from === null ? {} : { referred_from_lead_id: batch.referred_from.id }),
    },
  });
  await ctx.created({ table: 'leads', id, state: 'found', product_id: batch.product_id });
  return { row: await findLead(ctx, id), was_there: false, changed: true, not_taken: [] };
}
