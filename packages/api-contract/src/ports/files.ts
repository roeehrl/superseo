/** The file store: R2, by keys that start with the organization's own prefix. Chapter 02 and 27, `files`. */

export interface StoredFile {
  readonly key: string;
  readonly content_type: string;
  readonly size_bytes: number;
}

export interface FileStore {
  put(file: {
    key: string;
    body: Uint8Array | AsyncIterable<Uint8Array>;
    content_type: string;
  }): Promise<StoredFile>;
  /** Null when there is no such file. */
  get(key: string): Promise<(StoredFile & { readonly body: AsyncIterable<Uint8Array> }) | null>;
  remove(key: string): Promise<void>;
  /** An address that gives the bytes to whoever holds it, until `lasts_seconds` have passed. */
  downloadLink(key: string, as: { name: string; lasts_seconds: number }): Promise<string>;
  /** An address the page can put the bytes to, of this type and at most this size. */
  uploadLink(
    key: string,
    as: { content_type: string; size_bytes: number; lasts_seconds: number },
  ): Promise<string>;
}

/** The key of a file of an organization: `org/<org id>/<area>/<name>`. */
export const orgFileKey = (orgId: string, area: string, name: string): string =>
  `org/${orgId}/${area}/${name}`;
