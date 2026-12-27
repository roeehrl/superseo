/**
 * `customer.invite`: a new organization whose first owner is invited by the platform. Chapter 20 section 4,
 * chapter 18b section 5.2, chapter 24 section 4.
 *
 * The organization is there from the invitation on, so that the platform sets its plan and its ceiling before
 * anybody works in it. It has no member until the first owner accepts.
 */
import { randomBytes } from 'node:crypto';
import { internalPlan, planLimits } from '@superseo/api-contract/manifest/access';
import { type AdminInput, refuse } from '@superseo/api-contract/ops';
import { sql } from 'kysely';
import { createInvitation, invitationLastsMs } from '../../auth/invitations.ts';
import type { WriteContext } from '../../context.ts';
import { hashToken } from '../../pipeline/identify.ts';
import { namedBy } from '../../pipeline/who.ts';
import { lockPlan, readPlans } from '../controls/plans.ts';
import { checkTimeZone } from '../org_data/organization.ts';

type Invite = AdminInput<'customer.invite'>;

const startingLanguage = 'en';

async function checkPlan(ctx: WriteContext, key: string): Promise<void> {
  await lockPlan(ctx, key);
  const plans = await readPlans(ctx);
  if (plans.some((plan) => plan.key === key)) return;
  throw refuse.invalid('plan', `There is no such plan. There are ${plans.map((one) => one.key).join(', ')}.`);
}

/** The organization is the record. Whoever reads the audit log sees which invitation it was. */
function note(
  ctx: WriteContext,
  about: { org_id: string; name: string; plan: string; invitation_id: string },
  more: Record<string, unknown>,
): void {
  const { org_id, name, plan, invitation_id } = about;
  ctx.record({ kind: 'organization', id: org_id, name });
  ctx.audit({ details: { invitation_id, plan, ...more } });
}

async function inviteToNew(ctx: WriteContext, name: string, input: Invite) {
  const { email, plan: chosen, default_language = startingLanguage } = input;
  const time_zone = input.time_zone === undefined ? 'UTC' : await checkTimeZone(ctx.trx, input.time_zone);
  if (chosen !== undefined) await checkPlan(ctx, chosen);
  const plan = chosen ?? internalPlan.key;
  const limits = chosen === undefined ? [] : planLimits.map(({ key }) => key);
  const org_id = ctx.ids.next();
  const id = ctx.ids.next();
  const expires_at = new Date(ctx.now.getTime() + invitationLastsMs);
  // Nobody holds this one: the token of the mail is made when the mail is.
  const token = hashToken(randomBytes(32).toString('base64url'));
  const by = namedBy(ctx.caller);
  await sql`select app.open_organization(${org_id}::uuid, ${name}::text, ${time_zone}::text,
    ${default_language}::text, ${plan}::text, ${limits}::text[], ${id}::uuid, ${email}::citext,
    ${token}::bytea, ${expires_at}::timestamptz, ${by.login_id}::uuid, ${by.person_name}::text,
    ${by.client_name}::text)`.execute(ctx.trx);
  await ctx.enqueue({
    kind: 'notify.system_mail',
    payload: { invitation_id: id, org_id },
    key: `invitation:${id}`,
  });
  note(ctx, { org_id, name, plan, invitation_id: id }, { is_new: true });
  const invitation = { id, email, sent_at: ctx.now, expires_at };
  return { org_id, name, plan, time_zone, default_language, invitation };
}

/** For an organization whose first owner never came: every link that was sent before stops working. */
async function inviteAgain(ctx: WriteContext, input: Invite) {
  const { id: org_id, ...organization } = await ctx.trx
    .selectFrom('organizations')
    .select(['id', 'name', 'plan', 'time_zone', 'default_language'])
    .where('id', '=', ctx.orgId)
    .forUpdate()
    .executeTakeFirstOrThrow();
  const came = await ctx.trx
    .selectFrom('memberships')
    .select('id')
    .where('org_id', '=', org_id)
    .limit(1)
    .executeTakeFirst();
  if (came !== undefined) {
    throw refuse.state('taken up', 'Its first owner came. Its own owners and admins invite the others.');
  }
  const open = await ctx.trx
    .selectFrom('invitations')
    .select('id')
    .where('org_id', '=', org_id)
    .where('state', '=', 'open')
    .execute();
  for (const { id } of open) {
    await ctx.transition({ table: 'invitations', id, to: 'cancelled', from: ['open'] });
  }
  const invited = await createInvitation(ctx, { email: input.email, role: 'owner' });
  const { id, email, sent_at, expires_at } = invited;
  const { name, plan } = organization;
  note(ctx, { org_id, name, plan, invitation_id: id }, { is_new: false, withdrawn: open.length });
  return { org_id, ...organization, invitation: { id, email, sent_at, expires_at } };
}

export const inviteFirstOwner = (ctx: WriteContext, input: Invite) =>
  input.name === undefined ? inviteAgain(ctx, input) : inviteToNew(ctx, input.name, input);
