/** The platform's own team, for the group `staff`. Chapter 24 section 12, D34. */
import { type AdminRole, adminRoles } from '@superseo/api-contract/manifest/access';
import { type AdminInput, refuse, type Wire } from '@superseo/api-contract/ops';
import type { staffMemberSchema } from '@superseo/api-contract/ops/admin/staff';
import type { PlatformStaff } from '@superseo/db';
import { type Selectable, sql } from 'kysely';
import type { z } from 'zod';
import { endAccessOfStaff } from '../../auth/access.ts';
import type { ReadContext, WriteContext } from '../../context.ts';
import { isAfter, readCursor, toPage } from '../../page.ts';
import { orgNames } from '../fleet/names.ts';

export type StaffMember = Wire<z.output<typeof staffMemberSchema>>;
export type StaffRow = Selectable<PlatformStaff>;

/** Names of the platform's own people, by the id of the identity. */
export async function namesOfPeople(
  ctx: ReadContext,
  ids: readonly (string | null)[],
): Promise<ReadonlyMap<string, string>> {
  const wanted = [...new Set(ids.filter((id): id is string => id !== null))];
  if (wanted.length === 0) return new Map();
  const { rows } = await sql<{ identity_id: string; name: string }>`
    select identity_id, name from app.names_of_people(${wanted}::uuid[])`.execute(ctx.trx);
  return new Map(rows.map(({ identity_id, name }) => [identity_id, name]));
}

/** Whose row it is. One that was removed keeps this when the person is invited again and has a newer row. */
const personOf = (row: StaffRow): string | null => row.identity_id ?? row.former_identity_id;

export async function showStaff(ctx: ReadContext, rows: readonly StaffRow[]): Promise<StaffMember[]> {
  const names = await namesOfPeople(
    ctx,
    rows.flatMap((row) => [personOf(row), row.invited_by]),
  );
  // An organization outside the scope of the caller is counted and not named.
  const organizations = await orgNames(
    ctx,
    rows.flatMap(({ scope_org_ids }) => scope_org_ids),
  );
  // Somebody who is invited again has not come on this row yet, although the platform knows them.
  const cameAs = (row: StaffRow) => (row.joined_at === null ? null : personOf(row));
  return rows.map((row) => ({
    id: row.id,
    identity_id: cameAs(row),
    name: names.get(cameAs(row) ?? '') ?? '',
    email: row.email,
    role: row.role as AdminRole,
    scope:
      row.role === 'scoped'
        ? {
            count: row.scope_org_ids.length,
            organizations: row.scope_org_ids.flatMap((id) => {
              const name = organizations.get(id);
              return name === undefined ? [] : [{ id, name }];
            }),
          }
        : null,
    state: row.state as StaffMember['state'],
    is_you: cameAs(row) !== null && cameAs(row) === ctx.who.identity_id,
    last_sign_in_at: row.last_sign_in_at,
    invited_by: row.invited_by === null ? null : (names.get(row.invited_by) ?? null),
    invited_at: row.invited_at,
    joined_at: row.joined_at,
    removed_at: row.removed_at,
  }));
}

export async function listStaff(
  ctx: ReadContext,
  input: { cursor?: string | undefined; limit: number; include_removed: boolean },
) {
  const { rows } = await sql<StaffRow & { place: Date }>`
    select * from (
      select *, date_trunc('milliseconds', invited_at) as place from platform_staff
    ) as own
    where (own.state <> 'removed' or ${input.include_removed})
      and ${isAfter('own.place', 'own.id', readCursor(input.cursor))}
    order by own.place desc, own.id desc limit ${input.limit + 1}`.execute(ctx.trx);
  const shown = new Map((await showStaff(ctx, rows)).map((member) => [member.id, member]));
  const page = toPage(
    rows,
    input.limit,
    ({ place, id }) => [place, id],
    ({ id }) => shown.get(id) as StaffMember,
  );
  const counted = await ctx.trx
    .selectFrom('platform_staff')
    .select(['role', 'state'])
    .where('state', '!=', 'removed')
    .execute();
  const roles = adminRoles.map(({ key, may }) => ({
    role: key,
    may,
    active: counted.filter(({ role, state }) => role === key && state === 'active').length,
    invited: counted.filter(({ role, state }) => role === key && state === 'invited').length,
  }));
  return { ...page, roles };
}

type Invite = AdminInput<'staff.invite'>;

