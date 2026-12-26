/**
 * Puts the sample organizations of the tests into a development database, with sessions and logins that are
 * good from now, and prints what a request to `scripts/dev-run.sh` needs.
 */
import { systemClock } from '@superseo/api-contract/primitives';
import { createDatabase } from '@superseo/db';
import { people, seedWorld, sessionOf, staff, tokenOf } from '@superseo/testing/world';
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
try {
  await seedWorld(database, systemClock);
} finally {
  await database.close();
}
const page = (server: 'main' | 'admin', identityId: string, origin: string) =>
  `-H 'origin: ${origin}' -H 'x-superseo-app: 1' -H 'cookie: ${sessionCookie(server)}=${sessionOf(identityId)}'`;
process.stdout.write(`The owner of Codonic, main server:
  curl ${page('main', people.dana.identityId, 'https://app.superseo.example')} localhost:8080/v1/settings/get
The owner of the platform, admin server:
  curl ${page('admin', staff.owner.identityId, 'https://admin.superseo.example')} localhost:8080/v1/switch/list
Dana's coding agent, at /mcp:
  authorization: Bearer ${tokenOf(people.dana.identityId, 'operate')}
`);
