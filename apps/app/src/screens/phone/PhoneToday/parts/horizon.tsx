/**
 * "Runs alone until" in one line for the phone: today, the first stop with its mark, and the day it runs alone
 * until. Chapter 17 section 2, chapter 28 section 6.
 */
import { designPhrases } from '@superseo/i18n';
import { type DataOf, useEngine, useWords } from '@superseo/screens/define';
import { startOfDay } from '@superseo/screens/records';
import { Horizon, isNear } from '@superseo/ui/charts';
import type { ReactNode } from 'react';

export { startOfDay };

type Runway = DataOf<'main', 'queue.runway_get'>;

const timeOf = (at: string) => new Date(at).getTime();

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
  const now = clock.now();
  const said = at === null ? null : firstStop(format.day(at));
  const label = [
    `${runsAloneUntil(format.day(until))}.`,
    ...(said === null ? [] : [stop === null ? `${said}.` : `${said}, ${stop.name}.`]),
  ].join(' ');
  const near = isSoon(runway, now);
  return (
    <Horizon
      title={title}
      date={format.day(until)}
      now={startOfDay(now.getTime(), time_zone)}
      end={timeOf(until)}
      urgent={near}
      line={{
        id: 'organization',
        label,
        until: { at: timeOf(until) },
        urgent: near,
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

/** Whether a person is asked for: the first stop is under 48 hours from now. */
export function isSoon({ first_stop_at: at }: Runway, now: Date): boolean {
  if (at === null) return false;
  return isNear(timeOf(at), now.getTime());
}
