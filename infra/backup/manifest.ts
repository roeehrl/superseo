/** What a backup is called, and what lies beside it (chapter 25 section 8). */

/** The folders of the backup bucket. They are locked, and end by rules of the bucket (bucket.sh). */
export const folder = 'database/';
export const walFolder = 'wal/';
export const baseFolder = 'base/';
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

/** Sidecar manifest for an archived PostgreSQL WAL segment, timeline history, or backup label file. */
export interface WalManifest {
  readonly form: 1;
  readonly name: string;
  /** SHA-256 and byte length of the gzip-compressed, age-encrypted object stored under `wal/`. */
  readonly sha256: string;
  readonly size_bytes: number;
  /** SHA-256 and byte length of the raw uncompressed WAL file before archiving. */
  readonly raw_sha256: string;
  readonly raw_size_bytes: number;
  readonly archived_at: string;
  readonly release: string;
}

const walNameForm = /^(?:[0-9A-F]{24}|[0-9A-F]{8}\.history|[0-9A-F]{24}\.[0-9A-F]{8}\.backup)$/;
export const isWalName = (name: string): boolean => walNameForm.test(name);
export const walObjectKey = (name: string): string => `${walFolder}${name}.gz.age`;
export const walManifestKey = (name: string): string => `${walFolder}${name}.json`;

export function readWalManifest(text: string): WalManifest {
  const value = JSON.parse(text) as Partial<WalManifest> | null;
  if (
    value?.form !== 1 ||
    typeof value.name !== 'string' ||
    !isWalName(value.name) ||
    !/^[0-9a-f]{64}$/.test(value.sha256 ?? '') ||
    !/^[0-9a-f]{64}$/.test(value.raw_sha256 ?? '') ||
    typeof value.size_bytes !== 'number' ||
    !Number.isInteger(value.size_bytes) ||
    value.size_bytes < 0 ||
    typeof value.raw_size_bytes !== 'number' ||
    !Number.isInteger(value.raw_size_bytes) ||
    value.raw_size_bytes < 0 ||
    typeof value.archived_at !== 'string' ||
    Number.isNaN(Date.parse(value.archived_at)) ||
    typeof value.release !== 'string'
  ) {
    throw new Error('This is no manifest of a WAL segment');
  }
  return value as WalManifest;
}

/** Sidecar manifest for a physical PostgreSQL base backup stored under `base/`. */
export interface BaseManifest {
  readonly form: 1;
  readonly name: string;
  readonly made_at: string;
  /** SHA-256 and byte length of the gzip-compressed, age-encrypted tar archive. */
  readonly sha256: string;
  readonly size_bytes: number;
  readonly release: string;
  readonly start_wal: string;
  readonly pg_version: string;
}

const baseNameForm = /^\d{8}T\d{6}Z-[a-z0-9_-]{1,80}\.tar\.gz\.age$/;
export const isBaseBackupName = (name: string): boolean => baseNameForm.test(name);

export function baseBackupName(at: Date, release: string): string {
  const time = `${at.toISOString().slice(0, 19).replaceAll(/[-:]/g, '')}Z`;
  const tag =
    release
      .toLowerCase()
      .replaceAll(/[^a-z0-9_-]/g, '')
      .slice(0, 64) || 'release';
  const name = `${time}-${tag}.tar.gz.age`;
  if (!isBaseBackupName(name)) throw new Error(`Not a valid base backup release tag: ${release}`);
  return name;
}

export const baseObjectKey = (name: string): string => `${baseFolder}${name}`;
export const baseManifestKey = (name: string): string =>
  `${baseFolder}${name.replace(/\.tar\.gz\.age$/, '.manifest.json')}`;

export function readBaseManifest(text: string): BaseManifest {
  const value = JSON.parse(text) as Partial<BaseManifest> | null;
  if (
    value?.form !== 1 ||
    typeof value.name !== 'string' ||
    !isBaseBackupName(value.name) ||
    typeof value.made_at !== 'string' ||
    Number.isNaN(Date.parse(value.made_at)) ||
    !/^[0-9a-f]{64}$/.test(value.sha256 ?? '') ||
    typeof value.size_bytes !== 'number' ||
    !Number.isInteger(value.size_bytes) ||
    value.size_bytes < 0 ||
    typeof value.release !== 'string' ||
    typeof value.start_wal !== 'string' ||
    (value.start_wal !== '' && !/^[0-9A-F]{24}$/.test(value.start_wal)) ||
    typeof value.pg_version !== 'string'
  ) {
    throw new Error('This is no manifest of a base backup');
  }
  return value as BaseManifest;
}