/** What the role comes with: the organizations by name for a scoped admin, and nothing for the others. */
export async function scopeFor(
  ctx: ReadContext,
  given: { role: AdminRole; scope_org_ids?: string[] | undefined },
) {
  if (given.role !== 'scoped') {
    if (given.scope_org_ids === undefined) return [];
    throw refuse.invalid('scope_org_ids', 'Only a scoped admin has organizations of their own.');
  }
  const ids = [...new Set(given.scope_org_ids ?? [])];
  if (ids.length === 0) {
    throw refuse.invalid('scope_org_ids', 'Say which organizations a scoped admin sees.');
  }
  const names = await orgNames(ctx, ids);
  return ids.map((id) => {
    const name = names.get(id);
    if (name === undefined) throw refuse.notFound('organization');
    return { id, name };
  });
}

/** Refuses an address that is on the team. Answers the row of somebody who was removed from it. */
async function beforeInvite(ctx: ReadContext, email: string) {
  const { rows } = await sql<{ id: string; identity_id: string | null; state: StaffMember['state'] }>`
    select * from app.staff_by_address(${email})`.execute(ctx.trx);
  const [row] = rows;
  if (row?.state === 'active') throw refuse.state('active', 'This person is on the team. Change their role.');
  if (row?.state === 'invited') {
    throw refuse.state(
      'invited',
      'This address is invited. Signing in to the admin app with it opens the place.',
    );
  }
  return rows.find(({ identity_id }) => identity_id !== null);
}

export async function sayInvite(ctx: ReadContext, input: Invite): Promise<{ what: string }> {
  const scope = await scopeFor(ctx, input);
  await beforeInvite(ctx, input.email);
  const { key, may } = adminRoles.find(({ key: role }) => role === input.role) ?? adminRoles[0];
  const sees = scope.length === 0 ? '' : ` They see ${scope.map(({ name }) => name).join(', ')}.`;
  return {
    what: `${input.email} would join the platform's team with the role ${key}: ${may}.${sees} A mail tells them, and their first sign-in with this address opens the place.`,
  };
}

export async function inviteStaff(ctx: WriteContext, input: Invite): Promise<StaffMember> {
  const scope = await scopeFor(ctx, input);
  // Two calls for one address: the second waits here and then finds the first.
  await sql`select pg_advisory_xact_lock(hashtextextended(${`staff ${input.email}`}, 0))`.execute(ctx.trx);
  const before = await beforeInvite(ctx, input.email);
  // An identity stands in one row: the new one takes it over, and the old one goes on saying whose it was.
  if (before !== undefined) {
    await ctx.trx
      .updateTable('platform_staff')
      .set({ identity_id: null, former_identity_id: before.identity_id })
      .where('id', '=', before.id)
      .execute();
  }
  const row = await ctx.trx
    .insertInto('platform_staff')
    .values({
      id: ctx.ids.next(),
      email: input.email,
      identity_id: before?.identity_id ?? null,
      role: input.role,
      scope_org_ids: scope.map(({ id }) => id),
      invited_by: ctx.who.identity_id,
      invited_at: ctx.now,
    })
    .returningAll()
    .executeTakeFirstOrThrow();
  await ctx.created({ table: 'platform_staff', id: row.id, state: 'invited' });
  ctx.record({ kind: 'platform_staff', id: row.id, name: row.email });
  ctx.audit({ details: { role: row.role, scope_org_ids: row.scope_org_ids } });
  await ctx.enqueue({
    kind: 'notify.system_mail',
    payload: { staff_id: row.id },
    key: `staff-invitation:${row.id}`,
  });
  const [shown] = await showStaff(ctx, [row]);
  return shown as StaffMember;
}

type RoleSet = AdminInput<'staff.role_set'>;

/** Another owner who can act. One whose account is disabled signs in nowhere (24 section 4). */
async function hasOtherOwner(ctx: ReadContext, staffId: string): Promise<boolean> {
  const { rows } = await sql`
    select from app.acting_staff_owners() as owner (id) where owner.id <> ${staffId} limit 1`.execute(
    ctx.trx,
  );
  return rows.length > 0;
}

/**
 * Reads the person and refuses what may not happen to them. With `lock` it keeps the owners as they are until
 * the change is done: of two that would each take away one of the last two owners, the second sees one left.
 */
