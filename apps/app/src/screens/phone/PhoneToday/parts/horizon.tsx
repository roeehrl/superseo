/**
 * "Runs alone until" in one line for the phone: today, the first stop with its mark, and the day it runs alone
 * until. Chapter 17 section 2, chapter 28 section 6.
 */
import { designPhrases } from '@superseo/i18n';
import { type DataOf, useEngine, useWords } from '@superseo/screens/define';
import { startOfDay } from '@superseo/screens/records';
import { Eyebrow, Text } from '@superseo/ui';
import { Drawing, dayMs, Horizon, horizonShapes, type Shape, useWidth } from '@superseo/ui/charts';
import { type ReactNode, useMemo } from 'react';
import { View } from 'react-native';

export { startOfDay };

type Runway = DataOf<'main', 'queue.runway_get'>;

const timeOf = (at: string) => new Date(at).getTime();

/** Recolours the first-stop mark to magenta when a stop is within two calendar days. */
function recolorFirstStop(shapes: readonly Shape[]): readonly Shape[] {
  return shapes.map((shape) => {
    if (shape.kind === 'group' && shape.id === 'first-stop') {
      return {
        ...shape,
        shapes: shape.shapes.map((child) =>
          child.kind === 'circle'
            ? {
                ...child,
                fill:
                  child.fill === 'seaWash' ? 'magentaWash' : child.fill === 'sea' ? 'magenta' : child.fill,
              }
            : child,
        ),
      };
    }
    if (shape.kind === 'text' && shape.fill === 'seaInk') {
      return { ...shape, fill: 'magentaInk' };
    }
    return shape;
  });
}

function UrgentLevel({
  now,
  end,
  firstStopAt,
  label,
}: {
  now: number;
  end: number;
  firstStopAt: number;
  label: string;
}) {
  const [width, onLayout] = useWidth(320);
  const { shapes, height } = useMemo(() => {
    const built = horizonShapes(
      { id: 'organization', label, until: { at: end }, firstStop: { at: firstStopAt } },
      { now, end },
      width,
    );
    return { ...built, shapes: recolorFirstStop(built.shapes) };
  }, [now, end, firstStopAt, label, width]);
  return (
    <View onLayout={onLayout} style={{ minHeight: height, overflow: 'hidden' }}>
      <Drawing shapes={shapes} width={width} height={height} label={label} />
    </View>
  );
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
  const near = isSoon(runway, clock.now());
  if (near && at !== null) {
    return (
      <View testID="runs-alone" accessibilityLabel={label} style={{ gap: 8 }}>
        <View>
          <Eyebrow>{title}</Eyebrow>
          <Text size="heading" face="title" weight={600}>
            {format.day(until)}
          </Text>
        </View>
        <UrgentLevel
          now={startOfDay(now, time_zone)}
          end={timeOf(until)}
          firstStopAt={timeOf(at)}
          label={label}
        />
        {said === null ? null : (
          <Text weight={600} tone="magenta">
            {said}
          </Text>
        )}
        {children}
      </View>
    );
  }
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

/** Whether a person is asked for: the first stop is two calendar days away or less. */
export function isSoon({ first_stop_at: at, time_zone }: Runway, now: Date): boolean {
  if (at === null) return false;
  const stopDay = startOfDay(timeOf(at), time_zone);
  const today = startOfDay(now.getTime(), time_zone);
  return stopDay - today <= 2 * dayMs;
}
