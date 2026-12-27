/** The same days as a month, as a week and as a list. */
import { useWords } from '@superseo/screens/define';
import { Card, Cols, Panel, Stack, Table, Text } from '@superseo/ui';
import type { Beside } from './context.ts';
import { type Calendar, type Day, isEmpty, marksOf, noonOf, type View, weeksOf } from './days.ts';
import { OneDay } from './items.tsx';

const wordsOf = (day: Day | undefined): string =>
  day === undefined ? '' : [...day.tasks, ...day.leaving].map(({ title }) => title).join(', ');

function Month({ data, beside }: { data: Calendar; beside: Beside }) {
  const { t, format } = useWords();
  const weeks = weeksOf(data.days);
  const [first] = weeks;
  return (
    <Table
      label={t('calendar.month.label')}
      minWidth={980}
      rows={weeks}
      keyOf={([day]) => day?.date ?? ''}
      columns={(first ?? []).map(({ date }, place) => ({
        key: String(place),
        head: format.day(noonOf(date)).split(' ')[0] ?? '',
        text: (week: readonly Day[]) => wordsOf(week[place]),
        cell: (week: readonly Day[]) => {
          const day = week[place];
          return day === undefined ? null : (
            <OneDay day={day} marks={marksOf(day.date, beside.zone, beside)} beside={beside} />
          );
        },
      }))}
    />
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
