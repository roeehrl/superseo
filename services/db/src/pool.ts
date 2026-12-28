import pg from 'pg';

/** The database roles of chapter 27 section 20. */
export const databaseRoles = [
  'superseo_owner',
  'superseo_api',
  'superseo_admin',
  'superseo_system',
  'superseo_backup',
] as const;
export type DatabaseRole = (typeof databaseRoles)[number];

export interface PoolOptions {
  connectionString: string;
  /** Works as this role from the first statement. For tests and scratch databases, where one user connects. */
  role?: DatabaseRole | undefined;
  maxConnections?: number | undefined;
}

const BIGINT = 20;
const BIGINT_ARRAY = 1016;
const DATE = 1082;
const DATE_ARRAY = 1182;
const TEXT_ARRAY = 1009;

/** How a value arrives: a bigint as a number, and a date as the text of the day. The rest is pg's own. */
const typeParsers: pg.CustomTypesConfig = {
  getTypeParser(oid: number, format?: 'text' | 'binary') {
    if (oid === BIGINT) return wholeNumber;
    if (oid === DATE) return (value: string) => value;
    const parser = pg.types.getTypeParser(oid === DATE_ARRAY ? TEXT_ARRAY : oid, format as 'text');
    if (oid !== BIGINT_ARRAY) return parser;
    return (value: string) => (parser(value) as unknown as (string | null)[]).map((v) => v && wholeNumber(v));
  },
} as pg.CustomTypesConfig;

function wholeNumber(value: string): number {
  const number = Number(value);
  if (!Number.isSafeInteger(number)) throw new Error(`A bigint is too large for a number: ${value}`);
  return number;
}

export function createPool(options: PoolOptions): pg.Pool {
  const pool = new pg.Pool({
    connectionString: options.connectionString,
    options: `-c timezone=UTC${options.role ? ` -c role=${options.role}` : ''}`,
    max: options.maxConnections ?? 10,
    types: typeParsers,
  });
  // A connection that breaks while it is idle is replaced by the pool. The query that needs one reports it.
  pool.on('error', () => {});
  return pool;
}
