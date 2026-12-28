/** What a confirmation says of a version: how it did on the saved cases, and which rules change. Chapter 16 section 8. */
import type { ReadContext } from '../../context.ts';
import { zoneOf } from '../release/slots.ts';
import { localTime } from '../release/zone.ts';
import { differenceOf, showItem } from './items.ts';
import { testOf, type VersionRow, writerOf } from './versions.ts';

const shown = 3;
const short = (text: string): string => (text.length > 120 ? `${text.slice(0, 117)}...` : text);
const several = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;
/** The first of them in quotes, and how many more there are. */
const quoted = (texts: readonly string[]): string => {
  const rest = texts.length - shown;
  return `${texts
    .slice(0, shown)
    .map((text) => `"${short(text)}"`)
    .join(', ')}${rest > 0 ? ` and ${rest} more` : ''}`;
};

async function dayAndTime(ctx: ReadContext, at: string): Promise<string> {
  const { date, minutes } = localTime(new Date(at), await zoneOf(ctx.trx, ctx.orgId));
  const two = (value: number) => String(value).padStart(2, '0');
  return `${date} at ${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`;
}

/** How a version did on the saved cases, or plainly that it was not tested. `current` is what serves now. */
export async function wordsOfTest(
  ctx: ReadContext,
  version: VersionRow,
  current: VersionRow | null,
): Promise<string> {
  const test = testOf(version);
  if (test === null) return 'It was not tested on the saved cases.';
  if (test.state === 'running') {
    return `Its test on ${several(test.cases.length, 'saved case', 'saved cases')} is still running, so it is not tested yet.`;
  }
  if (test.state === 'failed') {
    return `It was not tested on the saved cases: the test could not finish${test.failed_reason === null ? '' : ` (${test.failed_reason})`}.`;
  }
  const { results, against } = test;
  const names = new Map(test.cases.map(({ id, name }) => [id, name]));
  const failed = results.filter(({ passed }) => !passed).map(({ case_id }) => names.get(case_id) ?? '');
  const words = [
    `${results.length - failed.length} of ${several(results.length, 'saved case', 'saved cases')} passed, tested ${await dayAndTime(ctx, test.finished_at ?? test.started_at)}.`,
  ];
  if (failed.length > 0) words.push(`Not passed: ${quoted(failed)}.`);
  const judged = results.flatMap(({ judge }) => (judge === null ? [] : [judge.prefers]));
  if (against !== null && judged.length > 0) {
    const of = (side: (typeof judged)[number]) => judged.filter((one) => one === side).length;
    words.push(
      `A judge who did not know which was which preferred it in ${of('version')}, version ${against.version} in ${of('against')}, and neither in ${of('neither')}.`,
    );
  }
  if ((against?.id ?? null) !== (current?.id ?? null)) {
    words.push(
      current === null
        ? 'No version is current now.'
        : against === null
          ? `It was not held against version ${current.version}, which is current now.`
          : `Version ${current.version} is current now, and it was not held against that one.`,
    );
  }
  return words.join(' ');
}

/** Which rules a run reads anew, and which no more, when `next` takes the place of `current`. */
export function wordsOfChange(current: VersionRow | null, next: VersionRow): string {
  const { added, rewritten, retired } = differenceOf(current?.items ?? [], next.items);
  if (current === null)
    return `It is the first version of this layer in force, with ${several(next.items.length, 'rule', 'rules')}.`;
  if (added.length + rewritten.length + retired.length === 0) {
    return `It has the same rules as version ${current.version}.`;
  }
  const learned = retired.filter((item) => showItem(item, writerOf(current)).from === 'lesson').length;
  const parts = [
    ...(added.length === 0 ? [] : [`adds ${quoted(added.map(({ text }) => text))}`]),
    ...(rewritten.length === 0
      ? []
      : [
          `rewrites ${several(rewritten.length, 'rule', 'rules')}, to ${quoted(rewritten.map(({ after }) => after))}`,
        ]),
    ...(retired.length === 0 ? [] : [`takes out ${quoted(retired.map(({ text }) => text))}`]),
  ];
  return `Against version ${current.version} it ${parts.join(', and ')}.${
    learned === 0
      ? ''
      : ` ${several(learned, 'rule', 'rules')} of those that go came from ${learned === 1 ? 'a lesson, which stays' : 'lessons, which stay'} applied without ${learned === 1 ? 'it' : 'them'}.`
  }`;
}
