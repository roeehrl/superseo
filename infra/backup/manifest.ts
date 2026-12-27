/** What a backup is called, and what lies beside it (chapter 25 section 8). */

/** The folder of the backup bucket. It is locked, and ends by a rule of the bucket (bucket.sh). */
export const folder = 'database/';
/** The job `audit.hash_day` writes them. */
export const logHashKey = (day: string): string => `log-hashes/${day}.json`;

export interface Manifest {
  readonly form: 1;
  /** The file, without the folder. */
  readonly name: string;
  /** `nightly`, or before which migration that drops or rewrites data. */
  readonly why: string;
  readonly made_at: string;
  /** The commit of the image that made it. */
  readonly release: string;
  /** Of the encrypted file. */
  readonly size_bytes: number;
  readonly sha256: string;
  /** The newest migration in it, and how many there are. */
  readonly migration: string;
  readonly migrations: number;
  /** The newest event. Its number counts within its organization. */
  readonly last_event: { readonly number: string; readonly at: string } | null;
  /** The rows of each table, at the same moment as the dump. */
  readonly rows: Readonly<Record<string, number>>;
}

const nameForm = /^\d{8}T\d{6}Z-[a-z0-9_-]{1,80}\.dump\.age$/;
export const isBackupName = (name: string): boolean => nameForm.test(name);

/** The names sort by time. */
export function backupName(at: Date, why: string): string {
  const time = `${at.toISOString().slice(0, 19).replaceAll(/[-:]/g, '')}Z`;
  const name = `${time}-${why}.dump.age`;
  if (!isBackupName(name)) throw new Error(`Not a word for a backup: ${why}`);
  return name;
}

export const manifestKey = (name: string): string => `${folder}${name.replace(/\.dump\.age$/, '.json')}`;

export function readManifest(text: string): Manifest {
  const value = JSON.parse(text) as Partial<Manifest> | null;
  if (
    value?.form !== 1 ||
    typeof value.name !== 'string' ||
    !isBackupName(value.name) ||
    !/^[0-9a-f]{64}$/.test(value.sha256 ?? '') ||
    typeof value.migration !== 'string' ||
    typeof value.rows !== 'object'
  ) {
    throw new Error('This is no manifest of a backup');
  }
  return value as Manifest;
}
