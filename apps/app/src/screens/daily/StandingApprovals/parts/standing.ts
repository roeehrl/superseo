import { type DataOf, useWords } from '@superseo/screens/define';
import { standingName } from './name.ts';

export type Standing = DataOf<'main', 'standing.list'>['items'][number];
export type State = Standing['state'];

/** What an act on one makes old. */
export const refresh = ['standing.list', 'standing.release_list', 'queue.runway_get'] as const;

export const slash = ' · ';
/** A key of the data as words: `weekly_note` is "weekly note". */
export const plain = (key: string): string => key.replaceAll('_', ' ');

/** What one is called where its whole sentence would be too long. */
export function useNameOf(): (one: Pick<Standing, 'kind' | 'product' | 'place'>) => string {
  const { t } = useWords();
  return (one) => standingName(t, one);
}

/** The approver rule in words, for whom it leaves out. */
export const isLeftOut = ({ may_approve }: Pick<Standing, 'may_approve'>): boolean =>
  may_approve !== null && !may_approve.allowed;
export const notAllowed = (one: Pick<Standing, 'may_approve'>): string | undefined =>
  isLeftOut(one) ? (one.may_approve?.why ?? undefined) : undefined;
