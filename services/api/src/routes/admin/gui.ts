import contracts, { adminPageResultSchema } from '@superseo/api-contract/ops/admin/gui';
import { adminRoutes, beforeTx } from '../../declare.ts';
import {
  finishIntent,
  finishSeeView,
  listViews,
  postResult,
  prepareIntent,
  prepareSeeView,
  readPrefs,
  registerView,
  removeLink,
  reportView,
  savePrefs,
  screenManifest,
  setLink,
  stopShowing,
} from '../../domain/gui/index.ts';

export default adminRoutes(contracts, {
  'gui.manifest': { run: () => screenManifest.admin },
  'gui.view_list': { run: (ctx) => listViews(ctx) },
  'gui.view_state_get': beforeTx({
    // Each intent writes one audit row (18b section 4.6), and this READ sends a look.
    leaves_log: true,
    before: (ctx, { view_id }) => prepareSeeView(ctx, view_id, adminPageResultSchema),
    run: (ctx, _input, pre) => finishSeeView(ctx, pre),
  }),
  'gui.intent_send': beforeTx({
    before: (ctx, input) => prepareIntent(ctx, input, adminPageResultSchema),
    run: (ctx, input, pre) => finishIntent(ctx, input, pre),
  }),
  'gui.link_set': { run: (ctx, { view_id }) => setLink(ctx, view_id) },
  'gui.link_remove': { run: (ctx, { view_id }) => removeLink(ctx, view_id) },
  'gui.prefs_get': {
    async run(ctx) {
      const { showing_level } = await readPrefs(ctx);
      return { showing_level };
    },
  },
  'gui.prefs_set': {
    async run(ctx, input) {
      const { showing_level } = await savePrefs(ctx, input);
      return { showing_level };
    },
  },
  'gui.view_register': { run: (ctx, input) => registerView(ctx, input) },
  'gui.view_state_put': { run: (ctx, { view_id, ...state }) => reportView(ctx, view_id, state) },
  'gui.view_result_post': { run: (ctx, input) => postResult(ctx, input) },
  'gui.showing_stop': { run: (ctx, { view_id }) => stopShowing(ctx, view_id, true) },
  'gui.showing_resume': { run: (ctx, { view_id }) => stopShowing(ctx, view_id, false) },
});
