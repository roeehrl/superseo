import type { DeviceStore, KeptStore, SecretStore, TabStore, Tabs } from '../types.ts';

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

const onDevice = at('device.');
export const deviceStore: DeviceStore | null = {
  get: (name) => attempt(() => localStorage.getItem(`${onDevice}${name}`), null),
  set: (name, value) => attempt(() => localStorage.setItem(`${onDevice}${name}`, value), undefined),
  remove: (name) => attempt(() => localStorage.removeItem(`${onDevice}${name}`), undefined),
  clear: () =>
    attempt(() => {
      const names = Array.from({ length: localStorage.length }, (_, place) => localStorage.key(place));
      for (const name of names) if (name?.startsWith(onDevice)) localStorage.removeItem(name);
    }, undefined),
};

/** A browser without the channel, or one that refuses it, hears of the change from the stream or the next call. */
const channel = attempt(() => new BroadcastChannel(at('session')), null);
export const tabs: Tabs = {
  tell: () => attempt(() => channel?.postMessage('changed'), undefined),
  onTold(work) {
    channel?.addEventListener('message', work);
    return () => channel?.removeEventListener('message', work);
  },
};

export const keptStore: KeptStore | null = null;
export const secretStore: SecretStore | null = null;
