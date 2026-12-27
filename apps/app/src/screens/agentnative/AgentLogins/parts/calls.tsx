/** What a login did: its latest calls, their number for each hour, and by effect. The log keeps no bodies. */
import { effectWord, refusalWord } from '@superseo/i18n';
import { ListReading } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Card, Col, Facts, Link, List, ListRow, Row, Tag, Text } from '@superseo/ui';
import { Chart } from '@superseo/ui/charts';

const { useGo } = screenHooks('AgentLogins');

type CallList = DataOf<'main', 'mcp.call_list'>;
type Call = CallList['items'][number];
export type Calls = ReadPages<CallList>;

const outcomeWords = {
  ok: 'call.outcome.ok',
  released: 'call.outcome.released',
  pending_approval: 'call.outcome.pending_approval',
  needs_confirm: 'call.outcome.needs_confirm',
  refused: 'call.outcome.refused',
  failed: 'call.outcome.failed',
} as const satisfies Record<Call['outcome'], string>;

/** Its number for each hour, and by effect. Both are of every call that matches, whatever the list shows. */
export function CallCounts({ calls }: { calls: Calls }) {
  const { t, format, locale } = useWords();
  const { beside, readAt } = calls;
  if (beside?.counts == null || readAt === null) return null;
  const { counts, hours } = beside;
  const ran = hours.reduce((sum, hour) => sum + hour.ran, 0);
  const refused = hours.reduce((sum, hour) => sum + hour.refused, 0);
  const valuesOf = (kind: 'ran' | 'refused') =>
    hours.map((hour) => ({ x: new Date(hour.at).getTime(), y: hour[kind] }));
  const effects = [
    ...(['READ', 'WRITE', 'DANGER'] as const).map((effect) => ({
      key: effect,
      term: effectWord(locale, effect),
      value: format.number(counts.by_effect[effect]),
    })),
    { key: 'none', term: t('agentLogins.calls.no_operation'), value: format.number(counts.by_effect.none) },
    { key: 'refused', term: t('agentLogins.calls.refused'), value: format.number(counts.refused) },
    { key: 'waiting', term: t('agentLogins.calls.waiting'), value: format.number(counts.waiting) },
  ];
  return (
    <Row wrap align="start" gap={24}>
      <Col grow gap={8}>
        <Text weight={600}>{t('agentLogins.calls.by_hour')}</Text>
        <Chart
          label={t('agentLogins.calls.by_hour_says', { ran, refused })}
          height={120}
          series={[
            {
              id: 'ran',
              label: t('agentLogins.calls.ran'),
              kind: 'bar',
              tone: 'agent',
              values: valuesOf('ran'),
            },
            {
              id: 'refused',
              label: t('agentLogins.calls.refused'),
              kind: 'bar',
              tone: 'foul',
              values: valuesOf('refused'),
            },
          ]}
          x={{ format: (at) => format.time(new Date(at)) }}
          y={{ format: (count) => format.number(count), whole: true }}
          words={{ at: t('agentLogins.calls.hour'), gap: t('gap.not_in_yet') }}
          none={{ says: t('gap.not_in_yet') }}
          survey={{ from: [{ source: t('agentLogins.calls.source'), date: format.dateTime(readAt) }] }}
        />
      </Col>
      <Col gap={8}>
        <Text weight={600}>{t('agentLogins.calls.by_effect')}</Text>
        <Facts items={effects} termWidth={128} />
      </Col>
    </Row>
  );
}

function CallRow({ call, last }: { call: Call; last: boolean }) {
  const { t, format, locale } = useWords();
  const outcome = t(outcomeWords[call.outcome]);
  return (
    <ListRow
      title={call.operation ?? call.tool}
      last={last}
      lead={
        <Text size="tiny" tone="faint" face="mono">
          {format.time(call.at)}
        </Text>
      }
      meta={
        <Text size="small" tone={call.outcome === 'refused' || call.outcome === 'failed' ? 'foul' : 'dim'}>
          {call.refusal === null ? outcome : `${outcome}: ${refusalWord(locale, call.refusal.reason)}`}
        </Text>
      }
      trail={call.effect === null ? null : <Tag>{effectWord(locale, call.effect)}</Tag>}
    />
  );
}

export function LastCalls({ calls }: { calls: Calls }) {
  const { t } = useWords();
  const go = useGo();
  return (
    <Card
      title={t('agentLogins.calls.title')}
      body="flush"
      footer={
        <Row wrap gap={8}>
          <Text size="small">{t('agentLogins.calls.no_bodies')}</Text>
          <Link size="small" href={go.to('AccessLog')}>
            {t('agentLogins.calls.log')}
          </Link>
        </Row>
      }
    >
      <ListReading
        read={calls}
        empty={
          <Col pad={16}>
            <Text tone="dim">{t('agentLogins.calls.none')}</Text>
          </Col>
        }
      >
        {(items) => (
          <List label={t('agentLogins.calls.title')}>
            {items.map((call, index) => (
              <CallRow key={call.id} call={call} last={index === items.length - 1} />
            ))}
          </List>
        )}
      </ListReading>
    </Card>
  );
}
