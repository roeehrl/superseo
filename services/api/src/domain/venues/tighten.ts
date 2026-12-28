/** `venue.override_set`: an admin makes one place stricter for the organization. Chapter 13 section 3, D30. */
import { type TextTier, textTier } from '@superseo/api-contract/manifest/guardrails';
import { refuse } from '@superseo/api-contract/ops';
import type { WrittenPacing } from '@superseo/api-contract/ops/main/venue';
import { type JsonObject, json } from '@superseo/db';
import type { Pacing } from '@superseo/guardrails/shapes';
import type { WriteContext } from '../../context.ts';
import { isSame } from './entry.ts';
import type { Held } from './override.ts';
import type { Limits } from './pacing.ts';

export interface Tightening {
  readonly text_tier?: TextTier | null | undefined;
  readonly pacing?: Partial<WrittenPacing> | null | undefined;
  readonly paused?: boolean | undefined;
}

const caps = {
  account_per_day: 'account_per_day',
  account_per_week: 'account_per_week',
  open_pull_requests_most: 'open_pull_requests_most',
} as const satisfies Partial<Record<keyof WrittenPacing, keyof Limits>>;

/** An override is refused where it is looser than what holds without it, or where the place has no such limit. */
function checkPacing(name: string, limits: Limits, given: Partial<WrittenPacing>): void {
  const wrong = (field: string, text: string) => refuse.invalid(`pacing.${field}`, text);
  const none = (field: string) => wrong(field, `${name} has no such limit.`);
  const looser = (field: string, rule: string) =>
    wrong(field, `An override only tightens. The limit there is ${rule}.`);
  for (const [field, limit] of Object.entries(caps) as [keyof typeof caps, keyof typeof caps][]) {
    const value = given[field];
    const most = limits[limit];
    if (value === undefined) continue;
    if (most === null) throw none(field);
    if (value > most) throw looser(field, `${most}`);
  }
  const { minutes_after_last_post: minutes, community, share_percent_most: share, listing_change } = given;
  if (minutes !== undefined) {
    if (limits.minutes_after_last_post === null) throw none('minutes_after_last_post');
    if (minutes < limits.minutes_after_last_post) {
      throw looser('minutes_after_last_post', `${limits.minutes_after_last_post} minutes`);
    }
  }
  if (community !== undefined) {
    // A whole network has no cap of its own for all accounts together. One of the organization's is tighter.
    if (limits.account_per_day === null) throw none('community');
    const { posts, days } = limits.community ?? { posts: Number.POSITIVE_INFINITY, days: 1 };
    if (community.posts * days > posts * community.days)
      throw looser('community', `${posts} in ${days} days`);
  }
  if (share !== undefined) {
    if (limits.promotional_share === null) throw none('share_percent_most');
    if (share > limits.promotional_share.percent) {
      throw looser('share_percent_most', `${limits.promotional_share.percent}%`);
    }
  }
  if (listing_change !== undefined) {
    if (limits.listing_change === null) throw none('listing_change');
    const { changes, days } = limits.listing_change;
    if (listing_change.changes * days > changes * listing_change.days) {
      throw looser('listing_change', `${changes} in ${days} days`);
    }
  }
}

/** Answers null when everything stood as it was asked, and otherwise the id of the override. */
export async function tighten(ctx: WriteContext, held: Held, asked: Tightening): Promise<string | null> {
  const { entry, own, without } = held;
  const { text_tier, pacing, paused } = asked;
  if (text_tier != null && textTier(text_tier).strictness < textTier(without.text_tier).strictness) {
    throw refuse.invalid(
      'text_tier',
      `An override only tightens, and this place is ${textTier(without.text_tier).name}.`,
    );
  }
  if (pacing != null) checkPacing(entry.name, without.limits, pacing);
  const next = {
    text_tier: text_tier === undefined ? (own?.text_tier ?? null) : text_tier,
    pacing: pacing === undefined ? ((own?.pacing ?? null) as Pacing | null) : pacing,
  };
  const isTightened =
    next.text_tier !== (own?.text_tier ?? null) || !isSame(next.pacing, own?.pacing ?? null);
  // The pause of the whole site is set and taken away at the site.
  const isPausing = paused !== undefined && paused !== (own?.paused_at != null);
  if (!isTightened && !isPausing) return null;
  const { membership_id: by, login_id: via } = ctx.who;
  const isLeft = next.text_tier !== null || next.pacing !== null;
  const set = {
    ...(isTightened
      ? {
          text_tier: next.text_tier,
          pacing: next.pacing === null ? null : json(next.pacing as JsonObject),
          tightened_by: isLeft ? by : null,
          tightened_via_login_id: isLeft ? via : null,
          tightened_at: isLeft ? ctx.now : null,
        }
      : {}),
    ...(isPausing
      ? {
          paused_at: paused ? ctx.now : null,
          paused_by: paused ? by : null,
          paused_via_login_id: paused ? via : null,
        }
      : {}),
    // Whoever sets it has the entry in front of them.
    review_asked_at: null,
  };
  const { id } = await ctx.trx
    .insertInto('org_venue_overrides')
    .values({ org_id: ctx.orgId, venue_id: entry.id, ...set })
    .onConflict((conflict) => conflict.columns(['org_id', 'venue_id']).doUpdateSet(set))
    .returning('id')
    .executeTakeFirstOrThrow();
  ctx.record({ kind: 'org_venue_override', id, name: entry.name });
  return id;
}
