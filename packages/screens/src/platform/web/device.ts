import type { Device } from '../types.ts';

const browsers = [
  [/Edg\//, 'Edge'],
  [/OPR\//, 'Opera'],
  [/Firefox\//, 'Firefox'],
  [/Chrome\//, 'Chrome'],
  [/Safari\//, 'Safari'],
] as const;
const systems = [
  [/iPhone|iPad/, 'iOS'],
  [/Android/, 'Android'],
  [/Mac OS X/, 'macOS'],
  [/Windows/, 'Windows'],
  [/CrOS/, 'ChromeOS'],
  [/Linux/, 'Linux'],
] as const;

/** As the list of a person's devices names it: "Chrome on macOS". */
export function browserName(agent: string): string {
  const of = (list: readonly (readonly [RegExp, string])[]) => list.find(([mark]) => mark.test(agent))?.[1];
  const system = of(systems);
  return `${of(browsers) ?? 'Browser'}${system === undefined ? '' : ` on ${system}`}`;
}

export const device: Device = {
  get name() {
    return browserName(navigator.userAgent);
  },
  get locales() {
    return navigator.languages;
  },
  get timeZone() {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  },
};
