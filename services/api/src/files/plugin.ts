/** The download route of both servers. */
import { definePlugin } from '../wiring/define.ts';
import { registerDownloads } from './download.ts';

export default definePlugin({
  routes: ['download'],
  async register(app, api) {
    registerDownloads(app, api);
  },
});
