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

export const paceFullOf = (venue: Venue | null): { freeAt: string | null } | null => {
  const community = venue?.pace_left?.community;
  if (community != null && community.left === 0) return { freeAt: community.free_at };
  return null;
};

export const noonOf = (day: string): string => `${day}T12:00:00Z`;
export const countWords = (text: string): number => text.match(/\S+/gu)?.length ?? 0;
