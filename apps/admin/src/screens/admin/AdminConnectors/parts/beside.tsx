/** Around the table: what the providers announced with a date, and how old the keys are. */
import { screenHooks, useWords } from '@superseo/screens/define';
import { Card, Chip, Col, Cols, Empty, Link, Mono, Progress, Row, Stack, Text, useTheme } from '@superseo/ui';
import { View } from 'react-native';
import { type Connector, type DatedChange, dot, nameOf } from './connector.ts';

const { useGo } = screenHooks('AdminConnectors');

function renderInlineCode(text: string, size: 'small' | 'body', weight?: 600) {
  const parts = text.split(/(`[^`]+`)/g);
  if (parts.length === 1) return text;
  return parts.map((part, index) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
      return (
        <Mono key={`${index}-${part}`} size={size === 'body' ? 'control' : 'tiny'} weight={weight}>
          {part.slice(1, -1)}
        </Mono>
      );
    }
    return part;
  });
}

function Timeline({ changes }: { changes: readonly DatedChange[] }) {
  const { format } = useWords();
  const { colors } = useTheme();
  const ordered = [...changes].sort((a, b) => a.days_left - b.days_left);
  const maxDays = Math.max(1, ...ordered.map(({ days_left }) => days_left));
  return (
    <Col gap={8} aria-hidden>
      <View style={{ height: 22, justifyContent: 'center', position: 'relative' }}>
        <View
          style={{
            position: 'absolute',
            start: 6,
            end: 6,
            height: 2,
            backgroundColor: colors.line2,
          }}
        />
        {ordered.map(({ key, days_left, is_near }) => {
          const pct = Math.min(100, Math.max(0, (days_left / maxDays) * 100));
          return (
            <View
              key={key}
              style={{
                position: 'absolute',
                start: `${pct}%`,
                marginStart: -5,
                width: 10,
                height: 10,
                borderRadius: 5,
                borderWidth: 2,
                borderColor: colors.card,
                backgroundColor: is_near ? colors.watchFill : colors.ink3,
              }}
            />
          );
        })}
      </View>
      <Row justify="spread" gap={8}>
        <Text size="tiny" face="mono" tone="faint">
          {ordered[0]?.date === null || ordered[0]?.date === undefined
            ? (ordered[0]?.when ?? '')
            : format.date(ordered[0].date)}
        </Text>
        <Text size="tiny" face="mono" tone="faint">
          {ordered.at(-1)?.date === null || ordered.at(-1)?.date === undefined
            ? (ordered.at(-1)?.when ?? '')
            : format.date(ordered.at(-1)?.date ?? '')}
        </Text>
      </Row>
    </Col>
  );
}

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
      <Text weight={600}>{renderInlineCode(change.change, 'body', 600)}</Text>
      <Text size="small" tone="dim">
        {renderInlineCode(change.platform_does, 'small')}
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
        <Stack gap={16}>
          <Timeline changes={changes} />
          <Cols min={280} gap={20}>
            {changes.map((change) => (
              <Change key={change.key} change={change} />
            ))}
          </Cols>
        </Stack>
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
