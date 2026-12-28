/**
 * The billing contact of an organization at NimerPay (D47, plan §4.5): the owner who opened the first payment page
 * receives NimerPay's mail (which holds a 14-day link to the customer's page). When that owner is removed or is no
 * longer an owner, the longest-standing active owner takes their place. If somebody named another address directly on
 * NimerPay's page (such as a bookkeeper), `billing_contact` is cleared and SuperSEO leaves it alone.
 *
 * No email address is stored here: `organizations.billing_contact` holds only `{ membership_id, email_sha256 }`.
 */
import { createHash } from 'node:crypto';
import type { PortCall } from '@superseo/api-contract/ports';
import { type JsonObject, json, type Trx } from '@superseo/db';
import { sql } from 'kysely';
import { z } from 'zod';

const localePattern = /^[a-z]{2}(-[A-Z]{2})?$/;

export const billingContactSchema = z.object({
  membership_id: z.string().min(1),
  email_sha256: z.string().regex(/^[0-9a-f]{64}$/),
});
export type BillingContact = z.output<typeof billingContactSchema>;

export interface ContactTarget {
  readonly membership_id: string;
  readonly email: string;
  readonly locale: string | null;
}

type ContactCall = Pick<PortCall<Trx>, 'trx' | 'orgId'>;

function orgOf({ orgId }: ContactCall): string {
  if (orgId === null) throw new Error('The billing contact is that of an organization');
  return orgId;
}

/** Lowercase SHA-256 hex digest of an email address, matching `billing.portal_open`. */
export const emailHash = (email: string): string =>
  createHash('sha256').update(email.toLowerCase()).digest('hex');

const normalizedLocale = (locale: string | null): string | null =>
  locale !== null && localePattern.test(locale) ? locale : null;

async function writeContact(trx: Trx, orgId: string, contact: BillingContact | null): Promise<void> {
  await trx
    .updateTable('organizations')
    .set({ billing_contact: contact === null ? null : json(contact as unknown as JsonObject) })
    .where('id', '=', orgId)
    .execute();
}

/**
 * Decides which active owner should be set as the billing contact at NimerPay, comparing what NimerPay currently shows
 * (`shown.email`) against `organizations.billing_contact`:
 *
 * 1. No `billing_contact` stored -> null.
 * 2. Desired owner: the stored membership while it is an active owner, else the longest-standing active owner.
 * 3. `shown.email` matches that desired owner -> keep `billing_contact` in sync if it differs, return null.
 * 4. `shown.email` does not match the stored `email_sha256` -> someone changed it on NimerPay's page; clear
 *    `billing_contact` and return null.
 * 5. Otherwise -> return the desired owner to send to `update_customer`.
 */
export async function contactToSet(
  call: ContactCall,
  shown: { readonly email: string | null },
): Promise<ContactTarget | null> {
  const orgId = orgOf(call);
  const row = await call.trx
    .selectFrom('organizations')
    .select('billing_contact')
    .where('id', '=', orgId)
    .forUpdate()
    .executeTakeFirst();
  if (row === undefined) return null;
  const held = billingContactSchema.nullable().parse(row.billing_contact);
  if (held === null) return null;

  const { rows: owners } = await sql<{
    membership_id: string;
    email: string;
    locale: string | null;
  }>`
    select membership_id, email::text as email, locale
    from app.people_of_org()
    where role = 'owner'
      and state = 'active'
      and identity_state = 'active'
    order by joined_at asc, membership_id asc`.execute(call.trx);

  const chosen = owners.find((one) => one.membership_id === held.membership_id) ?? owners[0];
  if (chosen === undefined) return null;

  const chosenHash = emailHash(chosen.email);
  const shownEmail = shown.email;
  if (shownEmail !== null && shownEmail.toLowerCase() === chosen.email.toLowerCase()) {
    if (held.membership_id !== chosen.membership_id || held.email_sha256 !== chosenHash) {
      await writeContact(call.trx, orgId, {
        membership_id: chosen.membership_id,
        email_sha256: chosenHash,
      });
    }
    return null;
  }

  if (shownEmail === null || emailHash(shownEmail) !== held.email_sha256) {
    await writeContact(call.trx, orgId, null);
    return null;
  }

  return {
    membership_id: chosen.membership_id,
    email: chosen.email,
    locale: normalizedLocale(chosen.locale),
  };
}

/** Records the owner that was just written to NimerPay as the organization's billing contact. */
export async function keepContact(
  call: ContactCall,
  contact: { readonly membership_id: string; readonly email: string },
): Promise<void> {
  await writeContact(call.trx, orgOf(call), {
    membership_id: contact.membership_id,
    email_sha256: emailHash(contact.email),
  });
}
