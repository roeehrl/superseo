/**
 * What an end-to-end test of the admin app uses. One platform serves both apps, since a flow of the admin app ends
 * in the main one: "View as" is read in the customer's own access log (chapter 26 section 11, flow 10). So the
 * harness is one, and it stands beside the main app's tests.
 */
import { staff } from '../../../app/e2e/support/index.ts';
import type { VisitOptions } from '../../../app/e2e/support/people.ts';
import { test as both } from '../../../app/e2e/support/test.ts';

export * from '../../../app/e2e/support/index.ts';
export { staff };

/** `open` and `page` are of the admin app, unless a test says `{ app: 'app' }`. */
export const test = both.extend({
  open: async ({ visitors }, use) =>
    use((someone, options: VisitOptions = {}) => visitors.open(someone, { app: 'admin', ...options })),
  context: async ({ visitors }, use) => use(await visitors.context({ app: 'admin' })),
});
