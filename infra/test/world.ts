/**
 * Puts the sample organizations and the platform's sample owner into the database of trial.sh, with a script's API token
 * of a person there, which it prints for the smoke test. DATABASE_URL is the address, as the superuser. For no real
 * server.
 */
import { randomBytes } from 'node:crypto';
import { systemClock } from '../../packages/api-contract/src/primitives/clock.ts';
import { buildApiToken } from '../../packages/testing/src/builders/access.ts';
import { createBuild } from '../../packages/testing/src/builders/build.ts';
import { buildProduct } from '../../packages/testing/src/builders/product.ts';
import { buildVenue } from '../../packages/testing/src/builders/venue.ts';
import { codonic, people, seedWorld } from '../../packages/testing/src/world/index.ts';
import { databaseUrl } from '../../services/db/src/connection.ts';
import { createDatabase } from '../../services/db/src/database.ts';

const token = randomBytes(24).toString('hex');
const database = createDatabase({
  connectionString: databaseUrl(),
  role: 'superseo_owner',
  clock: systemClock,
});
try {
  await seedWorld(database, systemClock);
  const build = createBuild(database, systemClock);
  await buildProduct(build, { org_id: codonic.id });
  await buildVenue(build, { name: 'A place', url: 'https://example.com' });
  await buildApiToken(build, token, {
    org_id: codonic.id,
    identity_id: people.dana.identityId,
    kind: 'script',
    label: 'The smoke test',
  });
} finally {
  await database.close();
}
process.stdout.write(`${token}\n`);
