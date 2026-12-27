/**
 * What the screens of both apps stand on. Import the part that is needed:
 *
 *   @superseo/screens/define     defineScreen, screenHooks, shellHooks, useOpenScreen
 *   @superseo/screens/data       useRole, useReaches, useOffline, and the types of a reading and an act
 *   @superseo/screens/answer     ActButton, ActAnswer, Reading, ListReading, RefusalNote, LevelPlaceholder
 *   @superseo/screens/form       ChangedNote, and the types of a form
 *   @superseo/screens/walk       WalkEnd and useWalk, for a page whose address has `walk`
 *   @superseo/screens/session    usePerson, useSignIn, useSignOut, useSwitchOrganization, usePreferences, usePush
 *   @superseo/screens/live       useLive, useNotLive
 *   @superseo/screens/platform   the clipboard, and the types of the edges
 *   @superseo/screens/testing    renderScreen and conformsToList, by `src/screens/testing.generated.ts` of an app
 */
export { defineScreen, screenHooks, shellHooks } from './define/index.ts';
