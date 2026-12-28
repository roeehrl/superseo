/** The people of an organization, as `member.list` shows them. Chapter 18b section 4.2, chapter 24 section 4. */
import { type MainRole, mainRoleReaches } from '@superseo/api-contract/manifest/access';
import type { Wire } from '@superseo/api-contract/ops';
import type { invitationSchema, memberSchema } from '@superseo/api-contract/ops/main/member';
import { sql } from 'kysely';
import type { z } from 'zod';
import { actorsOf } from '../../actors.ts';
import type { OpenInvitation } from '../../auth/invitations.ts';
import type { ReadContext } from '../../context.ts';
import { type Place, readCursor, toPage } from '../../page.ts';
import { type ApproverRule, approverRule } from '../release/approvers.ts';

export type Member = Wire<z.output<typeof memberSchema>>;
export type Invitation = Wire<z.output<typeof invitationSchema>>;

interface MemberRow {
  readonly membership_id: string;
  readonly identity_id: string;
  readonly name: string;
  readonly email: string;
  readonly role: MainRole;
  readonly state: Member['state'];
  readonly identity_state: string;
  readonly signs_in_with: Member['signs_in_with'];
  readonly last_sign_in_at: Date | null;
  readonly last_active_at: Date | null;
  readonly joined_at: Date;
}

/** The part of the approver rule that is about the person alone. `mayNotApprove` decides on each item. */
export function approvesUnder(rule: ApproverRule, role: MainRole): Member['approves'] {
  if (!mainRoleReaches(role, 'member')) return 'nothing';
  if (rule === 'account_owner') return 'own_accounts';
  return rule === 'any_member' || mainRoleReaches(role, 'admin') ? 'everything' : 'nothing';
}

const isLater = (place: Place | undefined) =>
  place === undefined
    ? sql<boolean>`true`
    : sql<boolean>`(p.place, p.membership_id) > (${place[0]}::timestamptz, ${place[1]}::uuid)`;

async function readRows(
  ctx: ReadContext,
  given: { removed: boolean; after?: Place | undefined; limit: number; id?: string },
) {
  const { rows } = await sql<MemberRow & { place: Date }>`
    select p.*, s.signs_in_with, s.last_active_at
    from (
      select *, date_trunc('milliseconds', joined_at) as place from app.people_of_org()
    ) p join app.sign_ins_of_org() s on s.identity_id = p.identity_id
    where (p.state = 'active' or ${given.removed}) and ${isLater(given.after)}
      and (${given.id ?? null}::uuid is null or p.membership_id = ${given.id ?? null}::uuid)
    order by p.place, p.membership_id limit ${given.limit}`.execute(ctx.trx);
  return rows;
}

const memberOf =
  (ctx: ReadContext, rule: ApproverRule) =>
  (row: MemberRow): Member => ({
    membership_id: row.membership_id,
    name: row.name,
    email: row.email,
    role: row.role,
    state: row.state,
    is_disabled: row.identity_state !== 'active',
    is_you: row.membership_id === ctx.who.membership_id,
    // Nobody signs in with a disabled account (24 section 4), so it says yes to nothing.
    approves:
      row.state === 'active' && row.identity_state === 'active' ? approvesUnder(rule, row.role) : 'nothing',
    signs_in_with: row.signs_in_with,
    last_sign_in_at: row.last_sign_in_at,
    last_active_at: row.last_active_at,
    joined_at: row.joined_at,
  });

/** The one who joined first comes first, which is the person who made the organization. */
export async function readMembers(
  ctx: ReadContext,
  input: { cursor?: string | undefined; limit: number; include_removed: boolean },
) {
  const { limit, include_removed: removed } = input;
  const rows = await readRows(ctx, { removed, after: readCursor(input.cursor), limit: limit + 1 });
  const show = memberOf(ctx, await approverRule(ctx.trx, ctx.orgId));
  return toPage(rows, limit, ({ place, membership_id }) => [place, membership_id], show);
}

/** One of them, also when they left. Undefined: no such person here. */
export async function readMember(ctx: ReadContext, membershipId: string): Promise<Member | undefined> {
  const [row] = await readRows(ctx, { removed: true, limit: 1, id: membershipId });
  return row === undefined ? undefined : memberOf(ctx, await approverRule(ctx.trx, ctx.orgId))(row);
}

export async function showInvitations(
  ctx: ReadContext,
  invitations: readonly OpenInvitation[],
): Promise<Invitation[]> {
  const actorOf = await actorsOf(
    ctx,
    invitations.map(({ invited_by }) => ({ by: invited_by })),
  );
  return invitations.map(({ invited_by, ...invitation }) => ({
    ...invitation,
    invited_by: actorOf({ by: invited_by }),
  }));
}
