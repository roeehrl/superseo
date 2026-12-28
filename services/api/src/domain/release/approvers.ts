/**
 * Who may say yes: the approver rule (D45). It holds for a yes for one item, and for giving, declining,
 * renewing and resuming a standing approval. The rule in force at that moment counts.
 */
import { type MainRole, mainRoleReaches } from '@superseo/api-contract/manifest/access';
import { refuse } from '@superseo/api-contract/ops';
import { isMainOperation, mainOperation } from '@superseo/api-contract/registry';
import type { Trx } from '@superseo/db';
import type { Desk } from './desk.ts';

export type ApproverRule = 'any_member' | 'admins' | 'account_owner';

/** Whose yes is needed: the account or the mailbox that it leaves from, and the operation that runs. */
export interface NeedsYes {
  readonly account_id: string | null;
  readonly mailbox_id: string | null;
  readonly operation?: string;
}

export interface Member {
  readonly id: string;
  readonly role: string;
}

/** A person under their own first-party session. */
export interface SignedIn extends Member {
  readonly sessionId: string;
  readonly channel: 'app' | 'phone' | 'approval_page';
}

/**
 * The person who calls, under their own session. Everyone else is refused: an agent at any level, a token, a
 * job, the `ops` tool and "View as".
 */
export function signedIn(desk: Desk, screen: 'ApprovalDetail' | 'StandingApprovalDetail'): SignedIn {
  const { caller } = desk.call;
  const channel = caller.kind === 'person' ? caller.channel : null;
  if (
    caller.kind !== 'person' ||
    caller.server !== 'main' ||
    caller.sessionId === null ||
    caller.membershipId === null ||
    caller.role === null ||
    (channel !== 'app' && channel !== 'phone' && channel !== 'approval_page')
  ) {
    const own = screen === 'ApprovalDetail' ? 'approval.cancel' : 'standing.propose';
    throw refuse.never({
      text: `Only a person does this, under their own session, on ${screen}.`,
      operation: own,
      screen,
    });
  }
  return { id: caller.membershipId, role: caller.role, sessionId: caller.sessionId, channel };
}

export async function approverRule(trx: Trx, orgId: string): Promise<ApproverRule> {
  const settings = await trx
    .selectFrom('org_settings')
    .select('approver_rule')
    .where('org_id', '=', orgId)
    .executeTakeFirstOrThrow();
  return settings.approver_rule as ApproverRule;
}

/** The member whose account or mailbox it is. Null for the organization's own, and where none is named. */
async function ownerOf(trx: Trx, orgId: string, about: NeedsYes): Promise<string | null> {
  if (about.account_id !== null) {
    const account = await trx
      .selectFrom('accounts')
      .select('owner_id')
      .where('org_id', '=', orgId)
      .where('id', '=', about.account_id)
      .executeTakeFirst();
    return account?.owner_id ?? null;
  }
  if (about.mailbox_id !== null) {
    const mailbox = await trx
      .selectFrom('mailboxes')
      .select('owner_member_id')
      .where('org_id', '=', orgId)
      .where('id', '=', about.mailbox_id)
      .executeTakeFirst();
    return mailbox?.owner_member_id ?? null;
  }
  return null;
}

export interface MayNot {
  readonly needs: string;
  readonly text: string;
}

/** Null: this member may say yes. Otherwise who may. Without `under` it is the rule of today. */
export async function mayNotApprove(
  trx: Trx,
  orgId: string,
  member: Member,
  about: NeedsYes,
  under?: ApproverRule,
): Promise<MayNot | null> {
  const reaches = (role: MainRole) => mainRoleReaches(member.role as MainRole, role);
  const own =
    about.operation !== undefined && isMainOperation(about.operation)
      ? (mainOperation(about.operation).role as MainRole)
      : 'member';
  const least = own === ('signed_in' as string) || own === 'viewer' ? 'member' : own;
  if (!reaches(least)) return { needs: least, text: `This needs the role ${least}.` };
  // A GitHub member-token reply always requires the authorizing maintainer regardless of org approver_rule.
  if (about.account_id !== null) {
    const githubAccount = await trx
      .selectFrom('accounts as a')
      .innerJoin('venues as v', 'v.id', 'a.venue_id')
      .select(['a.owner_id', 'a.github_login'])
      .where('a.org_id', '=', orgId)
      .where('a.id', '=', about.account_id)
      .where('v.network', '=', 'github')
      .executeTakeFirst();
    if (githubAccount?.owner_id != null && githubAccount.github_login !== null) {
      return githubAccount.owner_id === member.id
        ? null
        : {
            needs: 'account owner',
            text: 'Only the authorizing maintainer may approve a GitHub reply under their account.',
          };
    }
  }
  const rule = under ?? (await approverRule(trx, orgId));
  if (rule === 'any_member') return null;
  if (rule === 'account_owner') {
    const owner = await ownerOf(trx, orgId, about);
    if (owner !== null) {
      return owner === member.id
        ? null
        : { needs: 'account owner', text: 'Here only the owner of the account may approve.' };
    }
  }
  // An account of the organization itself has no owner, so its admins stand for it.
  return reaches('admin') ? null : { needs: 'admin', text: 'Here only an admin may approve.' };
}

export async function checkApprover(desk: Desk, member: Member, about: NeedsYes): Promise<void> {
  const not = await mayNotApprove(desk.trx, desk.orgId, member, about);
  if (not !== null) throw refuse.role(not.needs, not.text);
}

interface Behind {
  readonly given_by: string | null;
  readonly given_at: Date | null;
  readonly renewed_by: string | null;
  readonly renewed_at: Date | null;
  readonly resumed_by: string | null;
  readonly resumed_at: Date | null;
}

/** The person whose yes a standing approval rests on today: who gave it, or who renewed or resumed it last. */
export function standsBehind(row: Behind): string | null {
  const acts = [
    { by: row.given_by, at: row.given_at },
    { by: row.renewed_by, at: row.renewed_at },
    { by: row.resumed_by, at: row.resumed_at },
  ];
  let last: { by: string | null; at: number } = { by: null, at: Number.NEGATIVE_INFINITY };
  for (const { by, at } of acts) {
    if (by !== null && at !== null && at.getTime() >= last.at) last = { by, at: at.getTime() };
  }
  return last.by;
}

/** Why the person behind a standing approval may no longer approve it, `under` a rule or today's. Null: they may. */
export async function giverGone(
  trx: Trx,
  orgId: string,
  row: Behind & { account_id: string | null; mailbox_id: string | null },
  under?: ApproverRule,
): Promise<string | null> {
  const id = standsBehind(row);
  const member =
    id === null
      ? undefined
      : await trx
          .selectFrom('memberships')
          .select(['id', 'role', 'removed_at'])
          .where('org_id', '=', orgId)
          .where('id', '=', id)
          .executeTakeFirst();
  if (member === undefined || member.removed_at !== null) {
    return 'The person who gave it left the organization';
  }
  const not = await mayNotApprove(trx, orgId, member, row, under);
  return not === null ? null : 'The person who gave it may no longer approve';
}
