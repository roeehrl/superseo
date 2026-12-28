/// <reference types="node" />
/**
 * For the tests of the screens. The generator writes `src/screens/testing.generated.ts` in each app, which gives
 * `renderScreen` and `conformsToList` for the screens of that app.
 */
import type { AppDefinition } from '../define/app.ts';
import type { PageName, Server, ServerOf } from '../define/types.ts';
import { type ConformOptions, conforms } from './conforms.ts';
import { type Rendered, type RenderOptions, renderPage } from './render.tsx';

/** The same id for the same words, for the records of a test: `fixedId('lesson', 'first')`. */
export { fixedId } from '@superseo/testing/ids';
export {
  type Answers,
  away,
  broken,
  type CallMade,
  needsConfirm,
  ok,
  type Reply,
  refused,
  released,
  stuck,
  waits,
} from './answers.ts';
export { type AuthAnswers, apiOrigin, createFakeApi, type FakeApi, type FakeHealth } from './api.ts';
export { expectNoViolation } from './conforms.ts';
export { codonic, personOf, signedInJustNow, tidewater } from './people.ts';
export { createFakePlatform, type FakePlatform } from './platform.ts';
export type { Rendered, RenderOptions } from './render.tsx';

type NameOn<Of extends Server> = { [Name in PageName]: Of extends ServerOf<Name> ? Name : never }[PageName];

export interface ScreenTests<Of extends Server> {
  renderScreen<const Name extends NameOn<Of>>(
    name: Name,
    options?: RenderOptions<Of, Name>,
  ): Promise<Rendered<Of>>;
  conformsToList<const Name extends NameOn<Of>>(
    name: Name,
    options?: Omit<ConformOptions<Of>, 'params'> & Pick<RenderOptions<Of, Name>, 'params'>,
  ): void;
}

export const screenTests = <const Of extends Server>(app: AppDefinition, _server: Of): ScreenTests<Of> => ({
  renderScreen: (name, options = {}) => renderPage<Of>(app, name, options as RenderOptions<Of>),
  conformsToList: (name, options = {}) => conforms<Of>(app, name, options as ConformOptions<Of>),
});
