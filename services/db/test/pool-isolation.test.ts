/**
 * Live pooled RLS isolation test through PgBouncer in `pool_mode = transaction` (24 section 2, 25 section 14).
 *
 * Starts ephemeral Postgres 16 (SCRAM-SHA-256) and the pinned PgBouncer image using `infra/pool/start.sh`
 * with `default_pool_size = 2` so concurrent interleaved transactions across tenants and roles are forced to
 * reuse the same backend connections. Skips only when Docker is unavailable.
 */
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { systemClock } from '@superseo/api-contract/primitives';
import { sql } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Caller, setCaller } from '../src/caller.ts';
import { withClient } from '../src/connection.ts';
import { createDatabase, type Database, type Trx } from '../src/database.ts';
import { migrate, readMigrations } from '../src/migrate.ts';
import { sampleWorld } from '../src/testing/sample.ts';

const POSTGRES_IMAGE =
  'pgvector/pgvector:0.8.7-pg16-trixie@sha256:c28c0b700f3f1b5eec14082b31ad6e7c8a566d14386323609c615315e7c0ffc8';
const PGBOUNCER_IMAGE =
  'edoburu/pgbouncer:v1.26.2-p0@sha256:001ba8507c02529935f25116d7ca678b95a1112c7b1d8b682f6d986b8c76f28c';
const START_SCRIPT = fileURLToPath(new URL('../../../infra/pool/start.sh', import.meta.url));
const DB_NAME = 'superseo';
const STATS_SOCKET_DIR = '/run/pgbouncer-stats';

function isDockerAvailable(): boolean {
  try {
    execFileSync('docker', ['info', '--format', '{{.ServerVersion}}'], { stdio: 'ignore', timeout: 5_000 });
    return true;
  } catch {
    return false;
  }
}

