/**
 * Changing the role of a member, and removing one. Chapter 20, chapter 24 sections 4 and 7, chapter 18b
 * section 4.2.
 */
import { type MainRole, mainRoleReaches } from '@superseo/api-contract/manifest/access';
import { refuse } from '@superseo/api-contract/ops';
import { sql } from 'kysely';
import { endAccessOfMember } from '../../auth/access.ts';
import type { ReadContext, WriteContext } from '../../context.ts';
import { deskOf, mayNotApprove, pauseWhereGiverGone, standsBehind } from '../release/index.ts';
import { type Member, readMember } from './members.ts';

const roleWords: Readonly<Record<MainRole, string>> = {
  viewer: 'a viewer',
  member: 'a member',
  admin: 'an admin',
  owner: 'an owner',
};

const nameOf = ({ name, email }: Member): string => String(name === '' ? email : name);

/** A role that is changed, or a person who is removed. */
type Change = MainRole | 'removed';

/** Another owner who can act. One whose account is disabled signs in nowhere (24 section 4). */
async function hasOtherOwner(ctx: ReadContext, membershipId: string): Promise<boolean> {
  const { rows } = await sql`
    select from app.people_of_org() where role = 'owner' and state = 'active' and identity_state = 'active'
      and membership_id <> ${membershipId} limit 1`.execute(ctx.trx);
  return rows.length > 0;
}

/**
 * Reads the member and refuses what may not happen to them. With `lock` it keeps the owners as they are until
 * the change is done: of two that would each take away one of the last two owners, the second sees one left.
 */
async function memberFor(ctx: ReadContext, membershipId: string, to: Change, lock: boolean): Promise<Member> {
  if (lock) {
    await ctx.trx
      .selectFrom('memberships')
      .select('id')
      .where('org_id', '=', ctx.orgId)
      .where('role', '=', 'owner')
      .where('state', '=', 'active')
      .orderBy('id')
      .forUpdate()
      .execute();
    await ctx.trx
      .selectFrom('memberships')
      .select('id')
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', membershipId)
      .forUpdate()
      .execute();
  }
  const member = await readMember(ctx, membershipId);
  if (member === undefined) throw refuse.notFound('member');
  if (member.state === 'removed') {
    throw refuse.state('removed', 'This person left. Invite them again.', 'member.invite');
  }
  if (member.role === 'owner' || to === 'owner') ctx.needRole('owner');
  if (member.role === 'owner' && to !== 'owner' && !(await hasOtherOwner(ctx, membershipId))) {
    throw refuse.state('last owner', 'An organization has an owner. Make another person an owner first.');
  }
  return member;
}

const isBackupPerson = async (ctx: ReadContext, membershipId: string): Promise<boolean> =>
  (await ctx.trx
    .selectFrom('org_settings')
    .select('org_id')
    .where('org_id', '=', ctx.orgId)
    .where('backup_person_id', '=', membershipId)
    .executeTakeFirst()) !== undefined;

/** A viewer cannot be the backup person (`settings.backup_person_set`), and neither can somebody who left. */
const losesBackup = (to: Change): boolean => to === 'removed' || !mainRoleReaches(to, 'member');

async function clearBackupPerson(ctx: WriteContext, membershipId: string, to: Change): Promise<boolean> {
  if (!losesBackup(to) || !(await isBackupPerson(ctx, membershipId))) return false;
  await ctx.trx
    .updateTable('org_settings')
    .set({ backup_person_id: null })
    .where('org_id', '=', ctx.orgId)
    .execute();
  return true;
}

