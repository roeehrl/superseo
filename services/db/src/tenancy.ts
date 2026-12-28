/**
 * The words in which the tenancy map says what shape each table has. The map is services/db/tenancy-map.ts,
 * and the shapes are made in the database by the helpers of migrations/0001_base.sql. The options here have
 * the names and the defaults of those helpers.
 *
 * Chapter 26 section 5, chapter 27 sections 1 and 20.
 */
import type { DatabaseRole } from './pool.ts';

export type AdminRead = 'none' | 'named' | 'all';
export type AdminWrite = 'none' | 'named' | 'support';
export type PlatformRows = 'none' | 'shared' | 'hidden';

/** Fixed ids for the sample rows of one organization. The same words give the same id. */
export interface SampleWorld {
  readonly orgId: string;
  readonly identityId: string;
  readonly membershipId: string;
  /** An id made from any words, for the row itself or for one it points at. */
  id(words: string): string;
  /** 0 for the first organization and 1 for the second, where a value has to differ and cannot be an id. */
  readonly index: number;
  /** A moment inside the partitions that every test database has. */
  readonly at: string;
}

/**
 * One valid row: the columns that have no default. An array goes in as a PostgreSQL array and an object as
 * jsonb, so a jsonb array is given as its JSON text. The foreign keys are not checked when it is written.
 */
export type SampleRow = (world: SampleWorld) => Record<string, unknown>;

interface Common {
  /** Used by the isolation test, which writes one row of every table for each of two organizations. */
  sample: SampleRow;
  /** The mark app.mark_append_only. */
  appendOnly: boolean;
  /** The mark app.mark_monthly, with the days a row is kept. */
  monthly: { keptDays: number | null } | null;
}

interface AdminReach {
  /** False after app.mark_walled. */
  walled: boolean;
  adminRead: AdminRead;
  adminWrite: AdminWrite;
  platformRows: PlatformRows;
  /** What a sample row without an organization has instead, beside the empty org_id. */
  platformRow: SampleRow | null;
}

export type TableShape =
  | (Common & AdminReach & { shape: 'org'; apiWrite: boolean })
  | (Common & AdminReach & { shape: 'log' })
  | (Common & { shape: 'org_private'; ownerColumn: string; sharedColumn: string })
  | (Common & { shape: 'platform'; apiWrite: boolean })
  | (Common & { shape: 'secret'; holder: 'org' | 'platform' })
  | (Common & { shape: 'person'; identityColumn: string });

type Options<Fields> = Partial<Fields> & {
  sample: SampleRow;
  appendOnly?: true;
  monthly?: Common['monthly'];
};

const marks = { appendOnly: false, monthly: null } as const;
const reach = {
  walled: false,
  adminRead: 'named',
  adminWrite: 'none',
  platformRows: 'none',
  platformRow: null,
} as const;

/** app.shape_org, and app.mark_walled with `walled: true`. */
export const org = (options: Options<AdminReach & { apiWrite: boolean }>): TableShape => ({
  ...marks,
  ...reach,
  apiWrite: true,
  ...options,
  shape: 'org',
});

/** app.shape_log. */
export const log = (options: Options<AdminReach>): TableShape => ({
  ...marks,
  ...reach,
  ...options,
  shape: 'log',
});

/** app.shape_org_private. */
export const orgPrivate = (options: Options<{ ownerColumn: string; sharedColumn: string }>): TableShape => ({
  ...marks,
  ownerColumn: 'owner_identity_id',
  sharedColumn: 'is_shared',
  ...options,
  shape: 'org_private',
});

/** app.shape_platform. */
export const platform = (options: Options<{ apiWrite: boolean }>): TableShape => ({
  ...marks,
  apiWrite: false,
  ...options,
  shape: 'platform',
});

/** app.shape_secret. */
export const secret = (options: Options<{ holder: 'org' | 'platform' }>): TableShape => ({
  ...marks,
  holder: 'org',
  ...options,
  shape: 'secret',
});

/** app.shape_person. */
export const person = (options: Options<{ identityColumn: string }>): TableShape => ({
  ...marks,
  identityColumn: 'identity_id',
  ...options,
  shape: 'person',
});

/** What one migration adds to the map: services/db/tenancy/<the migration's name>.ts exports it as default. */
export interface TenancyPart {
  tables: Record<string, TableShape>;
  /** Every function that runs with its owner's rights, and the roles app.expose names. */
  functions?: Record<string, readonly DatabaseRole[]>;
}

export interface TenancyMap {
  tables: Record<string, TableShape>;
  functions: Record<string, readonly DatabaseRole[]>;
}

export function mergeTenancy(parts: readonly (readonly [name: string, part: TenancyPart])[]): TenancyMap {
  const map: TenancyMap = { tables: {}, functions: {} };
  for (const [name, part] of parts) {
    for (const kind of ['tables', 'functions'] as const) {
      for (const [key, value] of Object.entries(part[kind] ?? {})) {
        if (key in map[kind]) throw new Error(`${key} is in the tenancy map twice. The second is in ${name}`);
        (map[kind] as Record<string, unknown>)[key] = value;
      }
    }
  }
  return map;
}