async function staffFor(
  ctx: ReadContext,
  id: string,
  to: AdminRole | 'removed',
  lock: boolean,
): Promise<StaffRow> {
  if (lock) {
    await ctx.trx
      .selectFrom('platform_staff')
      .select('id')
      .where('role', '=', 'owner')
      .where('state', '=', 'active')
      .orderBy('id')
      .forUpdate()
      .execute();
  }
  const row = await ctx.trx
    .selectFrom('platform_staff')
    .selectAll()
    .where('id', '=', id)
    .$if(lock, (query) => query.forUpdate())
    .executeTakeFirst();
  if (row === undefined) throw refuse.notFound('person');
  if (row.state === 'removed') {
    throw refuse.state(
      'removed',
      'This person is not on the team any more. Invite them again.',
      'staff.invite',
    );
  }
  // Somebody who was invited as an owner and never came keeps nobody's place.
  if (row.state === 'active' && row.role === 'owner' && to !== 'owner' && !(await hasOtherOwner(ctx, id))) {
    throw refuse.state('last owner', 'The platform has an owner. Make another person an owner first.');
  }
  return row;
}

const called = async (ctx: ReadContext, row: StaffRow): Promise<string> => {
  const [shown] = await showStaff(ctx, [row]);
  return shown === undefined || shown.name === '' ? row.email : String(shown.name);
};

/** The role and the organizations are those already. */
const isSo = (row: StaffRow, role: AdminRole, scope: readonly { id: string }[]): boolean =>
  row.role === role &&
  row.scope_org_ids.length === scope.length &&
  scope.every(({ id }) => row.scope_org_ids.includes(id));

export async function sayRoleSet(ctx: ReadContext, input: RoleSet): Promise<{ what: string }> {
  const row = await staffFor(ctx, input.staff_id, input.role, false);
  const scope = await scopeFor(ctx, input);
  const who = await called(ctx, row);
  if (isSo(row, input.role, scope)) return { what: `${who} has the role ${input.role} already.` };
  const may = adminRoles.find(({ key }) => key === input.role)?.may ?? '';
  const sees = scope.length === 0 ? '' : ` They would see ${scope.map(({ name }) => name).join(', ')}.`;
  return {
    what: `${who} would have the role ${input.role}: ${may}. It is ${row.role} now.${sees} It holds from their next call, for their agents too.`,
  };
}

export async function setStaffRole(ctx: WriteContext, input: RoleSet): Promise<StaffMember> {
  const before = await staffFor(ctx, input.staff_id, input.role, true);
  const scope = await scopeFor(ctx, input);
  const ids = scope.map(({ id }) => id);
  ctx.record({ kind: 'platform_staff', id: before.id, name: before.email });
  ctx.audit({
    details: {
      before: { role: before.role, scope_org_ids: before.scope_org_ids },
      after: { role: input.role, scope_org_ids: ids },
    },
  });
  if (isSo(before, input.role, scope)) ctx.unchanged();
  const row = await ctx.trx
    .updateTable('platform_staff')
    .set({ role: input.role, scope_org_ids: ids })
    .where('id', '=', before.id)
    .returningAll()
    .executeTakeFirstOrThrow();
  const [shown] = await showStaff(ctx, [row]);
  return shown as StaffMember;
}

export async function sayStaffRemoval(ctx: ReadContext, id: string): Promise<{ what: string }> {
  const row = await staffFor(ctx, id, 'removed', false);
  const who = await called(ctx, row);
  return {
    what:
      row.state === 'invited'
        ? `${who} was invited and has not come. The invitation would hold no more.`
        : `${who} would leave the platform's team, where they are ${row.role} now. Their admin sessions and agent logins end at once. What they did keeps their name.`,
  };
}

export async function removeStaff(ctx: WriteContext, id: string) {
  const before = await staffFor(ctx, id, 'removed', true);
  await ctx.transition({
    table: 'platform_staff',
    id,
    to: 'removed',
    from: ['invited', 'active'],
    set: { removed_at: ctx.now, removed_by: ctx.who.identity_id },
  });
  const ended = await endAccessOfStaff(ctx, id);
  ctx.record({ kind: 'platform_staff', id, name: before.email });
  const counts = { logins_ended: ended.logins, tokens_ended: ended.tokens };
  ctx.audit({ details: { role: before.role, ...counts } });
  const row = await ctx.trx
    .selectFrom('platform_staff')
    .selectAll()
    .where('id', '=', id)
    .executeTakeFirstOrThrow();
  const [shown] = await showStaff(ctx, [row]);
  return { ...(shown as StaffMember), ...counts };
}
