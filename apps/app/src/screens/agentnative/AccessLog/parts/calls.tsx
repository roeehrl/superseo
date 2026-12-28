/** Every call through the connector, the reads too. The log keeps no bodies. */
import { effectWord, levelWord } from '@superseo/i18n';
import { ListReading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Card, Col, Empty, Link, List, ListRow, Row, Tag, Text } from '@superseo/ui';
import { type Actor, type AuditRow, outcomeWords } from './filter.ts';
import { refusalWords } from './one.tsx';

const { useReadPages, useGo } = screenHooks('AccessLog');

type Call = DataOf<'main', 'mcp.call_list'>['items'][number];

export function CodingAgentCalls({
  from,
  actor,
  outcome,
  operation,
  events,
  isOwn = false,
}: {
  from: string;
  actor: Actor | null;
  outcome: AuditRow['outcome'] | null;
  operation: string | null;
  events: Parameters<typeof useReadPages>[2]['events'];
  /** They are those of the person's own logins alone. */
  isOwn?: boolean;
}) {
  const { t } = useWords();
  // Any other choice leaves no call of a coding agent, or is one that this log is not kept by.
  const isAsked = actor === null || actor.by === 'login' || actor.value === 'person_agent';
  const calls = useReadPages(
    'mcp.call_list',
    isAsked
      ? {
          from,
          limit: 20,
          ...(actor?.by === 'login' ? { login_id: actor.value } : {}),
          ...(outcome === null ? {} : { outcome }),
          ...(operation === null ? {} : { operation }),
        }
      : null,
    { events },
  );
  if (!isAsked) return null;
  const counts = calls.beside?.counts ?? null;
  return (
    <Card
      title={t(isOwn ? 'accessLog.own.calls' : 'accessLog.calls.title')}
      note={counts === null ? undefined : t('accessLog.calls.note', { count: counts.total })}
      level={2}
      body="flush"
      anchor="calls"
      footer={
        counts === null || counts.refused + counts.waiting === 0 ? undefined : (
          <Row wrap gap={12}>
            {counts.refused === 0 ? null : (
              <Text size="small">{t('accessLog.calls.refused', { count: counts.refused })}</Text>
            )}
            {counts.waiting === 0 ? null : (
              <Text size="small">{t('accessLog.calls.waiting', { count: counts.waiting })}</Text>
            )}
          </Row>
        )
      }
    >
      <ListReading
        read={calls}
        empty={
          <Empty>
            {t(
              actor !== null || outcome !== null || operation !== null
                ? 'accessLog.calls.none_match'
                : isOwn
                  ? 'accessLog.own.none'
                  : 'accessLog.calls.none',
            )}
          </Empty>
        }
      >
        {(items) => (
          <List label={t('accessLog.calls.title')}>
            {items.map((call, index) => (
              <CallRow key={call.id} call={call} last={index === items.length - 1} />
            ))}
          </List>
        )}
      </ListReading>
    </Card>
  );
}

function CallRow({ call, last }: { call: Call; last: boolean }) {
  const { t, format, locale } = useWords();
  const go = useGo();
  const outcome = t(outcomeWords[call.outcome]);
  const who = [
    call.person?.name ?? null,
    call.client,
    call.level === null ? null : levelWord(locale, call.level),
    t('accessLog.calls.took', { ms: format.number(call.duration_ms) }),
  ];
  return (
    <ListRow
      title={call.operation ?? call.tool}
      anchor={`call-${call.id}`}
      last={last}
      lead={
        <Text size="tiny" tone="faint" face="mono">
          {format.dateTime(call.at)}
        </Text>
      }
      meta={
        <Col gap={2}>
          <Text size="small" tone="dim">
            {who.filter((one) => one !== null).join(' · ')}
          </Text>
          <Text size="small" tone={call.outcome === 'refused' || call.outcome === 'failed' ? 'foul' : 'dim'}>
            {call.refusal === null ? outcome : `${outcome}: ${t(refusalWords[call.refusal.reason])}`}
          </Text>
        </Col>
      }
      trail={
        <Row gap={8}>
          {call.login_id === null ? (
            <Text size="small" tone="dim">
              {t('accessLog.calls.script')}
            </Text>
          ) : (
            <Link href={go.to('AgentLogins', { login: call.login_id })}>{t('accessLog.calls.login')}</Link>
          )}
          <Tag>
            {call.effect === null ? t('accessLog.calls.no_operation') : effectWord(locale, call.effect)}
          </Tag>
        </Row>
      }
    />
  );
}
