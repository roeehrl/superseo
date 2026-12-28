import type { Translator } from '@superseo/i18n';
import type { ComponentType } from 'react';
import type { PageName, ParamsOf } from './types.ts';

export interface TitleContext<Params> {
  readonly params: Params;
}

export interface ScreenOptions<Name extends PageName> {
  readonly Component: ComponentType<{ readonly params: ParamsOf<Name> }>;
  /**
   * What stands there for a role under the lowest one, where the design gives such a person a part of the screen, as
   * the access log does. It has its own title and says what the whole needs. Left out: the page that names the role
   * and who can change that (18a section 5). No agent may open the screen for them either way.
   */
  readonly Below?: ComponentType<{ readonly params: ParamsOf<Name> }> | undefined;
  /** Its name in the tab, the history and the header of a phone. */
  readonly title: (t: Translator, context: TitleContext<ParamsOf<Name>>) => string;
}

export interface ScreenDefinition {
  readonly name: string;
  readonly Component: ComponentType<{ readonly params: Readonly<Record<string, unknown>> }>;
  readonly Below?: ComponentType<{ readonly params: Readonly<Record<string, unknown>> }> | undefined;
  readonly title: (t: Translator, context: TitleContext<Readonly<Record<string, unknown>>>) => string;
}

/**
 * A screen: the default export of `apps/<app>/src/screens/<group>/<Name>/index.tsx`.
 *
 *   const { useRead, useAct } = screenHooks('Lessons');
 *   export default defineScreen('Lessons', { Component: Lessons, title: (t) => t('lessons.title') });
 *
 * Everything else about it is its line of the screen list. The registry holds screens of all kinds, so the
 * parameters are typed here and nowhere behind it: the host gives a component what its own line describes.
 */
export const defineScreen = <Name extends PageName>(
  name: Name,
  options: ScreenOptions<Name>,
): ScreenDefinition => ({
  name,
  Component: options.Component as unknown as ScreenDefinition['Component'],
  ...(options.Below === undefined ? {} : { Below: options.Below as unknown as ScreenDefinition['Below'] }),
  title: options.title as unknown as ScreenDefinition['title'],
});
