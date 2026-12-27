/** Around the table: what the providers announced with a date, and how old the keys are. */
import { screenHooks, useWords } from '@superseo/screens/define';
import { Card, Chip, Col, Cols, Empty, Link, Progress, Row, Text } from '@superseo/ui';
import { type Connector, type DatedChange, dot, nameOf } from './connector.ts';

const { useGo } = screenHooks('AdminConnectors');

function Change({ change }: { change: DatedChange }) {
  const { t, format } = useWords();
  const { key, date, when, days_left, is_near } = change;
  const left =
    days_left === 0
      ? t('adminConnectors.dated.today')
      : t('adminConnectors.dated.left_days', { count: days_left });
  return (
    <Col gap={4} anchor={`change-${key}`} label={change.change}>
      <Row wrap gap={8}>
        <Text size="small" tone="dim">
          {[date === null ? when : format.date(date), left].join(dot)}
        </Text>
        {is_near ? <Chip state="watch">{t('adminConnectors.dated.near')}</Chip> : null}
      </Row>
      <Text weight={600}>{change.change}</Text>
      <Text size="small" tone="dim">
        {change.platform_does}
      </Text>
    </Col>
  );
}

export function DatedChanges({ changes }: { changes: readonly DatedChange[] }) {
  const { t } = useWords();
  return (
    <Card
      title={t('adminConnectors.dated.title')}
      note={t('adminConnectors.dated.about')}
      level={2}
      anchor="dated-changes"
    >
      {changes.length === 0 ? (
        <Empty icon="calendar">{t('adminConnectors.dated.none')}</Empty>
      ) : (
        <Cols min={280} gap={20}>
          {changes.map((change) => (
            <Change key={change.key} change={change} />
          ))}
        </Cols>
      )}
    </Card>
  );
}

const year = 365;

export function KeyAges({ connectors }: { connectors: readonly Connector[] }) {
  const { t, format } = useWords();
  const go = useGo();
  const held = connectors
    .flatMap((one) =>
      one.key.age_days === null || one.key.replace_by === null
        ? []
        : [
            {
              id: one.id,
              name: nameOf(one),
              age: one.key.age_days,
              due: one.key.is_due,
              by: one.key.replace_by,
            },
          ],
    )
    .sort((one, other) => one.by.localeCompare(other.by));
  const [first] = held;
  return (
    <Card
      title={t('adminConnectors.age.title')}
      note={t('adminConnectors.age.about')}
      level={2}
      footer={
        <Col gap={4}>
          <Link href={go.to('AdminRecords', { part: 'audit' })}>{t('adminConnectors.age.log')}</Link>
          <Link href={go.to('AdminOperations', {})}>{t('adminConnectors.age.jobs')}</Link>
        </Col>
      }
    >
      {first === undefined ? (
        <Text tone="dim">{t('adminConnectors.age.none')}</Text>
      ) : (
        <Col gap={12}>
          {held.map(({ id, name, age, due }) => {
            const said = t('adminConnectors.age.days', { count: age });
            return (
              <Col key={id} gap={4}>
                <Row justify="spread" gap={8}>
                  <Text size="small">{name}</Text>
                  <Text size="small" tone="dim">
                    {said}
                  </Text>
                </Row>
                <Progress label={name} share={age / year} value={said} state={due ? 'watch' : 'plain'} />
              </Col>
            );
          })}
          <Text size="small" tone="dim">
            {t('adminConnectors.age.first', { name: first.name, at: format.date(first.by) })}
          </Text>
        </Col>
      )}
    </Card>
  );
}
