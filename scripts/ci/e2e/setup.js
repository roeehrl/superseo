/**
 * Before the first test here: the database is up already (services.sh), and each app is built once for all jobs. As the
 * configuration, it is JavaScript because its types would bring in the whole API.
 */
import { prepareBuilds } from '../../../apps/app/e2e/support/build.ts';

export default function setup() {
  if (process.env.WITH_LOCK_HELD === undefined) {
    throw new Error(
      'Playwright is a heavy command. Run it as: bash scripts/with-lock.sh bash scripts/ci/e2e/run.sh <app>',
    );
  }
  prepareBuilds(['app', 'admin']);
}
