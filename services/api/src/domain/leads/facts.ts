/** The public facts about a lead: chapter 14 sections 3.1 and 5.2. Each has a page and the day it was read. */
import { refuse } from '@superseo/api-contract/ops';
import type { leadFactInputSchema } from '@superseo/api-contract/ops/main/lead';
import { sql } from 'kysely';
import type { z } from 'zod';
import type { ReadContext, WriteContext } from '../../context.ts';
import { readRequests } from '../runs/rows.ts';
import { capturesOf, checkCapture, type Reading } from './captures.ts';
import type { LeadRow } from './shared.ts';

export type FactInput = z.output<typeof leadFactInputSchema>;

/** What a reading did to the facts of a lead. */
export interface Recorded {
  readonly added: number;
  /** The page still says it: the fact has a new read date. */
  readonly renewed: number;
  /** The page says something else about the same thing: the old fact is marked and kept. */
  readonly changed: number;
}

const plain = (text: string): string => text.trim().replace(/\s+/g, ' ').toLowerCase();

/** A fact is public: anybody can open the page that it names. */
export function checkFacts(facts: readonly FactInput[]): void {
  facts.forEach(({ evidence }, index) => {
    const page = URL.canParse(evidence.source) ? new URL(evidence.source).protocol : '';
    if (page !== 'https:' && page !== 'http:') {
      throw refuse.invalid(
        `facts.${index}.evidence.source`,
        'Give the public page that says it, with its whole address.',
      );
    }
  });
}

/**
 * Whether this run went over what is known of the lead once more. `lead.refresh` sends it out, and so does whoever
 * has a lead past Found read again. The first qualification reads other things than the search did, and says nothing
 * of the facts that the search found.
 */
export async function isSecondReading(
  ctx: ReadContext,
  lead: Pick<LeadRow, 'id' | 'stage'>,
  runId: string | null,
): Promise<boolean> {
  if (runId === null) return false;
  const request = (await readRequests(ctx, [runId])).get(runId);
  const brief = request?.brief as { lead_id?: unknown } | undefined;
  if (request?.mode !== 'qualify' || brief?.lead_id !== lead.id) return false;
  if (lead.stage !== 'found') return true;
  const asked = await ctx.trx
    .selectFrom('audit_log')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('operation', '=', 'lead.refresh')
    .where('record_id', '=', lead.id)
    .where(sql`details->>'run_id'`, '=', runId)
    .limit(1)
    .executeTakeFirst();
  return asked !== undefined;
}

/**
 * Writes what was read about a lead. A fact that is there already gets the new day. One that settles the same
 * criterion from the same page in other words takes the place of the old one, which stays with the day on which
 * it changed. After a second reading each fact has a new day or is marked as changed (chapter 20 `lead.refresh`): one
 * that the reading does not bring back is no longer what the pages say. A reading that brought nothing read nothing.
 */
export async function recordFacts(
  ctx: WriteContext,
  leadId: string,
  facts: readonly FactInput[],
  /** The run that read the pages, and the product of the lead. */
  reading: Reading,
  isSecond = false,
  onChanged?: (id: string) => void | Promise<void>,
): Promise<Recorded> {
  const captureOf = capturesOf(ctx, reading);
  const held = await ctx.trx
    .selectFrom('lead_facts')
    .select(['id', 'claim', 'criterion', 'source_url', 'read_at'])
    .where('org_id', '=', ctx.orgId)
    .where('lead_id', '=', leadId)
    .where('removed_at', 'is', null)
    .where('changed_at', 'is', null)
    .execute();
  let [added, renewed, changed] = [0, 0, 0];
  const seen = new Set<string>();
  const markChanged = async (id: string) => {
    await ctx.trx
      .updateTable('lead_facts')
      .set({ changed_at: ctx.now })
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', id)
      .execute();
    changed += 1;
    await onChanged?.(id);
  };
  for (const { claim, evidence, used_for, criterion, result, capture_file_id: given } of facts) {
    const asked = evidence.read_at === undefined ? ctx.now : new Date(evidence.read_at);
    // Nobody reads a page tomorrow.
    const read_at = new Date(Math.min(asked.getTime(), ctx.now.getTime()));
    const quote = evidence.quote.trim() === '' ? null : evidence.quote;
    const capture = () =>
      given === undefined ? captureOf(evidence.source) : checkCapture(ctx, given, reading.product_id);
    const samePage = held.filter(({ source_url }) => source_url === evidence.source);
    const same = samePage.find((one) => plain(one.claim) === plain(claim));
    if (same !== undefined) {
      seen.add(same.id);
      if (read_at <= same.read_at) continue;
      const capture_file_id = await capture();
      await ctx.trx
        .updateTable('lead_facts')
        .set({
          read_at,
          used_for,
          criterion,
          result,
          ...(quote === null ? {} : { quote }),
          // The capture shows the page on the day that the fact names. An older one stays only where none is newer.
          ...(capture_file_id === null ? {} : { capture_file_id }),
        })
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', same.id)
        .execute();
      same.read_at = read_at;
      renewed += 1;
      continue;
    }
    const before =
      criterion === null
        ? undefined
        : samePage.find((one) => one.criterion !== null && plain(one.criterion) === plain(criterion));
    if (before !== undefined && before.read_at < read_at) {
      await markChanged(before.id);
      held.splice(held.indexOf(before), 1);
    }
    const row = await ctx.trx
      .insertInto('lead_facts')
      .values({
        org_id: ctx.orgId,
        lead_id: leadId,
        claim,
        source_url: evidence.source,
        read_at,
        quote,
        used_for,
        criterion,
        result,
        capture_file_id: await capture(),
      })
      .returning(['id', 'claim', 'criterion', 'source_url', 'read_at'])
      .executeTakeFirstOrThrow();
    held.push(row);
    seen.add(row.id);
    added += 1;
  }
  if (isSecond && facts.length > 0) {
    for (const { id } of held) if (!seen.has(id)) await markChanged(id);
  }
  return { added, renewed, changed };
}

/** Variant of `recordFacts` that also returns the IDs of facts marked `changed_at` for downstream `forgetFact`. */
export async function recordFactsWithChanged(
  ctx: WriteContext,
  leadId: string,
  facts: readonly FactInput[],
  reading: Reading,
  isSecond = false,
): Promise<{ readonly recorded: Recorded; readonly changed_ids: readonly string[] }> {
  const changed_ids: string[] = [];
  const recorded = await recordFacts(ctx, leadId, facts, reading, isSecond, (id) => {
    changed_ids.push(id);
  });
  return { recorded, changed_ids };
}
