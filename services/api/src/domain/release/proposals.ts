/** When a person approved five items of one scope as written, the supervisor proposes a standing approval. 22 §3. */
import {
  type StandingKind,
  standingKind,
  standingLimits,
} from '@superseo/api-contract/manifest/standing-kinds';
import type { Desk } from './desk.ts';

export interface ApprovedAsWritten {
  readonly kind: StandingKind;
  readonly product_id: string;
  readonly venue_id: string | null;
  readonly account_id: string | null;
  readonly mailbox_id: string | null;
  readonly route: string;
  readonly text_kind: string | null;
  readonly campaign_id: string | null;
  readonly approved: number;
  /** The newest three of them, to be its examples. */
  readonly examples: readonly string[];
}

/** The groups of like items that a person kept approving without a change, in the last 28 days. */
export async function approvedAsWritten(
  desk: Pick<Desk, 'trx' | 'orgId' | 'now'>,
): Promise<ApprovedAsWritten[]> {
  const since = new Date(desk.now.getTime() - standingLimits.propose_window_days * 86_400_000);
  const rows = await desk.trx
    .selectFrom('approvals as yes')
    .innerJoin('draft_versions as version', (join) =>
      join.onRef('version.id', '=', 'yes.draft_version_id').onRef('version.org_id', '=', 'yes.org_id'),
    )
    .select([
      'yes.standing_kind',
      'yes.product_id',
      'yes.venue_id',
      'yes.account_id',
      'yes.mailbox_id',
      'yes.route',
      'yes.text_kind',
      'yes.campaign_id',
      'version.id as version_id',
    ])
    .where('yes.org_id', '=', desk.orgId)
    .where('yes.kind', '=', 'item')
    .where('yes.state', 'in', ['approved', 'used'])
    .where('yes.waits_because', 'in', ['no_standing', 'standing_paused'])
    .where('yes.decided_at', '>=', since)
    .where('version.author_kind', '=', 'platform_agent')
    .orderBy('yes.decided_at', 'desc')
    .execute();
  const groups = new Map<string, ApprovedAsWritten & { approved: number; examples: string[] }>();
  for (const { version_id, ...row } of rows) {
    if (row.standing_kind === null || row.product_id === null || row.route === null) continue;
    const kind = row.standing_kind as StandingKind;
    const place = standingKind(kind).names_venue ? row.venue_id : null;
    const key = JSON.stringify({ ...row, venue_id: place });
    const group = groups.get(key) ?? {
      ...row,
      kind,
      product_id: row.product_id,
      route: row.route,
      venue_id: place,
      approved: 0,
      examples: [],
    };
    group.approved += 1;
    if (group.examples.length < standingLimits.examples) group.examples.push(version_id);
    groups.set(key, group);
  }
  return [...groups.values()]
    .filter(({ approved }) => approved >= standingLimits.propose_after_approvals)
    .map(
      ({
        kind,
        product_id,
        venue_id,
        account_id,
        mailbox_id,
        route,
        text_kind,
        campaign_id,
        approved,
        examples,
      }) => ({
        kind,
        product_id,
        venue_id,
        account_id,
        mailbox_id,
        route,
        text_kind,
        campaign_id,
        approved,
        examples,
      }),
    );
}
