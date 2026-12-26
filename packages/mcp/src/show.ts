/** `show` of a tool's own answer, made in one place. Chapter 01 section 11. The pipeline makes it for an operation. */
import { type Server, type ShownScreen, screenOf, screenPath } from '@superseo/api-contract/ops';
import type { Answer } from '@superseo/api-contract/primitives';

export type Show = NonNullable<Answer<unknown>['show']>;

export interface ShowTargets {
  /** Where the work can be watched. */
  readonly while?: ShownScreen;
  /** Where the result stands. */
  readonly result?: ShownScreen;
}

/** The address of a screen in the app. Undefined for no such screen, or while a part of its path is missing. */
export function linkTo(server: Server, origin: string, target: ShownScreen): string | undefined {
  const path = screenPath(server, target.screen, target.params);
  return path === undefined ? undefined : new URL(path, origin).href;
}

const real = (server: Server, target: ShownScreen | undefined): target is ShownScreen =>
  target !== undefined && screenOf(server, target.screen) !== undefined;

export function showFor(server: Server, origin: string, targets: ShowTargets): Show | undefined {
  const during = real(server, targets.while) ? targets.while : undefined;
  const result = real(server, targets.result) ? targets.result : undefined;
  const shown = result ?? during;
  if (shown === undefined) return undefined;
  const link = linkTo(server, origin, shown);
  return {
    ...(during === undefined ? {} : { while: during }),
    ...(result === undefined ? {} : { result }),
    ...(link === undefined ? {} : { link }),
  };
}
