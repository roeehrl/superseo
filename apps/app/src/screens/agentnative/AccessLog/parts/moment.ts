import { useEngine, useWords } from '@superseo/screens/define';

/** The time of a row to the second, and the zone that the page writes its times in: "UTC", "GMT+1". */
export function useMoment() {
  const { format } = useWords();
  const { platform, locale, clock } = useEngine();
  const { timeZone } = platform.device;
  const zone = new Intl.DateTimeFormat(locale.tag, { timeZone, timeZoneName: 'short' })
    .formatToParts(clock.now())
    .find(({ type }) => type === 'timeZoneName')?.value;
  return {
    zone: zone ?? timeZone,
    // A second is the same in every zone.
    withSeconds: (at: string) =>
      `${format.time(at)}:${format.number(new Date(at).getUTCSeconds(), { minimumIntegerDigits: 2 })}`,
  };
}
