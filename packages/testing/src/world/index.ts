/**
 * The sample organization of the design, and a second one that must never see it. Chapter 26 section 2.
 *
 * `seedWorld` writes both into a test database: Codonic with a person of each role and an agent login of
 * each level, Tidewater with its owner, and the platform's own staff. Every id is fixed, so that a test can
 * name it: `codonic.id`, `people.dana.membershipId`.
 */
import type { Database } from '@superseo/db';
import { buildApiToken, buildLogin, buildMcpClient, buildSession } from '../builders/access.ts';
import { type Build, createBuild } from '../builders/build.ts';
import {
  buildIdentity,
  buildMembership,
  buildOrganization,
  buildPlatformStaff,
} from '../builders/tenancy.ts';
import { fixedId } from '../ids.ts';

export * from './ports.ts';

export const codonic = { id: fixedId('organization', 'codonic'), name: 'Codonic' } as const;
export const tidewater = { id: fixedId('organization', 'tidewater'), name: 'Tidewater' } as const;

const person = <const Name extends string, Role extends 'owner' | 'admin' | 'member' | 'viewer'>(
  key: string,
  name: Name,
  email: string,
  role: Role,
) => ({
  name,
  email,
  role,
  identityId: fixedId('identity', key),
  membershipId: fixedId('membership', key),
});

/** The people of the two organizations. Ravi is the one of Tidewater. */
export const people = {
  dana: person('dana', 'Dana Reyes', 'dana@codonic.dev', 'owner'),
  omar: person('omar', 'Omar Haddad', 'omar@codonic.dev', 'admin'),
  lin: person('lin', 'Lin Wei', 'lin@codonic.dev', 'member'),
  sam: person('sam', 'Sam Okafor', 'sam@codonic.dev', 'viewer'),
  ravi: person('ravi', 'Ravi Menon', 'ravi@tidewater.example', 'owner'),
} as const;

const worker = <Role extends 'owner' | 'admin' | 'scoped' | 'support'>(
  key: string,
  name: string,
  role: Role,
) => ({
  name,
  email: `${key}@superseo.example`,
  role,
  identityId: fixedId('identity', `staff ${key}`),
  staffId: fixedId('platform_staff', key),
});

/** The platform's own team. The scoped admin sees Codonic alone. */
export const staff = {
  owner: worker('owner', 'Platform Owner', 'owner'),
  admin: worker('admin', 'Platform Admin', 'admin'),
  scoped: worker('scoped', 'Scoped Admin', 'scoped'),
  support: worker('support', 'Platform Support', 'support'),
} as const;

const levels = ['read_only', 'operate', 'administer'] as const;
export type AgentLevel = (typeof levels)[number];

/** What the cookie of a person holds, and what an agent login carries. */
export const sessionOf = (identityId: string): string => `session of ${identityId}`;
export const tokenOf = (identityId: string, level: AgentLevel): string => `token.${identityId}.${level}`;
export const loginIdOf = (identityId: string, level: AgentLevel): string =>
  fixedId('mcp_login', `${identityId} ${level}`);

export interface World {
  readonly build: Build;
}

export async function seedWorld(owner: Database, clock: { now(): Date }): Promise<World> {
  const build = createBuild(owner, clock);
  for (const { identityId, name, email } of [...Object.values(people), ...Object.values(staff)]) {
    await buildIdentity(build, { id: identityId, name, email });
  }
  await buildOrganization(build, { ...codonic, time_zone: 'Europe/Berlin' });
  await buildOrganization(build, { ...tidewater, time_zone: 'Asia/Kolkata' });
  for (const { identityId, membershipId, role } of Object.values(people)) {
    const org_id = identityId === people.ravi.identityId ? tidewater.id : codonic.id;
    await buildMembership(build, { id: membershipId, org_id, identity_id: identityId, role });
    await buildSession(build, sessionOf(identityId), { identity_id: identityId, current_org_id: org_id });
  }
  await owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .updateTable('org_settings')
      .set({ backup_person_id: people.omar.membershipId })
      .where('org_id', '=', codonic.id)
      .execute(),
  );

  const agent = await buildMcpClient(build, { name: "Dana's coding agent" });
  const agents = [
    ...levels.map((level) => ({ who: people.dana, org_id: codonic.id, level })),
    { who: people.ravi, org_id: tidewater.id, level: 'administer' as const },
  ];
  for (const { who, org_id, level } of agents) {
    const given = { org_id, identity_id: who.identityId, level };
    const login = await buildLogin(build, {
      ...given,
      id: loginIdOf(who.identityId, level),
      client_id: agent.id,
    });
    await buildApiToken(build, tokenOf(who.identityId, level), { ...given, login_id: login.id });
  }

  const adminAgent = await buildMcpClient(build, {
    server: 'admin',
    name: "The platform owner's coding agent",
  });
  for (const { identityId, staffId, role, email } of Object.values(staff)) {
    await buildPlatformStaff(build, {
      id: staffId,
      identity_id: identityId,
      email,
      role,
      scope_org_ids: role === 'scoped' ? [codonic.id] : [],
    });
    await buildSession(build, sessionOf(identityId), {
      identity_id: identityId,
      app: 'admin',
      expires_at: build.at(12 * 3_600_000),
    });
  }
  for (const level of ['read_only', 'administer'] as const) {
    const given = { server: 'admin', org_id: null, identity_id: staff.owner.identityId, level };
    const login = await buildLogin(build, {
      ...given,
      id: loginIdOf(staff.owner.identityId, level),
      client_id: adminAgent.id,
    });
    await buildApiToken(build, tokenOf(staff.owner.identityId, level), { ...given, login_id: login.id });
  }
  return { build };
}
