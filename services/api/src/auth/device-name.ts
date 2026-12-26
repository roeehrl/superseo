/** A browser as its person knows it: "Safari on a Mac". From the header alone, so it is a name and no proof. */

const browsers: readonly (readonly [RegExp, string])[] = [
  [/\bEdg(?:e|A|iOS)?\//, 'Edge'],
  [/\bOPR\/|\bOpera\b/, 'Opera'],
  [/\bSamsungBrowser\//, 'Samsung Internet'],
  [/\bFirefox\/|\bFxiOS\//, 'Firefox'],
  [/\bChrome\/|\bCriOS\//, 'Chrome'],
  [/\bSafari\//, 'Safari'],
];
const machines: readonly (readonly [RegExp, string])[] = [
  [/\biPhone\b/, 'an iPhone'],
  [/\biPad\b/, 'an iPad'],
  [/\bAndroid\b/, 'an Android device'],
  [/\bMacintosh\b|\bMac OS X\b/, 'a Mac'],
  [/\bWindows\b/, 'Windows'],
  [/\bCrOS\b/, 'a Chromebook'],
  [/\bLinux\b/, 'Linux'],
];

export function deviceName(userAgent: string | undefined): string {
  const nameIn = (list: typeof browsers) => list.find(([shape]) => shape.test(userAgent ?? ''))?.[1];
  const browser = nameIn(browsers);
  const machine = nameIn(machines);
  if (browser === undefined && machine === undefined) return 'An unknown device';
  return machine === undefined ? `${browser}` : `${browser ?? 'A browser'} on ${machine}`;
}