function docker(...args: string[]): string {
  return execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function waitForReady(container: string, host: string, port: number, user?: string): void {
  const userFlag = user === undefined ? '' : `-U ${user} -d ${DB_NAME}`;
  docker(
    'exec',
    container,
    'sh',
    '-c',
    `i=0; while [ "$i" -lt 60 ]; do pg_isready -q -h ${host} -p ${port} ${userFlag} && exit 0; i=$((i+1)); sleep 0.25; done; exit 1`,
  );
}

function hostPortOf(container: string, internalPort: string): string {
  const mapping = docker('port', container, `${internalPort}/tcp`).split('\n')[0] ?? '';
  const match = /:(\d+)$/.exec(mapping.trim());
  if (match?.[1] === undefined) throw new Error(`Missing loopback port mapping for ${container}`);
  return match[1];
}

function compileCaller(caller: Caller): { text: string; values: string[] } {
  const node = setCaller(caller, systemClock.now()).toOperationNode() as unknown as {
    sqlFragments: string[];
    parameters: { value: string }[];
  };
  const text = node.sqlFragments.reduce((sum, part, index) => `${sum}$${index}${part}`);
  return { text, values: node.parameters.map(({ value }) => value) };
}

interface PoolRow {
  database: string;
  user: string;
  clActive: number;
  clWaiting: number;
  svActive: number;
  svIdle: number;
  maxWait: number;
}

function parseShowPools(output: string): PoolRow[] {
  const lines = output
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
  const header = lines[0]?.split('|') ?? [];
  const col = (cols: string[], name: string): string => cols[header.indexOf(name)] ?? '';
  return lines.slice(1).map((line) => {
    const cols = line.split('|');
    return {
      database: col(cols, 'database'),
      user: col(cols, 'user'),
      clActive: Number(col(cols, 'cl_active')),
      clWaiting: Number(col(cols, 'cl_waiting')),
      svActive: Number(col(cols, 'sv_active')),
      svIdle: Number(col(cols, 'sv_idle')),
      maxWait: Number(col(cols, 'maxwait')),
    };
  });
}

const dockerAvailable = isDockerAvailable();
const runSuite = dockerAvailable ? describe : describe.skipIf(true);

const codonic = sampleWorld('a', 'codonic');
const tidewater = sampleWorld('b', 'tidewater');

const codonicOwner: Caller = {
  kind: 'person',
  app: 'app',
  orgId: codonic.orgId,
  identityId: codonic.identityId,
  role: 'owner',
};
const codonicViewer: Caller = {
  kind: 'person',
  app: 'app',
  orgId: codonic.orgId,
  identityId: codonic.id('viewer'),
  role: 'viewer',
};
const tidewaterOwner: Caller = {
  kind: 'person',
  app: 'app',
  orgId: tidewater.orgId,
  identityId: tidewater.identityId,
  role: 'owner',
};
const tidewaterAdmin: Caller = {
  kind: 'person',
  app: 'app',
  orgId: tidewater.orgId,
  identityId: tidewater.id('admin'),
  role: 'admin',
};
const platformAdminCodonic: Caller = {
  kind: 'person',
  app: 'admin',
  orgId: codonic.orgId,
  identityId: codonic.id('platform_admin'),
  role: 'admin',
};
const platformAdminTidewater: Caller = {
  kind: 'person',
  app: 'admin',
  orgId: tidewater.orgId,
  identityId: tidewater.id('platform_admin'),
  role: 'admin',
};
const emptyAppCaller: Caller = { kind: 'job', app: 'app' };

runSuite('PgBouncer transaction-mode RLS isolation', () => {
  const tag = `${process.pid}_${randomBytes(4).toString('hex')}`;
  const network = `superseo_pool_net_${tag}`;
  const statsVolume = `superseo_pool_stats_${tag}`;
  const pgContainer = `superseo_pool_pg_${tag}`;
  const pbContainer = `superseo_pool_pb_${tag}`;

  let tempDir = '';
  let apiDb: Database;
  let adminDb: Database;
  let apiRawPool: pg.Pool;
  let adminRawPool: pg.Pool;
  let workerRawPool: pg.Pool;

  beforeAll(async () => {
    const cacheRoot = join(homedir(), '.cache', 'superseo');
    mkdirSync(cacheRoot, { recursive: true });
    tempDir = mkdtempSync(join(cacheRoot, 'pool-isolation-'));
    chmodSync(tempDir, 0o755);

    const superPassword = randomBytes(16).toString('hex');
    const apiPassword = randomBytes(16).toString('hex');
    const adminPassword = randomBytes(16).toString('hex');
    const workerPassword = randomBytes(16).toString('hex');

    docker('network', 'create', network);
    docker(
      'volume',
      'create',
      '--driver',
      'local',
      '--opt',
      'type=tmpfs',
      '--opt',
      'device=tmpfs',
      '--opt',
      'o=size=1m,mode=0750,uid=70,gid=65534',
      statsVolume,
    );

    docker(
      'run',
      '-d',
      '--name',
      pgContainer,
      '--network',
      network,
      '--network-alias',
      'postgres',
      '-p',
      '127.0.0.1::5432',
      '-e',
      `POSTGRES_DB=${DB_NAME}`,
      '-e',
      `POSTGRES_PASSWORD=${superPassword}`,
      '-e',
      'POSTGRES_INITDB_ARGS=--encoding=UTF8 --locale=C.UTF-8 --auth-host=scram-sha-256',
      POSTGRES_IMAGE,
      'postgres',
      '-cpassword_encryption=scram-sha-256',
      '-cfsync=off',
      '-csynchronous_commit=off',
      '-cfull_page_writes=off',
      '-ctimezone=UTC',
    );
    waitForReady(pgContainer, '127.0.0.1', 5432, 'postgres');

    const pgPort = hostPortOf(pgContainer, '5432');
    const directUrl = `postgres://postgres:${superPassword}@127.0.0.1:${pgPort}/${DB_NAME}`;
    const migrations = readMigrations();

    await withClient(directUrl, async (client) => {
      await migrate(client, migrations);
      await client.query('begin');
      await client.query(`
        do $$
        begin
          if not exists (select from pg_roles where rolname = 'superseo_worker') then
            create role superseo_worker login nosuperuser nocreatedb nocreaterole nobypassrls;
          end if;
          execute format('grant connect, create on database %I to superseo_worker', current_database());
        end
        $$;
        grant superseo_api, superseo_admin, superseo_system to superseo_worker;
      `);
      await client.query('set local log_min_error_statement = panic');
      await client.query('set local log_statement = none');
      await client.query("set local password_encryption = 'scram-sha-256'");
      await client.query(`alter role superseo_api login password ${client.escapeLiteral(apiPassword)}`);
      await client.query(`alter role superseo_admin login password ${client.escapeLiteral(adminPassword)}`);
      await client.query(`alter role superseo_worker login password ${client.escapeLiteral(workerPassword)}`);
      await client.query('commit');
    });

    const apiSecret = join(tempDir, 'database_url_api');
    const adminSecret = join(tempDir, 'database_url_admin');
    const workerSecret = join(tempDir, 'database_url_worker');
    writeFileSync(apiSecret, `postgres://superseo_api:${apiPassword}@postgres:5432/${DB_NAME}\n`, {
      mode: 0o444,
    });
    writeFileSync(adminSecret, `postgres://superseo_admin:${adminPassword}@postgres:5432/${DB_NAME}\n`, {
      mode: 0o444,
    });
    writeFileSync(workerSecret, `postgres://superseo_worker:${workerPassword}@postgres:5432/${DB_NAME}\n`, {
      mode: 0o444,
    });

    // Tiny pool forces heavy backend reuse across interleaved tenants and roles.
    docker(
      'run',
      '-d',
      '--name',
      pbContainer,
      '--network',
      network,
      '--network-alias',
      'pgbouncer',
      '-p',
      '127.0.0.1::6432',
      '--read-only',
      '--cap-drop',
      'ALL',
      '--security-opt',
      'no-new-privileges:true',
      '--user',
      '70:70',
      '--group-add',
      '65534',
      '--tmpfs',
      '/tmp:mode=1777,size=16m',
      '-v',
      `${START_SCRIPT}:/etc/superseo-pool/start.sh:ro`,
      '-v',
      `${apiSecret}:/run/secrets/database_url_api:ro`,
      '-v',
      `${adminSecret}:/run/secrets/database_url_admin:ro`,
      '-v',
      `${workerSecret}:/run/secrets/database_url_worker:ro`,
      '-v',
      `${statsVolume}:${STATS_SOCKET_DIR}`,
      '-e',
      'POOL_MODE=transaction',
      '-e',
      'MAX_CLIENT_CONN=100',
      '-e',
      'DEFAULT_POOL_SIZE=2',
      '-e',
      'RESERVE_POOL_SIZE=0',
      '-e',
      'MAX_DB_CONNECTIONS=6',
      '-e',
      'IGNORE_STARTUP_PARAMETERS=extra_float_digits,options',
      '-e',
      `STATS_SOCKET_DIR=${STATS_SOCKET_DIR}`,
      '-e',
      'STATS_SOCKET_GROUP=65534',
      '--entrypoint',
      '/bin/sh',
      PGBOUNCER_IMAGE,
      '/etc/superseo-pool/start.sh',
    );
    waitForReady(pbContainer, '127.0.0.1', 6432);

    const pbPort = hostPortOf(pbContainer, '6432');
    const apiUrl = `postgres://superseo_api:${apiPassword}@127.0.0.1:${pbPort}/${DB_NAME}`;
    const adminUrl = `postgres://superseo_admin:${adminPassword}@127.0.0.1:${pbPort}/${DB_NAME}`;
    const workerUrl = `postgres://superseo_worker:${workerPassword}@127.0.0.1:${pbPort}/${DB_NAME}`;

    apiDb = createDatabase({
      connectionString: apiUrl,
      role: 'superseo_api',
      clock: systemClock,
      maxConnections: 12,
    });
    adminDb = createDatabase({
      connectionString: adminUrl,
      role: 'superseo_admin',
      clock: systemClock,
      maxConnections: 12,
    });
    apiRawPool = new pg.Pool({ connectionString: apiUrl, max: 6 });
    adminRawPool = new pg.Pool({ connectionString: adminUrl, max: 6 });
    workerRawPool = new pg.Pool({ connectionString: workerUrl, max: 12 });
    for (const pool of [apiRawPool, adminRawPool, workerRawPool]) pool.on('error', () => {});

    // Seed Codonic and Tidewater through the pool itself.
    const seedOrg = async (
      caller: Caller,
      orgId: string,
      orgName: string,
      people: readonly {
        id: string;
        membershipId: string;
        email: string;
        role: 'owner' | 'admin' | 'viewer';
      }[],
      productId: string,
      productKey: string,
    ) => {
      for (const person of people) {
        await apiDb.transaction(
          { kind: 'person', app: 'app', identityId: person.id, orgId, role: person.role },
          (trx) => trx.insertInto('identities').values({ id: person.id, email: person.email }).execute(),
        );
      }
      await apiDb.transaction(caller, async (trx: Trx) => {
        await trx.insertInto('organizations').values({ id: orgId, name: orgName }).execute();
        await trx.insertInto('org_settings').values({ org_id: orgId }).execute();
        for (const person of people) {
          await trx
            .insertInto('memberships')
            .values({
              id: person.membershipId,
              org_id: orgId,
              identity_id: person.id,
              role: person.role,
            })
            .execute();
        }
        await trx
          .insertInto('products')
          .values({ id: productId, org_id: orgId, key: productKey, name: orgName })
          .execute();
      });
    };

    await seedOrg(
      codonicOwner,
      codonic.orgId,
      'Codonic',
      [
        {
          id: codonic.identityId,
          membershipId: codonic.membershipId,
          email: 'owner@codonic.example',
          role: 'owner',
        },
        {
          id: codonic.id('viewer'),
          membershipId: codonic.id('viewer_mem'),
          email: 'viewer@codonic.example',
          role: 'viewer',
        },
      ],
      codonic.id('product'),
      'codonic_core',
    );
    await seedOrg(
      tidewaterOwner,
      tidewater.orgId,
      'Tidewater',
      [
        {
          id: tidewater.identityId,
          membershipId: tidewater.membershipId,
          email: 'owner@tidewater.example',
          role: 'owner',
        },
        {
          id: tidewater.id('admin'),
          membershipId: tidewater.id('admin_mem'),
          email: 'admin@tidewater.example',
          role: 'admin',
        },
      ],
      tidewater.id('product'),
      'tidewater_core',
    );
  }, 120_000);

  afterAll(async () => {
    await Promise.allSettled([
      apiDb?.close(),
      adminDb?.close(),
      apiRawPool?.end(),
      adminRawPool?.end(),
      workerRawPool?.end(),
    ]);
    for (const cmd of [
      ['rm', '-f', pbContainer, pgContainer],
      ['volume', 'rm', statsVolume],
      ['network', 'rm', network],
    ]) {
      try {
        docker(...cmd);
      } catch {
        // Best-effort cleanup if setup failed mid-way.
      }
    }
    if (tempDir !== '') rmSync(tempDir, { recursive: true, force: true });
  });

  it('isolates 40 interleaved transactions across tenants and roles while reusing 2 backend connections', async () => {
    const pidsByOrg = new Map<string, Set<number>>();
    const notePid = (org: string, pid: number) => {
      let seen = pidsByOrg.get(org);
      if (seen === undefined) {
        seen = new Set<number>();
        pidsByOrg.set(org, seen);
      }
      seen.add(pid);
    };

    const tasks = Array.from({ length: 40 }, (_, index) => async () => {
      const slot = index % 6;
      if (slot === 0 || slot === 1) {
        const isCodonic = slot === 0;
        const caller = isCodonic ? codonicOwner : tidewaterOwner;
        const expectedOrg = isCodonic ? codonic.orgId : tidewater.orgId;
        const expectedName = isCodonic ? 'Codonic' : 'Tidewater';
        const writeKey = `${isCodonic ? 'codonic' : 'tidewater'}_w_${index}`;

        await apiDb.transaction(caller, async (trx) => {
          await trx
            .insertInto('products')
            .values({
              org_id: expectedOrg,
              key: writeKey,
              name: `${expectedName} ${index}`,
            })
            .execute();
          const { rows: settings } = await sql<{
            pid: number;
            org_id: string;
            identity_id: string;
            role: string;
            caller_kind: string;
            login_user: string;
          }>`select
            pg_backend_pid() as pid,
            current_setting('app.org_id', true) as org_id,
            current_setting('app.identity_id', true) as identity_id,
            current_setting('app.role', true) as role,
            current_setting('app.caller_kind', true) as caller_kind,
            current_user as login_user`.execute(trx);
          const meta = settings[0];
          expect(meta).toBeDefined();
          expect(meta?.org_id).toBe(expectedOrg);
          expect(meta?.identity_id).toBe(caller.identityId);
          expect(meta?.role).toBe(caller.role);
          expect(meta?.caller_kind).toBe(caller.kind);
          expect(meta?.login_user).toBe('superseo_api');
          if (meta !== undefined) notePid(expectedName, meta.pid);

          const visibleOrgs = await trx.selectFrom('organizations').select('name').execute();
          expect(visibleOrgs).toEqual([{ name: expectedName }]);

          const visibleProducts = await trx.selectFrom('products').select('org_id').execute();
          expect(visibleProducts.length).toBeGreaterThanOrEqual(1);
          expect(visibleProducts.every((row) => row.org_id === expectedOrg)).toBe(true);
        });
        return;
      }

      if (slot === 2 || slot === 3) {
        const isViewer = slot === 2;
        const caller = isViewer ? codonicViewer : tidewaterAdmin;
        const expectedOrg = isViewer ? codonic.orgId : tidewater.orgId;
        const expectedName = isViewer ? 'Codonic' : 'Tidewater';

        await apiDb.transaction(
          caller,
          async (trx) => {
            const { rows: meta } = await sql<{
              pid: number;
              role: string;
              org_id: string;
            }>`select pg_backend_pid() as pid, current_setting('app.role', true) as role,
              current_setting('app.org_id', true) as org_id`.execute(trx);
            expect(meta[0]?.role).toBe(isViewer ? 'viewer' : 'admin');
            expect(meta[0]?.org_id).toBe(expectedOrg);
            if (meta[0] !== undefined) notePid(expectedName, meta[0].pid);

            const orgs = await trx.selectFrom('organizations').select('name').execute();
            expect(orgs).toEqual([{ name: expectedName }]);
            const products = await trx.selectFrom('products').select('org_id').execute();
            expect(products.every((row) => row.org_id === expectedOrg)).toBe(true);
          },
          { readOnly: true },
        );
        return;
      }

      if (slot === 4) {
        const isCodonic = index % 12 === 4;
        const caller = isCodonic ? platformAdminCodonic : platformAdminTidewater;
        const expectedOrg = isCodonic ? codonic.orgId : tidewater.orgId;
        const expectedName = isCodonic ? 'Codonic' : 'Tidewater';

        await adminDb.transaction(caller, async (trx) => {
          const { rows: meta } = await sql<{
            org_id: string;
            login_user: string;
          }>`select current_setting('app.org_id', true) as org_id, current_user as login_user`.execute(trx);
          expect(meta[0]?.org_id).toBe(expectedOrg);
          expect(meta[0]?.login_user).toBe('superseo_admin');

          // Admin named to one org sees only that org's products.
          const products = await trx.selectFrom('products').select(['org_id', 'key']).execute();
          expect(products.length).toBeGreaterThanOrEqual(1);
          expect(products.every((row) => row.org_id === expectedOrg)).toBe(true);
          expect(expectedName).toMatch(/Codonic|Tidewater/);
        });
        return;
      }

      // superseo_worker switches role per transaction with SET LOCAL ROLE inside transaction mode.
      const isCodonic = index % 12 === 5;
      const caller = isCodonic ? codonicOwner : tidewaterOwner;
      const expectedOrg = isCodonic ? codonic.orgId : tidewater.orgId;
      const expectedName = isCodonic ? 'Codonic' : 'Tidewater';
      const client = await workerRawPool.connect();
      try {
        await client.query('begin');
        await client.query('set local role superseo_api');
        const compiled = compileCaller(caller);
        await client.query(compiled.text, compiled.values);
        const orgRes = await client.query<{ name: string }>('select name from organizations');
        expect(orgRes.rows).toEqual([{ name: expectedName }]);
        const productRes = await client.query<{ org_id: string }>('select org_id from products');
        expect(productRes.rows.every((row) => row.org_id === expectedOrg)).toBe(true);
        await client.query('commit');
      } catch (error) {
        await client.query('rollback');
        throw error;
      } finally {
        client.release();
      }
    });

    await Promise.all(tasks.map((task) => task()));

    // With default_pool_size = 2, Codonic and Tidewater must have shared at least one backend PID.
    const codonicPids = pidsByOrg.get('Codonic') ?? new Set<number>();
    const tidewaterPids = pidsByOrg.get('Tidewater') ?? new Set<number>();
    const sharedPids = [...codonicPids].filter((pid) => tidewaterPids.has(pid));
    expect(codonicPids.size).toBeGreaterThan(0);
    expect(tidewaterPids.size).toBeGreaterThan(0);
    expect(codonicPids.size).toBeLessThanOrEqual(2);
    expect(tidewaterPids.size).toBeLessThanOrEqual(2);
    expect(sharedPids.length).toBeGreaterThanOrEqual(1);
  });

  it('leaks zero caller settings or role overrides onto subsequent pooled transactions', async () => {
    for (const [pool, expectedUser] of [
      [apiRawPool, 'superseo_api'],
      [adminRawPool, 'superseo_admin'],
      [workerRawPool, 'superseo_worker'],
    ] as const) {
      const checks = await Promise.all(
        Array.from({ length: 6 }, async () => {
          const res = await pool.query<{
            org_id: string | null;
            identity_id: string | null;
            role: string | null;
            caller_kind: string | null;
            login_user: string;
          }>(`select
            current_setting('app.org_id', true) as org_id,
            current_setting('app.identity_id', true) as identity_id,
            current_setting('app.role', true) as role,
            current_setting('app.caller_kind', true) as caller_kind,
            current_user as login_user`);
          return res.rows[0];
        }),
      );
      for (const row of checks) {
        expect(row?.org_id ?? '').toBe('');
        expect(row?.identity_id ?? '').toBe('');
        expect(row?.role ?? '').toBe('');
        expect(row?.caller_kind ?? '').toBe('');
        expect(row?.login_user).toBe(expectedUser);
      }
    }

    // Empty caller sees zero customer organizations or products.
    await apiDb.transaction(emptyAppCaller, async (trx) => {
      expect(await trx.selectFrom('organizations').selectAll().execute()).toEqual([]);
      expect(await trx.selectFrom('products').selectAll().execute()).toEqual([]);
    });

    // Admin role remains walled off from private customer mail tables through the pool.
    await expect(
      adminDb.transaction(platformAdminCodonic, (trx) =>
        trx.selectFrom('mail_threads').select('id').execute(),
      ),
    ).rejects.toThrow();
  });

  it('exposes expected SHOW POOLS metrics over the stats Unix socket', () => {
    const raw = docker(
      'exec',
      pbContainer,
      'psql',
      '-h',
      STATS_SOCKET_DIR,
      '-p',
      '6432',
      '-U',
      'pgbouncer_stats',
      '-d',
      'pgbouncer',
      '-A',
      '--pset=footer=off',
      '-F',
      '|',
      '-c',
      'SHOW POOLS',
    );
    const pools = parseShowPools(raw);
    const dbPools = pools.filter((row) => row.database === DB_NAME);
    const users = dbPools.map((row) => row.user).sort();
    expect(users).toEqual(['superseo_admin', 'superseo_api', 'superseo_worker']);
    for (const row of dbPools) {
      expect(Number.isFinite(row.clActive)).toBe(true);
      expect(Number.isFinite(row.clWaiting)).toBe(true);
      expect(Number.isFinite(row.svActive)).toBe(true);
      expect(Number.isFinite(row.svIdle)).toBe(true);
      expect(Number.isFinite(row.maxWait)).toBe(true);
      expect(row.svActive + row.svIdle).toBeLessThanOrEqual(2);
    }
  });
});
