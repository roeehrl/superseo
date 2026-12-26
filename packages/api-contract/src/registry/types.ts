/** How to read a line of the registry: chapter 20 section 1, and docs/design/catalog/README.md. */

export const effects = ['READ', 'WRITE', 'DANGER'] as const;
export type Effect = (typeof effects)[number];

/** by_state: `confirm` or `person` by the state of the record. Only `browser.act` has it. */
export const releases = ['none', 'confirm', 'person', 'by_state'] as const;
export type Release = (typeof releases)[number];

/** Why a line is out of an agent's reach: the row of chapter 20 section 6 it belongs to. */
export const neverReasons = [
  'credential',
  'secret',
  'runner',
  'login',
  'member',
  'handoff',
  'approval',
  'guard',
  'alone',
  'viewas',
  'page',
] as const;
export type NeverReason = (typeof neverReasons)[number];

export type MainLowestRole = 'signed_in' | 'viewer' | 'member' | 'admin' | 'owner';
export type AdminLowestRole = 'support' | 'scoped' | 'admin' | 'owner';

export type AgentAccess =
  | { readonly agents: 'yes' }
  | {
      readonly agents: 'never';
      /** Where a person does it. */
      readonly never: { readonly screen: string; readonly reason: NeverReason };
    };

export type OperationEntry<Role extends string = MainLowestRole | AdminLowestRole> = AgentAccess & {
  /** group.verb, or group.object_verb. */
  readonly name: string;
  readonly group: string;
  readonly verb: string;
  readonly effect: Effect;
  readonly release: Release;
  readonly role: Role;
  /** Where the result is seen. */
  readonly screen: string;
  /** What an agent chooses by. */
  readonly sentence: string;
};

export interface OperationGroup {
  readonly name: string;
  readonly covers: string;
}
