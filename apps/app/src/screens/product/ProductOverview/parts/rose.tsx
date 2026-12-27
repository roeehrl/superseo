/** Where the product is found: the rose with one petal for each surface, and the answer in a sentence. 18a §9.1. */
import { gapWord } from '@superseo/i18n';
import { Reading } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import { screenHooks, useWords } from '@superseo/screens/define';
import type { Product } from '@superseo/screens/shell';
import {
  Card,
  Col,
  Delta,
  Display,
  Facts,
  MainAside,
  Note,
  PageHead,
  Row,
  Rule,
  Stack,
  Text,
  useTheme,
} from '@superseo/ui';
import { bearingText, Legend, type Petal, Rose } from '@superseo/ui/charts';
import {
  type Overview,
  type Surface,
  type SurfaceReading,
  surfaceWords,
  useNumbers,
  useSurfacePage,
  type Window,
} from './overview.ts';

const { useGo } = screenHooks('ProductOverview');

const unitWords = {
  search: 'productOverview.unit.clicks',
  answers: 'productOverview.unit.visits',
  stores: 'productOverview.unit.installs',
  oss: 'productOverview.unit.cloners',
  communities: 'productOverview.unit.clicks',
  outreach: 'productOverview.unit.conversations',
  site: 'productOverview.unit.visits',
} as const satisfies Record<Surface, string>;

interface Standing {
  readonly strongest: SurfaceReading | null;
  readonly rising: SurfaceReading | null;
  readonly started: readonly SurfaceReading[];
  readonly holding: readonly SurfaceReading[];
}

/**
 * What stands out among the ways to the product. The product's own site is no way to it: its figure counts every visit,
 * wherever the visitor came from.
 */
function useStanding(readings: Overview['readings']): Standing {
  const { surfaceMoved } = useNumbers();
  const ways = readings.filter(({ surface, value }) => surface !== 'site' && (value ?? 0) > 0);
  const most = (list: readonly SurfaceReading[], of: (one: SurfaceReading) => number) =>
    list.reduce<SurfaceReading | null>(
      (best, one) => (best === null || of(one) > of(best) ? one : best),
      null,
    );
  const up = ways.filter((one) => {
    const { isUp, before } = surfaceMoved(one);
    return isUp === true && before !== null && before > 0;
  });
  const strongest = most(ways, ({ value }) => value ?? 0);
  return {
    strongest,
    rising: most(up, (one) => (one.value ?? 0) / (surfaceMoved(one).before ?? 1)),
    started: ways.filter((one) => surfaceMoved(one).before === 0),
    // What is the strongest already says enough of itself.
    holding: ways.filter(
      (one) => one !== strongest && one.readings[0]?.change === 'within' && surfaceMoved(one).before !== null,
    ),
  };
}

function Dial({ data, product, window }: { data: Overview; product: Product; window: Window }) {
  const { t, format, locale } = useWords();
  const { width } = useTheme();
  const { say, surfaceMoved } = useNumbers();
  const pageOf = useSurfacePage(product.key, window);
  const go = useGo();
  const petals = data.readings.map((one): Petal => {
    const { surface, value, readings, beside } = one;
    const [first] = readings;
    const isOff = value === null && first?.state === 'not_connected';
    const { before, says, isUp } = surfaceMoved(one);
    const details = beside.flatMap((other) => {
      const read = say(other);
      return read === null ? [] : [t('productOverview.rose.beside', { name: other.name, value: read })];
    });
    return {
      id: surface,
      name: t(surfaceWords[surface]),
      value,
      unit: t(unitWords[surface]),
      href: isOff ? go.to('Connections', {}) : pageOf(surface),
      before,
      ...(value === null ? {} : { says: format.number(value) }),
      ...(says === null
        ? {}
        : { change: { says, tone: isUp === null ? 'quiet' : isUp ? 'fair' : 'foul' } as const }),
      ...(details.length === 0 ? {} : { detail: format.list(details, 'unit') }),
      ...(value !== null
        ? {}
        : {
            gap:
              data.first_reading_on !== null
                ? t('productOverview.first_reading', { day: format.day(data.first_reading_on) })
                : (one.why ?? gapWord(locale, isOff ? 'not_connected' : 'not_in_yet')),
          }),
      ...(first === undefined || value === null
        ? {}
        : {
            survey: {
              source: first.source,
              ...(first.last_day === null
                ? {}
                : { date: t('productOverview.to_day', { day: format.day(first.last_day) }) }),
            },
          }),
    };
  });
  const said = petals.map(({ name, value, says, unit, gap }) =>
    value === null ? `${name}: ${gap ?? ''}` : `${name}: ${says ?? ''} ${unit ?? ''}`,
  );
  return (
    <Rose
      label={t('productOverview.rose.label', {
        product: product.name,
        from: format.day(data.window.from),
        to: format.day(data.window.to),
        readings: format.list(said),
      })}
      petals={petals}
      format={(value) => format.number(value)}
      words={{
        surface: t('productOverview.rose.surface'),
        now: t('productOverview.rose.now'),
        before: t('productOverview.rose.before'),
        gap: t('productOverview.rose.gap'),
      }}
      form={width === 'phone' ? 'words' : 'drawing'}
    />
  );
}

