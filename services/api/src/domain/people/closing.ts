/**
 * `customer.delete`: the platform asks to delete an organization, and its owner approves that in the admin app.
 * Chapter 20 section 4, chapter 24 sections 7 and 15.
 */
import type { AdminInput } from '@superseo/api-contract/ops';
import { organizationDeletionSchema } from '@superseo/api-contract/ops/main/org';
import type { ApprovedItem } from '@superseo/api-contract/ports';
import { sql } from 'kysely';
import type { WriteContext } from '../../context.ts';
import { hashOf } from '../../pipeline/canonical.ts';
import { type OrganizationDeletion, organizationDeletionOf, queueDeletion } from '../org_data/deletion.ts';

/** What the platform owner approves is what an owner of the organization itself would. */
export const deletionPayload = organizationDeletionSchema;

/**
 * What the request that waits already asks for. An organization has one at a time: the counts change with every row,
 * and a second request beside the first would still wait after the owner said no to one of them. Two calls at the
 * same moment take turns.
 */
async function waitingDeletion(ctx: WriteContext): Promise<OrganizationDeletion | undefined> {
  await sql`select pg_advisory_xact_lock(hashtextextended(${`customer.delete ${ctx.orgId}`}, 0))`.execute(
    ctx.trx,
  );
  const rows = await ctx.trx
    .selectFrom('platform_approvals')
    .select(['input', 'input_hash'])
    .where('operation', '=', 'customer.delete')
    .where('org_id', '=', ctx.orgId)
    .where('state', 'in', ['pending', 'approved'])
    .where('expires_at', '>', ctx.now)
    .orderBy('asked_at', 'desc')
    .orderBy('id')
    .execute();
  // One that was altered in the database can never be approved, so what it says now is not asked for again.
  const whole = rows.find(({ input, input_hash }) => hashOf(input).equals(input_hash));
  return whole === undefined ? undefined : deletionPayload.parse(whole.input);
}

/** The organization, and the counts of what it holds now, or held when the request that waits was made. */
export async function askDeletion(ctx: WriteContext, { org_id, reason }: AdminInput<'customer.delete'>) {
  const payload = (await waitingDeletion(ctx)) ?? (await organizationDeletionOf(ctx));
  const record = { kind: 'organization', id: org_id };
  ctx.record({ ...record, name: payload.organization });
  ctx.audit({ reason });
  return { payload, product_id: null, record, standing_kind: null, note: reason };
}

/** The organization is that of the approved request, whichever one the call that runs it names. */
export async function deleteApproved(
  ctx: WriteContext,
  { approval_id, payload }: ApprovedItem<OrganizationDeletion>,
) {
  await queueDeletion(ctx, { id: payload.org_id, name: payload.organization }, approval_id);
  ctx.audit({ details: { counts: payload.counts } });
  return { state: 'deleting' as const, ...payload };
}
