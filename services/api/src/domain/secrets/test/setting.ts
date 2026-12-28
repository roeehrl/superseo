/** What the tests of this folder share: both organizations in a database, and a call for each caller. */
import { randomBytes } from 'node:crypto';
import type { ApiCaller, PortCall } from '@superseo/api-contract/ports';
import type { Database, Trx } from '@superseo/db';
import { createTestDatabase } from '@superseo/db/testing';
import { createTestClock, createTestIds } from '@superseo/testing';
import { codonic, people, seedWorld, staff } from '@superseo/testing/world';
import { databaseCaller } from '../../../pipeline/who.ts';
import { createSecrets } from '../secrets.ts';

export const newKey = (): string => randomBytes(32).toString('base64');
export const masterKey = newKey();
export const passKey = newKey();

const person = (server: 'main' | 'admin', identityId: string, membershipId: string | null, role: string) =>
  ({
    kind: 'person',
    server,
    channel: 'app',
    identityId,
    membershipId,
    name: 'A person',
    orgId: null,
    role,
    scopeOrgIds: null,
    sessionId: null,
    signedInAt: new Date(0),
  }) as unknown as ApiCaller;

export async function createSetting() {
  const clock = createTestClock();
  const ids = createTestIds(9);
  const database = await createTestDatabase({ clock });
  const { build } = await seedWorld(database.owner, clock);
  const run = <Result>(
    from: Database,
    caller: ApiCaller,
    orgId: string | null,
    work: (call: PortCall<Trx>) => Promise<Result>,
  ): Promise<Result> =>
    from.transaction(databaseCaller(caller, orgId), (trx) =>
      work({
        trx,
        caller,
        operation: 'a test',
        orgId,
        clock,
        ids,
        emit: () => Promise.reject(new Error('Nothing here writes an event')),
        enqueue: () => Promise.reject(new Error('Nothing here queues a job')),
      }),
    );
  const job = { kind: 'job', server: 'main', channel: null, orgId: null, jobKind: 'a test' } as const;
  const { omar } = people;
  return {
    clock,
    ids,
    database,
    build,
    secrets: createSecrets({ masterKeys: masterKey, passKeys: passKey, clock, ids }),
    withMaster: (...lines: string[]) =>
      createSecrets({ masterKeys: lines.join('\n'), passKeys: passKey, clock, ids }),
    /** A job of the main app in an organization, or in none. */
    inOrg: <Result>(orgId: string | null, work: (call: PortCall<Trx>) => Promise<Result>) =>
      run(database.api, job, orgId, work),
    /** Omar, an admin of Codonic. */
    asAdmin: <Result>(work: (call: PortCall<Trx>) => Promise<Result>) =>
      run(database.api, person('main', omar.identityId, omar.membershipId, 'admin'), codonic.id, work),
    /** The platform's owner in the admin app. */
    asPlatform: <Result>(work: (call: PortCall<Trx>) => Promise<Result>) =>
      run(database.admin, person('admin', staff.owner.identityId, null, 'owner'), null, work),
  };
}
export type Setting = Awaited<ReturnType<typeof createSetting>>;
