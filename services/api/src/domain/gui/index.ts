/** What the group `gui` of both servers shares. Chapter 01 section 11. */
export {
  finishIntent,
  finishSeeView,
  type PageResult,
  prepareIntent,
  prepareSeeView,
} from './intents.ts';
export { recordView, removeLink, setLink } from './links.ts';
export { postResult, registerView, reportView, stopShowing } from './page.ts';
export { appOf, readPrefs, savePrefs } from './prefs.ts';
export { checkReported, screenManifest, whyNotShown } from './screens.ts';
export {
  isLinkOf,
  listViews,
  openTabs,
  openView,
  personOf,
  pickOpenView,
  type ShownView,
  shownView,
} from './views.ts';