/** What `would` says of the standing approvals and of the second person of the notices. */
async function alsoSays(ctx: ReadContext, member: Member, to: Change): Promise<string[]> {
  const rows = await ctx.trx
    .selectFrom('standing_approvals')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('state', '=', 'active')
    .execute();
  let pauses = 0;
  for (const row of rows) {
    if (standsBehind(row) !== member.membership_id) continue;
    const after = { id: String(member.membership_id), role: to };
    if (to === 'removed' || (await mayNotApprove(ctx.trx, ctx.orgId, after, row)) !== null) pauses += 1;
  }
  const backup = losesBackup(to) && (await isBackupPerson(ctx, String(member.membership_id)));
  return [
    ...(pauses > 0
      ? [
          `${pauses === 1 ? 'One standing approval rests' : `${pauses} standing approvals rest`} on their yes and would pause, until somebody who may approve resumes it.`,
        ]
      : []),
    ...(backup ? ['They are the backup person of the notices, and then nobody is.'] : []),
  ];
}

export async function sayRole(
  ctx: ReadContext,
  given: { membership_id: string; role: MainRole },
): Promise<{ what: string }> {
  const member = await memberFor(ctx, given.membership_id, given.role, false);
  if (member.role === given.role) {
    return { what: `${nameOf(member)} is ${roleWords[given.role]} already.` };
  }
  return {
    what: [
      `${nameOf(member)} would be ${roleWords[given.role]}, and is ${roleWords[member.role]} now.`,
      'Their agents may never do more than they may themselves.',
      ...(await alsoSays(ctx, member, given.role)),
    ].join(' '),
  };
}

async function memberNow(ctx: ReadContext, membershipId: string): Promise<Member> {
  const member = await readMember(ctx, membershipId);
  if (member === undefined) throw new Error('The member was read before the change');
  return member;
}

export async function setRole(ctx: WriteContext, given: { membership_id: string; role: MainRole }) {
  const { membership_id, role } = given;
  const before = await memberFor(ctx, membership_id, role, true);
  ctx.record({ kind: 'membership', id: membership_id, name: nameOf(before) });
  ctx.audit({ details: { before: before.role, after: role } });
  if (before.role === role) {
    ctx.unchanged();
    return { ...before, standing_approvals_paused: 0, was_backup_person: false };
  }
  await ctx.trx
    .updateTable('memberships')
    .set({ role })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', membership_id)
    .execute();
  const was_backup_person = await clearBackupPerson(ctx, membership_id, role);
  const paused = await pauseWhereGiverGone(deskOf(ctx));
  ctx.audit({ details: { standing_approvals_paused: paused.length, was_backup_person } });
  return {
    ...(await memberNow(ctx, membership_id)),
    standing_approvals_paused: paused.length,
    was_backup_person,
  };
}

export async function sayRemoval(ctx: ReadContext, membershipId: string): Promise<{ what: string }> {
  const member = await memberFor(ctx, membershipId, 'removed', false);
  return {
    what: [
      member.is_you
        ? 'You would leave the organization, and be signed out on every device.'
        : `${nameOf(member)} would be removed, and signed out on every device.`,
      'Their agent logins and API tokens here end at once. What they decided keeps their name.',
      ...(await alsoSays(ctx, member, 'removed')),
    ].join(' '),
  };
}

export async function removeMember(ctx: WriteContext, membershipId: string) {
  const before = await memberFor(ctx, membershipId, 'removed', true);
  await ctx.trx
    .updateTable('memberships')
    .set({ state: 'removed', removed_at: ctx.now, removed_by: ctx.who.membership_id })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', membershipId)
    .execute();
  const was_backup_person = await clearBackupPerson(ctx, membershipId, 'removed');
  const ended = await endAccessOfMember(ctx, membershipId);
  const paused = await pauseWhereGiverGone(deskOf(ctx));
  // Named after the logins and the approvals, whose own changes are about other records.
  ctx.record({ kind: 'membership', id: membershipId, name: nameOf(before) });
  const counts = {
    logins_ended: ended.logins,
    tokens_ended: ended.tokens,
    standing_approvals_paused: paused.length,
    was_backup_person,
  };
  ctx.audit({ details: { role: before.role, ...counts } });
  return { ...(await memberNow(ctx, membershipId)), ...counts };
}
