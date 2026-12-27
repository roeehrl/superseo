/**
 * "Runs alone until" in one line for the phone: today, the first stop with its mark, and the day it runs alone
 * until. Chapter 17 section 2, chapter 28 section 6.
 */
import { designPhrases } from '@superseo/i18n';
import { type DataOf, useEngine, useWords } from '@superseo/screens/define';
import { dayMs, Horizon } from '@superseo/ui/charts';
import type { ReactNode } from 'react';

type Runway = DataOf<'main', 'queue.runway_get'>;

const timeOf = (at: string) => new Date(at).getTime();

/** Midnight at the beginning of a day, in the time zone of the organization. */
export function startOfDay(at: number, zone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(at);
  const of = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return at - ((of('hour') * 60 + of('minute')) * 60 + of('second')) * 1000 - (at % 1000);
}

/** Null where nothing that runs has an end. `children` is what moves the first stop. */
export function AloneLine({
  runway,
  title,
  children,
}: {
  runway: Runway;
  title: string;
  children?: ReactNode;
}) {
  const { format, locale } = useWords();
  const { clock } = useEngine();
  const { runs_alone_until: until, first_stop_at: at, first_stop: stop, time_zone } = runway;
  if (until === null) return null;
  const { runsAloneUntil, firstStop } = designPhrases(locale);
  const now = clock.now().getTime();
  const said = at === null ? null : firstStop(format.day(at));
  const label = [
    `${runsAloneUntil(format.day(until))}.`,
    ...(said === null ? [] : [stop === null ? `${said}.` : `${said}, ${stop.name}.`]),
  ].join(' ');
  return (
    <Horizon
      title={title}
      date={format.day(until)}
      now={startOfDay(now, time_zone)}
      end={timeOf(until)}
      line={{
        id: 'organization',
        label,
        until: { at: timeOf(until) },
        ...(at === null ? {} : { firstStop: { at: timeOf(at) } }),
      }}
      {...(said === null ? {} : { stop: said })}
    >
      {children}
    </Horizon>
  );
}

/** Work goes on by itself, and nothing that ends it is known. */
export const hasNoEnd = ({ runs_alone_until: until, products }: Runway): boolean =>
  until === null && products.some(({ streams }) => streams.some(({ stopped }) => !stopped));

/** Whether a person is asked for: the first stop is under two days away. */
export function isSoon({ first_stop_at: at }: Runway, now: Date): boolean {
  return at !== null && timeOf(at) - now.getTime() < 2 * dayMs;
}
