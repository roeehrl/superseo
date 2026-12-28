import type { KeptStore } from './types.ts';

/** What a phone kept under a name. What cannot be read is gone, and is as good as never kept. */
export async function readKept(kept: KeptStore | null, name: string): Promise<unknown> {
  const text = (await kept?.read(name).catch(() => null)) ?? null;
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    await kept?.remove(name).catch(() => {});
    return null;
  }
}
