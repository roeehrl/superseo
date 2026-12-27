import { CryptoDigestAlgorithm, digestStringAsync } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import type { DeviceStore, KeptStore, SecretName, SecretStore, TabStore, Tabs } from '../types.ts';

const tab = new Map<string, string>();
export const tabStore: TabStore = {
  get: (name) => tab.get(name) ?? null,
  set: (name, value) => void tab.set(name, value),
  remove: (name) => void tab.delete(name),
};

export const deviceStore: DeviceStore | null = null;

export const tabs: Tabs = { tell: () => {}, onTold: () => () => {} };

/** In the cache folder: no backup takes it along, and the system may empty it when space runs out. */
const folder = () => new Directory(Paths.cache, 'last-read');
/** The name of a reading holds its input, which has any length and any letter. */
const fileOf = async (name: string) =>
  new File(folder(), `${await digestStringAsync(CryptoDigestAlgorithm.SHA256, name)}.json`);
/** Two writes at once go into two files, and the last to be moved is what stays. */
let writes = 0;

export const keptStore: KeptStore | null = {
  async read(name) {
    const file = await fileOf(name);
    return file.exists ? file.text() : null;
  },
  async write(name, value) {
    folder().create({ intermediates: true, idempotent: true });
    const file = await fileOf(name);
    writes += 1;
    const written = new File(folder(), `${writes}.part`);
    written.create({ overwrite: true });
    written.write(value);
    await written.move(file, { overwrite: true });
  },
  async remove(name) {
    const file = await fileOf(name);
    if (file.exists) file.delete();
  },
  async clear() {
    const kept = folder();
    if (kept.exists) kept.delete();
  },
};

/** It never leaves this phone in a backup, and is out of reach while the phone is locked. */
const options: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};
const at = (name: SecretName) => `superseo.${name}`;

export const secretStore: SecretStore | null = {
  read: (name) => SecureStore.getItemAsync(at(name), options),
  write: (name, value) => SecureStore.setItemAsync(at(name), value, options),
  clear: (name) => SecureStore.deleteItemAsync(at(name), options),
};
