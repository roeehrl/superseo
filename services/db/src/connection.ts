import { readFileSync } from 'node:fs';
import pg from 'pg';

/** The PostgreSQL that scripts/dev-services.sh starts. Only tests and scratch databases use it unasked. */
export const DEVELOPMENT_SERVER = 'postgres://superseo_dev:dev@127.0.0.1:5432/postgres';

/** The database a program was given: DATABASE_URL_FILE, a mounted secret, or DATABASE_URL. */
export function databaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const url = env.DATABASE_URL_FILE ? readFileSync(env.DATABASE_URL_FILE, 'utf8').trim() : env.DATABASE_URL;
  if (!url) throw new Error('Set DATABASE_URL_FILE or DATABASE_URL');
  return url;
}

/** The server that test and scratch databases are made on. TEST_DATABASE_URL names another one. */
export const testServerUrl = (env: NodeJS.ProcessEnv = process.env): string =>
  env.TEST_DATABASE_URL ?? DEVELOPMENT_SERVER;

/**
 * What a new database is made with. It names the locale of production (infra/compose.yml), because a database
 * takes that of its cluster otherwise, and clusters differ: Debian's follow the machine, Homebrew's are en_US, and
 * so is that of the plain container image. In en_US a list by name has "cookie" before "Zustimmung".
 */
export const NEW_DATABASE = "template template0 locale 'C.UTF-8'";

export function withDatabase(url: string, database: string): string {
  const other = new URL(url);
  other.pathname = `/${database}`;
  return other.href;
}

/** One connection for the length of `work`. */
export async function withClient<Result>(
  connectionString: string,
  work: (client: pg.Client) => Promise<Result>,
): Promise<Result> {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}
