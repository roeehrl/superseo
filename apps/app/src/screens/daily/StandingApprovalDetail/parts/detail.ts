import type { DataOf } from '@superseo/screens/define';

export type Detail = DataOf<'main', 'standing.get'>;
export type Released = DataOf<'main', 'standing.release_list'>['items'][number];

/** What an act on it makes old. */
export const refresh = [
  'standing.get',
  'standing.preview',
  'standing.release_list',
  'approval.list',
  'event.list',
] as const;

export const isOver = ({ state }: Pick<Detail, 'state'>): boolean =>
  state === 'ended' || state === 'declined';

export const slash = ' · ';
/** A key of the data as words: `weekly_note` is "weekly note". */
export const plain = (key: string): string => key.replaceAll('_', ' ');
