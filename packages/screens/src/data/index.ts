/** Reading and acting. The typed forms of these are what `screenHooks` of `@superseo/screens/define` gives. */
export type { ActOptions, ActState, OptimisticOperation } from './act.ts';
export type { Reading } from './cache.ts';
export type { DependsOn, EventPattern, RecordRef } from './events.ts';
export type { OutsideTexts, PagesOptions, Part, Placeholders, Read, ReadPages } from './read.ts';
export { type Act, roleReaches, useOffline, useReaches, useRole, useWhyNot } from './use-act.ts';
export { useEveryPage } from './use-every-page.ts';
export { type JobEnd, useJobEnd } from './use-job-end.ts';
