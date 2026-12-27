/**
 * Puts the sample organizations of the tests into a development database, with sessions and logins that are
 * good from now, and prints what a request to `scripts/dev-run.sh` needs.
 */
import { systemClock } from '@superseo/api-contract/primitives';
import { createDatabase } from '@superseo/db';
import { prepareQueue } from '@superseo/db/queue';
import { codonic, people, seedWorld, sessionOf, staff, tokenOf } from '@superseo/testing/world';
import { sampleIds, seedSample, seedSampleJobs } from '@superseo/testing/world/sample';
import pg from 'pg';
import { sessionCookie } from '../src/server/security.ts';

const connectionString = process.argv.slice(2).find((word) => word !== '--');
if (connectionString === undefined) {
  process.stderr.write('Usage: sample <the address of a database>\n');
  process.exit(2);
}
const name = new URL(connectionString).pathname.slice(1);
if (!name.startsWith('scratch_')) {
  process.stderr.write(`${name} is no scratch database: the sample people would be able to sign in there\n`);
  process.exit(2);
}
const database = createDatabase({ connectionString, role: 'superseo_owner', clock: systemClock });
const pool = new pg.Pool({ connectionString, max: 1 });
const hasWorld = async () =>
  (await database.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.selectFrom('organizations').select('id').where('id', '=', codonic.id).executeTakeFirst(),
  )) !== undefined;
try {
  // The people are written once. A second run finds them, and `seedSample` finds its own work.
  if (!(await hasWorld())) await seedWorld(database, systemClock);
  await seedSample(database, systemClock);
  // The worker and the job screen of the admin app need the queue, which a program that starts makes.
  await prepareQueue(pool);
  await seedSampleJobs(pool, systemClock);
} finally {
  await pool.end();
  await database.close();
}
const page = (server: 'main' | 'admin', identityId: string, origin: string) =>
  `-H 'origin: ${origin}' -H 'x-superseo-app: 1' -H 'cookie: ${sessionCookie(server)}=${sessionOf(identityId)}'`;
process.stdout.write(`The owner of Codonic, main server:
  curl ${page('main', people.dana.identityId, 'https://app.superseo.example')} localhost:8080/v1/settings/get
Its products, each with a profile, at /p/<key> of the app:
${Object.entries(sampleIds.products)
  .map(([key, id]) => `  ${key.padEnd(10)} ${id}`)
  .join('\n')}
The owner of the platform, admin server:
  curl ${page('admin', staff.owner.identityId, 'https://admin.superseo.example')} localhost:8080/v1/switch/list
Dana's coding agent, at /mcp:
  authorization: Bearer ${tokenOf(people.dana.identityId, 'operate')}
`);