/** The answer beside the drawing: how much, what stands out, and how the drawing is read. */
function Answer({ data }: { data: Overview }) {
  const { t, format } = useWords();
  const { width } = useTheme();
  const { surfaceMoved } = useNumbers();
  const { strongest, rising, started, holding } = useStanding(data.readings);
  const site = data.readings.find(({ surface }) => surface === 'site');
  const siteMoved = site === undefined ? null : surfaceMoved(site);
  const bearingOf = (one: SurfaceReading) =>
    bearingText(Math.round((data.readings.indexOf(one) * 360) / data.readings.length));
  const line = (one: SurfaceReading, says: string) => (
    <Text size="small">
      {t('productOverview.rose.line', {
        bearing: bearingOf(one),
        surface: t(surfaceWords[one.surface]),
        says,
      })}
    </Text>
  );
  const change = (one: SurfaceReading) => {
    const { before } = surfaceMoved(one);
    if (before === null || one.value === null) return format.number(one.value ?? 0);
    return t('productOverview.rose.from_to', {
      before: format.number(before),
      now: format.number(one.value),
    });
  };
  const previous = data.readings
    .flatMap(({ readings }) => readings)
    .find(({ previous_window }) => previous_window !== null)?.previous_window;
  return (
    <Stack gap={16}>
      {site?.value == null ? null : (
        <Row gap={12} align="end" wrap>
          <Display>{format.number(site.value)}</Display>
          <Stack gap={2}>
            <Text size="small" tone="dim">
              {t('productOverview.rose.site_visits')}
            </Text>
            {siteMoved?.says == null ? null : (
              <Delta good={siteMoved.isUp}>
                {t('productOverview.rose.against_before', { change: siteMoved.says })}
              </Delta>
            )}
          </Stack>
        </Row>
      )}
      <Text tone="dim">{t('productOverview.rose.about')}</Text>
      <Facts
        termWidth={104}
        items={[
          ...(strongest === null
            ? []
            : [
                {
                  key: 'strongest',
                  term: t('productOverview.rose.strongest'),
                  value: line(
                    strongest,
                    `${format.number(strongest.value ?? 0)} ${t(unitWords[strongest.surface])}`,
                  ),
                },
              ]),
          ...(rising === null
            ? []
            : [
                {
                  key: 'rising',
                  term: t('productOverview.rose.rising'),
                  value: line(rising, change(rising)),
                },
              ]),
          ...started.slice(0, 1).map((one) => ({
            key: 'new',
            term: t('productOverview.rose.new'),
            value: line(one, change(one)),
          })),
          ...holding.slice(0, 1).map((one) => ({
            key: 'holding',
            term: t('productOverview.rose.holding'),
            value: line(one, change(one)),
          })),
        ]}
      />
      {width === 'phone' ? null : (
        <>
          <Rule />
          <Legend
            entries={[
              { label: t('productOverview.rose.now'), tone: 'ours', mark: 'bar' },
              {
                label:
                  previous == null
                    ? t('productOverview.rose.before')
                    : t('productOverview.rose.before_days', {
                        from: format.day(previous.from),
                        to: format.day(previous.to),
                      }),
                tone: 'ink',
                mark: 'dashed',
              },
            ]}
          />
          <Text size="small" tone="dim">
            {t('productOverview.rose.rings')}
          </Text>
        </>
      )}
      <Text size="tiny" tone="faint">
        {t('productOverview.rose.site_about')}
      </Text>
    </Stack>
  );
}

/** The title of the page: through what the product is found, and what grew most. */
function useTitle(data: Overview | null, product: Product): string {
  const { t } = useWords();
  const { strongest, rising } = useStanding(data?.readings ?? []);
  if (data === null) return t('productOverview.title.loading', { product: product.name });
  if (strongest === null) return t('productOverview.title.nothing', { product: product.name });
  const found = t('productOverview.title.found', {
    product: product.name,
    surface: t(surfaceWords[strongest.surface]),
  });
  return rising === null
    ? found
    : `${found} ${t('productOverview.title.rising', { surface: t(surfaceWords[rising.surface]) })}`;
}

export function WhereFound({
  read,
  product,
  window,
}: {
  read: Read<Overview>;
  product: Product;
  window: Window;
}) {
  const { t, format } = useWords();
  const { width } = useTheme();
  const data = read.state === 'ready' ? read.data : null;
  const title = useTitle(data, product);
  const answer = (
    <Col gap={16}>
      <PageHead
        eyebrow={
          data === null
            ? undefined
            : t('productOverview.eyebrow', {
                from: format.day(data.window.from),
                to: format.day(data.window.to),
              })
        }
        title={title}
      />
      <Reading read={read}>
        {(found) => (
          <Stack gap={16}>
            {found.first_reading_on === null ? null : (
              <Note
                icon="calendar"
                anchor="first-reading"
                title={t('productOverview.first_reading', { day: format.day(found.first_reading_on) })}
              >
                <Text>{t('productOverview.first_reading_about')}</Text>
              </Note>
            )}
            <Answer data={found} />
          </Stack>
        )}
      </Reading>
    </Col>
  );
  const dial = data === null ? null : <Dial data={data} product={product} window={window} />;
  return (
    <Card label={t('productOverview.rose.title')}>
      {width === 'wide' ? (
        <MainAside side="start" aside={answer}>
          {dial}
        </MainAside>
      ) : (
        <Stack gap={24}>
          {answer}
          {dial}
        </Stack>
      )}
    </Card>
  );
}
