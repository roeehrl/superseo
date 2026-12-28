/**
 * Roles and login levels.
 *
 * This file is the worked example of a manifest. The house style:
 *   1. an `as const satisfies readonly Entry[]` array, one entry for each line of the chapter, in the
 *      chapter's order;
 *   2. a Zod enum made from its keys, and the type made from the enum;
 *   3. a lookup that returns the entry and never undefined for a known key;
 *   4. a comment on the array that names the chapter and the section its entries come from.
 * A rule that is computed from the entries is a function beside them. A value the design does not give is
 * not added.
 */
import { z } from 'zod';
import type { Effect, OperationEntry } from '../registry/types.ts';

interface RoleEntry {
  key: string;
  /** Higher may do all that lower may. */
  rank: number;
  may: string;
}

/** The roles of the main app. Chapter 02 section 2. */
export const mainRoles = [
  { key: 'viewer', rank: 1, may: 'Read only' },
  {
    key: 'member',
    rank: 2,
    may: 'Products, campaigns, drafts, approvals, standing approvals, leads, chats',
  },
  {
    key: 'admin',
    rank: 3,
    may: 'Members, connections, the autonomy table, per-site routes, the settings of the whole organization',
  },
  { key: 'owner', rank: 4, may: 'Everything, including billing and deleting the organization' },
] as const satisfies readonly RoleEntry[];

export const mainRoleSchema = z.enum(mainRoles.map((role) => role.key));
export type MainRole = z.infer<typeof mainRoleSchema>;

/** The roles of the admin app. Chapter 02 section 2, with the written forms of chapter 20 section 1. */
export const adminRoles = [
  { key: 'support', rank: 1, may: 'Read only' },
  { key: 'scoped', rank: 2, may: 'An admin of the organizations in their scope' },
  { key: 'admin', rank: 3, may: 'The platform, except what only an owner may do' },
  { key: 'owner', rank: 4, may: 'Everything, "View as" and the kill switches included' },
] as const satisfies readonly RoleEntry[];

export const adminRoleSchema = z.enum(adminRoles.map((role) => role.key));
export type AdminRole = z.infer<typeof adminRoleSchema>;

interface LoginLevelEntry {
  key: string;
  rank: number;
  scope: string;
  /** Which server offers it. */
  servers: readonly ('main' | 'admin')[];
  /** How long a login lasts on the main server, and whether a renewal starts that time again. */
  mainLasts: { hours: number; renews: boolean } | null;
  effects: readonly Effect[];
}

/**
 * The levels of an agent login. Chapter 24 section 5 (D38, D40), and chapter 20 section 1 for what each
 * reaches. On the admin server every login lasts 8 hours (chapter 24 section 12).
 */
export const loginLevels = [
  {
    key: 'read_only',
    rank: 1,
    scope: 'superseo.read',
    servers: ['main', 'admin'],
    mainLasts: { hours: 720, renews: true },
    effects: ['READ'],
  },
  {
    key: 'operate',
    rank: 2,
    scope: 'superseo.operate',
    servers: ['main'],
    mainLasts: { hours: 720, renews: true },
    effects: ['READ', 'WRITE', 'DANGER'],
  },
  {
    key: 'administer',
    rank: 3,
    scope: 'superseo.administer',
    servers: ['main', 'admin'],
    mainLasts: { hours: 8, renews: false },
    effects: ['READ', 'WRITE', 'DANGER'],
  },
] as const satisfies readonly LoginLevelEntry[];

export const loginLevelSchema = z.enum(loginLevels.map((level) => level.key));
export type LoginLevel = z.infer<typeof loginLevelSchema>;

const byKey = <Entry extends { key: string }>(entries: readonly Entry[]) =>
  new Map(entries.map((entry) => [entry.key, entry]));
const mainRoleByKey = byKey<RoleEntry>(mainRoles);
const adminRoleByKey = byKey<RoleEntry>(adminRoles);
const loginLevelByKey = byKey<LoginLevelEntry>(loginLevels);

