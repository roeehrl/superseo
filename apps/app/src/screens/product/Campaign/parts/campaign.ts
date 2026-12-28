/** What the parts of Campaign share: types, refresh list, and state looks. Chapter 18a section 9.4. */
import type { DataOf } from '@superseo/screens/define';
import type { ChipProps } from '@superseo/ui';

export type CampaignRow = DataOf<'main', 'campaign.list'>['items'][number];
export type CampaignFull = DataOf<'main', 'campaign.get'>;
export type CampaignVenue = CampaignFull['venues'][number];
export type TaskItem = DataOf<'main', 'task.list'>['items'][number];
export type RevisionItem = DataOf<'main', 'revision.list'>['items'][number];
export type DecisionItem = DataOf<'main', 'decision.list'>['items'][number];
export type PlacementItem = DataOf<'main', 'placement.list'>['items'][number];
export type LinkStat = DataOf<'main', 'link.stats'>['items'][number];
export type AccountItem = DataOf<'main', 'account.list'>['items'][number];
export type StandingItem = DataOf<'main', 'standing.list'>['items'][number];
export type RunItem = DataOf<'main', 'run.list'>['items'][number];

export const refresh = [
  'campaign.list',
  'campaign.get',
  'task.list',
  'revision.list',
  'decision.list',
  'audience.get',
  'placement.list',
  'link.stats',
  'queue.calendar',
  'run.list',
  'product.get',
  'queue.runway_get',
] as const;

export const campaignLooks = {
  proposed: 'magenta',
  active: 'fair',
  paused: 'watch',
  finished: 'plain',
  discarded: 'plain',
} as const satisfies Record<CampaignRow['state'], ChipProps['state']>;

export const taskLooks = {
  scheduled: 'plain',
  preparing: 'sea',
  needs_person: 'magenta',
  held: 'watch',
  sending: 'sea',
  done: 'fair',
  skipped: 'plain',
  not_posted: 'plain',
  cancelled: 'plain',
} as const satisfies Record<TaskItem['state'], ChipProps['state']>;

/** Pick the default campaign for `/p/:product/campaigns`: newest active, or else newest overall. */
export function chooseCampaign(items: readonly CampaignRow[], asked: string | null): string | null {
  if (asked !== null) return asked;
  return items.find(({ state }) => state === 'active')?.id ?? items[0]?.id ?? null;
}
