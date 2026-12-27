/** The words of this screen for its records, and what its parts share. */
import type { DataOf } from '@superseo/screens/define';
import type { State } from '@superseo/ui';

export type Draft = DataOf<'main', 'draft.get'>;
export type Version = Draft['versions'][number];
export type Task = DataOf<'main', 'task.get'>;
export type Gate = Task['gates'][number];
export type Venue = DataOf<'main', 'venue.get'>;

export const taskReads = ['task.get', 'draft.get', 'queue.calendar'] as const;

export const isOpen = ({ state }: Task): boolean =>
  !(['done', 'skipped', 'not_posted', 'cancelled'] as const).some((closed) => closed === state);

/** The newest version. A brief has one author, the Drafter, and an older version only says what it was. */
export const newestOf = ({ versions }: Draft): Version | null =>
  versions.reduce<Version | null>(
    (newest, one) => (newest === null || one.version > newest.version ? one : newest),
    null,
  );

export interface Points {
  readonly structure: readonly string[];
  readonly do_not: readonly string[];
  readonly gates: readonly string[];
  readonly timing: string | null;
  readonly why: string | null;
}
const linesOf = (value: unknown): readonly string[] =>
  Array.isArray(value) ? value.filter((one) => typeof one === 'string') : [];
const lineOf = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);

/** The points of the brief. It is stored as it was written, and each of them may be left out. */
export function pointsOf(version: Version | null): Points {
  const brief = version?.brief ?? {};
  return {
    structure: linesOf(brief.structure),
    do_not: linesOf(brief.do_not),
    gates: linesOf(brief.gates),
    timing: lineOf(brief.timing),
    why: lineOf(brief.why),
  };
}

export const placeName = ({ name, community }: Pick<Venue, 'name' | 'community'>): string =>
  community === null || name.includes(community) ? name : `${name}, ${community}`;

export const gateLooks = {
  met: 'fair',
  not_met: 'watch',
  failed: 'foul',
  unknown: 'plain',
} as const satisfies Record<Gate['state'], State>;

/** What only a person can see. The platform reads the others by itself (chapter 18a section 8.5). */
export const isYours = ({ key }: Gate): boolean => key === 'person' || key === 'account_may_post';
/** A gate on a release whose tag nobody named. */
export const wantsTag = ({ key, state, value }: Gate): boolean =>
  (key === 'release_tagged' || key === 'install_tested') && state !== 'met' && value === null;

/** A day of the calendar has no hour. At noon it is the same day in the zone that is shown. */
export const noonOf = (day: string): string => `${day}T12:00:00Z`;

export const countWords = (text: string): number => text.match(/\S+/gu)?.length ?? 0;
