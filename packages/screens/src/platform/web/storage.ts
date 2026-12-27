import type { KeptStore, SecretStore, TabStore } from '../types.ts';

/** A browser may refuse storage altogether. The page then forgets at a reload, and nothing else is lost. */
function attempt<Value>(work: () => Value, otherwise: Value): Value {
  try {
    return work();
  } catch {
    return otherwise;
  }
}

const at = (name: string) => `superseo.${name}`;

export const tabStore: TabStore = {
  get: (name) => attempt(() => sessionStorage.getItem(at(name)), null),
  set: (name, value) => attempt(() => sessionStorage.setItem(at(name), value), undefined),
  remove: (name) => attempt(() => sessionStorage.removeItem(at(name)), undefined),
};

export const keptStore: KeptStore | null = null;
export const secretStore: SecretStore | null = null;
