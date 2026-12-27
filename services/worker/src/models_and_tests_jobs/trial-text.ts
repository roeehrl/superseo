/** Text that a container printed: without what steers a terminal, and no longer than is kept. */
import { stripVTControlCharacters } from 'node:util';

const controls = /(?![\n\t])\p{Cc}/gu;
const halves = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

export function cut(text: string, most: number, keep: 'start' | 'end' = 'start'): string {
  const clean = stripVTControlCharacters(text).replace(controls, '');
  const part =
    clean.length <= most ? clean : keep === 'start' ? `${clean.slice(0, most - 1)}…` : clean.slice(-most);
  return part.replace(halves, '');
}
