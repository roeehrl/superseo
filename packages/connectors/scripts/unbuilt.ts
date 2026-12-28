/** The providers that need an adapter and have none. */
import { loadConnectors } from '../src/core/load.ts';
import { missingAdapters } from '../src/core/needed.ts';

export const unbuiltFile = new URL('../src/providers/unbuilt.generated.json', import.meta.url);

export const findUnbuilt = async (): Promise<string[]> => missingAdapters(await loadConnectors());

/** The JSON as the formatter writes it. */
export function renderUnbuilt(keys: readonly string[]): string {
  const flat = `[${keys.map((key) => `"${key}"`).join(', ')}]`;
  return flat.length <= 110 ? `${flat}\n` : `[\n${keys.map((key) => `  "${key}"`).join(',\n')}\n]\n`;
}
