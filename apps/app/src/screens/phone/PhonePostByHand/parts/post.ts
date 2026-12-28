/** Shared types and helpers for PhonePostByHand. Chapter 18b section 6.4. */
import type { DataOf } from '@superseo/screens/define';

export type Draft = DataOf<'main', 'draft.get'>;
export type Version = Draft['versions'][number];
export type Task = DataOf<'main', 'task.get'>;
export type Venue = DataOf<'main', 'venue.get'>;
export type LinkRecord = DataOf<'main', 'link.get'>;
export type Gate = Task['gates'][number];

export const postEvents = ['task.*', 'draft.*', 'placement.*', 'venue.*'] as const;
export const postRefresh = ['task.get', 'draft.get'] as const;

export const isOpen = ({ state }: Task): boolean =>
  !(['done', 'skipped', 'not_posted', 'cancelled'] as const).some((closed) => closed === state);

export const newestOf = ({ versions }: Draft): Version | null =>
  versions.reduce<Version | null>(
    (newest, one) => (newest === null || one.version > newest.version ? one : newest),
    null,
  );

export interface Points {
  readonly structure: readonly string[];
  readonly do_not: readonly string[];
  readonly timing: string | null;
  readonly why: string | null;
}

const linesOf = (value: unknown): readonly string[] =>
  Array.isArray(value) ? value.filter((one): one is string => typeof one === 'string') : [];
const lineOf = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);

export function pointsOf(version: Version | null): Points {
  const brief = version?.brief ?? {};
  return {
    structure: linesOf(brief.structure),
    do_not: linesOf(brief.do_not),
    timing: lineOf(brief.timing),
    why: lineOf(brief.why),
  };
}

export const unmetGateOf = (task: Task | null): Gate | null =>
  task?.gates.find((gate) => gate.state === 'not_met' || gate.state === 'failed') ?? null;

export interface PaceFull {
  readonly kind: 'community' | 'community_links' | 'account';
  readonly freeAt: string | null;
}

function accountFullOf(
  account: NonNullable<Venue['pace_left']>['accounts'][number],
  hasLink: boolean,
): { freeAt: string | null } | null {
  const caps = [
    account.per_day,
    account.per_week,
    account.community,
    hasLink ? account.community_links : null,
    account.posts_as_you,
  ];
  const full = caps.find((cap) => cap != null && cap.left === 0);
  return full == null ? null : { freeAt: full.free_at };
}

export const paceFullOf = (
  venue: Venue | null,
  options: { hasLink?: boolean; accountId?: string | null } = {},
): PaceFull | null => {
  const pace = venue?.pace_left;
  if (pace == null) return null;
  const hasLink = options.hasLink ?? false;
  if (pace.community != null && pace.community.left === 0) {
    return { kind: 'community', freeAt: pace.community.free_at };
  }
  if (hasLink && pace.community_links != null && pace.community_links.left === 0) {
    return { kind: 'community_links', freeAt: pace.community_links.free_at };
  }
  if (pace.accounts.length > 0) {
    const accountId = options.accountId ?? null;
    if (accountId !== null) {
      const matched = pace.accounts.find((one) => one.account.id === accountId);
      if (matched !== undefined) {
        const full = accountFullOf(matched, hasLink);
        if (full !== null) return { kind: 'account', freeAt: full.freeAt };
      }
    } else {
      const statuses = pace.accounts.map((one) => accountFullOf(one, hasLink));
      if (statuses.every((one) => one !== null)) {
        const earliest = statuses
          .map((one) => one.freeAt)
          .filter((at): at is string => at !== null)
          .sort()[0];
        return { kind: 'account', freeAt: earliest ?? null };
      }
    }
  }
  return null;
};

export const noonOf = (day: string): string => `${day}T12:00:00Z`;
export const countWords = (text: string): number => text.match(/\S+/gu)?.length ?? 0;
