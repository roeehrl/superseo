/** Before the first test: the lock, the database, and a build of each app that is as new as its source. */
import { prepareBuilds, prepareServices } from './build.ts';

export default function setup(): void {
  if (process.env.WITH_LOCK_HELD === undefined) {
    throw new Error(
      'Playwright is a heavy command. Run it as: bash scripts/with-lock.sh pnpm --filter <app> exec playwright test',
    );
  }
  prepareServices();
  prepareBuilds(['app', 'admin']);
}