function found<Entry>(entry: Entry | undefined, key: string): Entry {
  if (entry === undefined) throw new Error(`Not in the manifest: ${key}`);
  return entry;
}

export const mainRole = (key: MainRole): RoleEntry => found(mainRoleByKey.get(key), key);
export const adminRole = (key: AdminRole): RoleEntry => found(adminRoleByKey.get(key), key);
export const loginLevel = (key: LoginLevel): LoginLevelEntry => found(loginLevelByKey.get(key), key);

/** Whether a person's role today reaches the lowest role of a line of the main registry. */
export function mainRoleReaches(role: MainRole, lowest: MainRole): boolean {
  return mainRole(role).rank >= mainRole(lowest).rank;
}

export function adminRoleReaches(role: AdminRole, lowest: AdminRole): boolean {
  return adminRole(role).rank >= adminRole(lowest).rank;
}

/**
 * The level an agent login needs for a line, or null for a line that no agent may call. Chapter 20
 * section 1: READ needs Read only. On the main server a WRITE or DANGER line needs Operate, and Administer
 * when its lowest role is Admin or Owner. The admin server has no Operate.
 */
export function levelNeeded(line: OperationEntry, server: 'main' | 'admin'): LoginLevel | null {
  return line.agents === 'never' ? null : levelForRole(line.effect, line.role, server);
}

/** The level at which a login does what that role may do. A part of a line can need more than the line. */
export function levelForRole(effect: Effect, role: string, server: 'main' | 'admin'): LoginLevel {
  if (effect === 'READ') return 'read_only';
  if (server === 'admin') return 'administer';
  return role === 'admin' || role === 'owner' ? 'administer' : 'operate';
}

interface PlanLimitEntry {
  key: string;
  name: string;
  /** What is counted against it. */
  counts: string;
  /** A count, millionths of a dollar or bytes. */
  unit: 'count' | 'micros' | 'bytes';
}

/** The limits a plan sets: `plan_limits.key`. The mockup AdminCustomers, "Limits", for chapter 18b section 5.2. */
export const planLimits = [
  { key: 'products', name: 'Products', counts: 'Products that are not archived', unit: 'count' },
  { key: 'people', name: 'People', counts: 'Members today', unit: 'count' },
  { key: 'agent_logins', name: 'Agent logins', counts: 'Active logins of coding agents', unit: 'count' },
  { key: 'model_spend_day', name: 'Model spend a day', counts: 'What models cost today', unit: 'micros' },
  { key: 'runs_at_once', name: 'Agent runs at once', counts: 'Runs that are worked now', unit: 'count' },
  {
    key: 'browser_sessions_at_once',
    name: 'Browser sessions at once',
    counts: 'Sessions that are open now',
    unit: 'count',
  },
  { key: 'mailboxes', name: 'Outreach mailboxes', counts: 'Connected mailboxes', unit: 'count' },
  {
    key: 'emails_a_day',
    name: 'Emails a day, each mailbox',
    counts: 'The highest cap of a mailbox today',
    unit: 'count',
  },
  {
    key: 'tracked_prompts',
    name: 'Prompts tracked in AI answers',
    counts: 'Prompts that are not retired',
    unit: 'count',
  },
  { key: 'runners', name: 'Runners', counts: 'Enrolled runners', unit: 'count' },
  { key: 'files_kept', name: 'Files kept', counts: 'The size of the files that are kept', unit: 'bytes' },
  {
    key: 'calls_a_minute',
    name: 'Calls a minute, each agent login',
    counts: 'The highest minute of a login in 7 days',
    unit: 'count',
  },
] as const satisfies readonly PlanLimitEntry[];

export const planLimitSchema = z.enum(planLimits.map((limit) => limit.key));
export type PlanLimitKey = z.infer<typeof planLimitSchema>;

/** The plan every organization starts on, which has no price. Chapter 27 section 19 and the mockup AdminCustomers. */
export const internalPlan = { key: 'internal', name: 'Internal' } as const;
