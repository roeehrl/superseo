/**
 * Where new ids come from. A factory that makes records takes an IdSource, so that a test can say
 * beforehand which ids its records will have.
 */
export interface IdSource {
  next(): string;
}

export const randomIds: IdSource = { next: () => globalThis.crypto.randomUUID() };
