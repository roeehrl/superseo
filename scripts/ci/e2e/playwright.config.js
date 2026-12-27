/**
 * The end-to-end tests of one app, as its own configuration has them, but for two things: the services are not those of
 * a machine of an engineer, and a failure is shown on the page of the run. E2E_APP names the app.
 *
 * It is JavaScript, so that the types of the harness do not come into the program that `tsc -p scripts` reads.
 */
import { fileURLToPath } from 'node:url';
import { endToEnd } from '../../../apps/app/e2e/support/config.ts';

const app = process.env.E2E_APP;
if (app !== 'app' && app !== 'admin') throw new Error('E2E_APP is app or admin');
const at = (path) => fileURLToPath(new URL(path, import.meta.url));

export default {
  ...endToEnd(new URL(`../../../apps/${app}/playwright.config.ts`, import.meta.url).href),
  globalSetup: at('./setup.js'),
  reporter: [['list'], ['github'], ['json', { outputFile: at(`../../../apps/${app}/dist/e2e.json`) }]],
};
