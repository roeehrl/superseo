/** The same days as a month, as a week and as a list. */
import { useWords } from '@superseo/screens/define';
import { Card, Col, Cols, Panel, Row, Rule, Stack, Text, useTheme } from '@superseo/ui';
import { AloneThisWeek, columnGap } from './alone.tsx';
import type { Beside } from './context.ts';
import { type Calendar, type Day, isEmpty, marksOf, noonOf, type View, weeksOf } from './days.ts';
import { OneDay } from './items.tsx';

/** Weeks under each other, and in each its seven days beside each other. A narrow page has the days alone. */
function Month({ data, beside }: { data: Calendar; beside: Beside }) {
  const { t, format } = useWords();
  const { width } = useTheme();
  const weeks = weeksOf(data.days);
  const [first] = weeks;
  if (width !== 'wide')
    return (
      <Card label={t('calendar.month.label')}>
        <Days data={data} beside={beside} />
      </Card>
    );
  return (
    <Card label={t('calendar.month.label')} body="flush">
      <Row gap={8} padX={16} padY={8}>
        {(first ?? []).map(({ date }) => (
          <Col key={date} grow>
            <Text size="tiny" weight={600} tone="faint">
              {format.day(noonOf(date)).split(' ')[0] ?? ''}
            </Text>
          </Col>
        ))}
      </Row>
      {weeks.map((week) => (
        <Stack key={week[0]?.date} gap={0}>
          <Rule />
          <Stack gap={8} padX={16} padY={12}>
            <AloneThisWeek days={week} beside={beside} />
            <Row gap={columnGap} align="start">
              {week.map((day) => (
                <Col key={day.date} grow>
                  <OneDay
                    day={day}
                    marks={marksOf(day.date, beside.zone, beside)}
                    beside={beside}
                    isCompact
                  />
                </Col>
              ))}
            </Row>
          </Stack>
        </Stack>
      ))}
    </Card>
  );
}

function Week({ days, beside }: { days: readonly Day[]; beside: Beside }) {
  return (
    <Cols min={200} gap={12}>
      {days.map((day) => (
        <Panel key={day.date}>
          <OneDay day={day} marks={marksOf(day.date, beside.zone, beside)} beside={beside} isWide />
        </Panel>
      ))}
    </Cols>
  );
}

/** Only the days on which something stands. */
function Days({ data, beside }: { data: Calendar; beside: Beside }) {
  const full = data.days.filter((day) => !isEmpty(day, marksOf(day.date, beside.zone, beside)));
  return (
    <Stack gap={16}>
      {full.map((day) => (
        <OneDay
          key={day.date}
          day={day}
          marks={marksOf(day.date, beside.zone, beside)}
          beside={beside}
          isWide
        />
      ))}
    </Stack>
  );
}

export function Grid({ view, data, beside }: { view: View; data: Calendar; beside: Beside }) {
  const { t } = useWords();
  switch (view) {
    case 'month':
      return <Month data={data} beside={beside} />;
    case 'week':
      return <Week days={data.days.slice(0, 7)} beside={beside} />;
    case 'list':
      return (
        <Card label={t('calendar.view.list')}>
          <Days data={data} beside={beside} />
        </Card>
      );
  }
}

/** What the marks of the lines mean. Each line says it in words too. */
export function Meaning() {
  const { t } = useWords();
  return (
    <Text size="small" tone="faint">
      {t('calendar.legend')}
    </Text>
  );
}
