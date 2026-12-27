import contracts, { mainPageResultSchema } from '@superseo/api-contract/ops/main/gui';
import { mainRoutes } from '../../declare.ts';
import {
  listViews,
  postResult,
  readPrefs,
  registerView,
  removeLink,
  reportView,
  savePrefs,
  screenManifest,
  seeView,
  sendIntent,
  setLink,
  stopShowing,
} from '../../domain/gui/index.ts';

export default mainRoutes(contracts, {
  'gui.manifest': { run: () => screenManifest.main },
  'gui.view_list': { run: (ctx) => listViews(ctx) },
  'gui.view_state_get': {
    // Each intent writes one audit row (18b section 4.6), and this READ sends a look.
    leaves_log: true,
    run: (ctx, { view_id }) => seeView(ctx, view_id, mainPageResultSchema),
  },
  'gui.intent_send': { run: (ctx, input) => sendIntent(ctx, input, mainPageResultSchema) },
  'gui.link_set': { run: (ctx, { view_id }) => setLink(ctx, view_id) },
  'gui.link_remove': { run: (ctx, { view_id }) => removeLink(ctx, view_id) },
  'gui.prefs_get': { run: (ctx) => readPrefs(ctx) },
  'gui.prefs_set': { run: (ctx, input) => savePrefs(ctx, input) },
  'gui.view_register': { run: (ctx, input) => registerView(ctx, input) },
  'gui.view_state_put': { run: (ctx, { view_id, ...state }) => reportView(ctx, view_id, state) },
  'gui.view_result_post': { run: (ctx, input) => postResult(ctx, input) },
  'gui.showing_stop': { run: (ctx, { view_id }) => stopShowing(ctx, view_id, true) },
  'gui.showing_resume': { run: (ctx, { view_id }) => stopShowing(ctx, view_id, false) },
});
