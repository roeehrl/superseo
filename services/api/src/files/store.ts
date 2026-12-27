/**
 * The file store as this folder uses it: the port, with what the retention job and a deletion need beside it
 * (02 section 5). `createR2Store` and the fake `createFakeFiles` of @superseo/testing are both of this shape.
 */
import type { FileStore, StoredFile } from '@superseo/api-contract/ports';

/** The area that holds a list taken out as a file, `org/<id>/read/<hash>`. The purge empties it after a day. */
export const readFilesArea = 'read';

export interface ManagedFileStore extends FileStore {
  /** What is there, without the bytes. Null when there is no such file. */
  head(key: string): Promise<StoredFile | null>;
  /**
   * `caller` goes into the signed part of the address, so that the address cannot be told as another's, and
   * the store's own log says for whom each download was made.
   */
  downloadLink(key: string, as: { name: string; lasts_seconds: number; caller?: string }): Promise<string>;
  /** Removes the files of one area of an organization that were put there before this moment. */
  removeArea(orgId: string, area: string, before: Date): Promise<number>;
  /** Removes every file of an organization and answers how many there were. */
  removeOrganization(orgId: string): Promise<number>;
}

export function managed(files: FileStore): ManagedFileStore {
  const store = files as Partial<ManagedFileStore>;
  if (
    typeof store.head !== 'function' ||
    typeof store.removeArea !== 'function' ||
    typeof store.removeOrganization !== 'function'
  ) {
    throw new Error('This file store cannot tell what it holds or remove an organization');
  }
  return store as ManagedFileStore;
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `org/<id>/`. Anything else could reach beyond one organization, so it is refused. */
export function organizationPrefix(orgId: string): string {
  if (!uuid.test(orgId)) throw new Error(`Not an organization: ${orgId}`);
  return `org/${orgId}/`;
}

/** A download keeps the file's name. The name of a file is text that a person gave, so it is escaped. */
export function contentDisposition(name: string, how: 'attachment' | 'inline' = 'attachment'): string {
  const plain = name.replace(/[^\x20-\x7e]|["\\]/g, '_');
  const encoded = encodeURIComponent(name).replace(
    /['()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${how}; filename="${plain}"; filename*=UTF-8''${encoded}`;
}
