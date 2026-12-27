/** Where a lead sits and how many work there, each with the page that says it. Chapter 18a section 11.3. */
import { refuse } from '@superseo/api-contract/ops';
import type { newLeadSchema } from '@superseo/api-contract/ops/main/lead';
import type { Leads } from '@superseo/db';
import type { Updateable } from 'kysely';
import type { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import type { LeadRow } from './shared.ts';

const sourceOf = { city: 'city_source_url', people_count: 'people_count_source_url' } as const;
type Value = keyof typeof sourceOf;
type Given = Pick<z.output<typeof newLeadSchema>, Value | (typeof sourceOf)[Value]>;
type Columns = Pick<Updateable<Leads>, keyof Given>;

/** The columns of what was given, and nothing of what was left out. An agent names the page, a person may just know. */
export function placeAndSize(ctx: ReadContext, given: Given, field = ''): Columns {
  const set: Columns = {};
  for (const key of ['city', 'people_count'] as const) {
    const value = given[key];
    const page = given[sourceOf[key]] ?? null;
    if (value == null && page !== null) {
      throw refuse.invalid(`${field}${key}`, 'Give what this page says.');
    }
    if (value === undefined) continue;
    if (value !== null && page === null && ctx.who.membership_id === null) {
      throw refuse.invalid(`${field}${sourceOf[key]}`, 'Give the page that says it.');
    }
    Object.assign(set, { [key]: value === '' ? null : value, [sourceOf[key]]: value === '' ? null : page });
  }
  return set;
}

/** What a reading adds to a lead: what it does not say yet, and what a page said before. A person's word stays. */
export function addedTo(
  lead: LeadRow,
  read: Columns,
): { readonly set: Columns; readonly not_taken: Value[] } {
  const set: Columns = {};
  const not_taken: Value[] = [];
  for (const key of ['city', 'people_count'] as const) {
    const value = read[key];
    if (value == null || value === lead[key]) continue;
    if (lead[key] !== null && lead[sourceOf[key]] === null) not_taken.push(key);
    else Object.assign(set, { [key]: value, [sourceOf[key]]: read[sourceOf[key]] });
  }
  return { set, not_taken };
}
