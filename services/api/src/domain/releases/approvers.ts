/** Who may say yes, as the pages of approvals and of standing approvals show it. D45, chapter 24 section 7. */
import { type MainRole, mainRoleReaches } from '@superseo/api-contract/manifest/access';
import type { Actor } from '@superseo/api-contract/ops';
import { sql } from 'kysely';
import type { ReadContext } from '../../context.ts';
import { type ApproverRule, approverRule, mayNotApprove, type NeedsYes } from '../release/approvers.ts';

export interface Approvers {
  readonly rule: ApproverRule;
  readonly members: Actor[];
}

interface Person {
  readonly membership_id: string;
  readonly role: MainRole;
  readonly name: string;
  readonly email: string;
}

const people = async (ctx: ReadContext): Promise<Person[]> =>
  (
    await sql<Person>`select membership_id, role, name, email from app.people_of_org()
      where state = 'active'`.execute(ctx.trx)
  ).rows;

const actor = ({ membership_id, name, email }: Person): Actor => ({
  id: membership_id,
  name: name === '' ? email : name,
  via: null,
});

/** Those whose account or mailbox it can be, for the rule that asks its owner. */
async function owners(ctx: ReadContext): Promise<ReadonlySet<string | null>> {
  const accounts = await ctx.trx
    .selectFrom('accounts')
    .select('owner_id')
    .where('org_id', '=', ctx.orgId)
    .where('removed_at', 'is', null)
    .execute();
  const mailboxes = await ctx.trx
    .selectFrom('mailboxes')
    .select('owner_member_id')
    .where('org_id', '=', ctx.orgId)
    .execute();
  return new Set([
    ...accounts.map(({ owner_id }) => owner_id),
    ...mailboxes.map(({ owner_member_id }) => owner_member_id),
  ]);
}

/** Everybody who may approve today, or, with `about`, who may approve this one item. */
export async function approversOf(ctx: ReadContext, about?: NeedsYes): Promise<Approvers> {
  const rule = await approverRule(ctx.trx, ctx.orgId);
  const members: Actor[] = [];
  const all = await people(ctx);
  if (about !== undefined) {
    for (const person of all) {
      const member = { id: person.membership_id, role: person.role };
      if ((await mayNotApprove(ctx.trx, ctx.orgId, member, about)) === null) members.push(actor(person));
    }
    return { rule, members };
  }
  const own = rule === 'account_owner' ? await owners(ctx) : null;
  for (const person of all) {
    const may =
      mainRoleReaches(person.role, 'admin') ||
      (mainRoleReaches(person.role, 'member') &&
        (rule === 'any_member' || own?.has(person.membership_id) === true));
    if (may) members.push(actor(person));
  }
  return { rule, members };
}

export interface MayApprove {
  readonly allowed: boolean;
  readonly why: string | null;
}

/** Whether the caller may say yes to each item that is asked about. Null: the caller works for nobody. */
export function callerMayApprove(ctx: ReadContext): (about: NeedsYes) => Promise<MayApprove | null> {
  const { caller, who } = ctx;
  const known = new Map<string, MayApprove>();
  return async (about) => {
    if (who.membership_id === null) return null;
    if (caller.kind !== 'person' || caller.role === null) {
      return { allowed: false, why: 'Only a person says yes, under their own session in the app.' };
    }
    const key = JSON.stringify([about.account_id, about.mailbox_id, about.operation]);
    const before = known.get(key);
    if (before !== undefined) return before;
    const member = { id: who.membership_id, role: caller.role };
    const not = await mayNotApprove(ctx.trx, ctx.orgId, member, about);
    const answer = { allowed: not === null, why: not?.text ?? null };
    known.set(key, answer);
    return answer;
  };
}
