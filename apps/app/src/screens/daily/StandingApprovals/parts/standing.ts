import type { DataOf } from '@superseo/screens/define';

export { useStandingName as useNameOf } from '@superseo/screens/records';

export type Standing = DataOf<'main', 'standing.list'>['items'][number];
export type State = Standing['state'];

/** What an act on one makes old. */
export const refresh = ['standing.list', 'standing.release_list', 'queue.runway_get'] as const;

export const slash = ' · ';
/** A key of the data as words: `weekly_note` is "weekly note". */
export const plain = (key: string): string => key.replaceAll('_', ' ');

/** The approver rule in words, for whom it leaves out. */
export const isLeftOut = ({ may_approve }: Pick<Standing, 'may_approve'>): boolean =>
  may_approve !== null && !may_approve.allowed;
export const notAllowed = (one: Pick<Standing, 'may_approve'>): string | undefined =>
  isLeftOut(one) ? (one.may_approve?.why ?? undefined) : undefined;
