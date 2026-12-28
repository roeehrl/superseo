/** The one connection that needs a person: what stopped, what waits for it, what goes on, and the repair. */

import { stateWord } from '@superseo/i18n';
import { Reading } from '@superseo/screens/answer';
import type { OutsideTexts } from '@superseo/screens/data';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Outside } from '@superseo/screens/records';
import { Card, Chip, Col, MainAside, Note, Panel, Text, Timeline } from '@superseo/ui';
import { type Connection, type ConnectionDetail, colourOf, nameOf, type Provider } from './connection.ts';
import { RepairForm } from './credential.tsx';

const { useRead } = screenHooks('Connections');

const titles = {
  connecting: 'connections.needs.connecting',
  degraded: 'connections.needs.degraded',
  lost: 'connections.needs.lost',
} as const;

/** What the provider itself said, which is text from outside. */
export function Said({ connection, outside }: { connection: Connection; outside: OutsideTexts }) {
  return outside
    .filter(({ source }) => source === `connection:${connection.id}`)
    .map((text) => <Outside key={text.text} text={text} />);
}

export function Happened({ detail, outside }: { detail: ConnectionDetail; outside: OutsideTexts }) {
  const { t, format, locale } = useWords();
  const { work, state } = detail;
  const waiting = [
    ...work.waiting_streams.map(({ name }) => name),
    ...work.waiting_tasks.map(({ title }) => title),
  ];
  const running = work.running_streams.map(({ name }) => name);
  return (
    <Timeline
      label={t('connections.needs.happened')}
      items={[
        ...(detail.last_ok_at === null
          ? []
          : [
              {
                key: 'ok',
                when: format.dateTime(detail.last_ok_at),
                title: t('connections.needs.last_ok'),
                state: 'fair' as const,
                stateLabel: stateWord(locale, 'connections', 'healthy'),
              },
            ]),
        {
          key: 'stopped',
          when: format.dateTime(detail.state_at),
          title: t(state === 'connecting' ? 'connections.needs.began' : 'connections.needs.stopped'),
          state: state === 'connecting' ? ('watch' as const) : ('foul' as const),
          stateLabel: stateWord(locale, 'connections', state),
          detail: (
            <Col gap={8}>
              {state === 'connecting' && detail.consent_expires_at !== null ? (
                <Text size="small" tone="dim">
                  {t('connections.needs.consent_until', { at: format.time(detail.consent_expires_at) })}
                </Text>
              ) : null}
              <Said connection={detail} outside={outside} />
            </Col>
          ),
        },
        {
          key: 'now',
          when: t('connections.needs.now'),
          title:
            waiting.length === 0
              ? t('connections.needs.nothing_waits')
              : t('connections.needs.waits', { count: waiting.length }),
          detail: (
            <Col gap={4}>
              {waiting.map((name) => (
                <Text key={name} size="small">
                  {name}
                </Text>
              ))}
              {running.length === 0 ? null : (
                <Text size="small" tone="dim">
                  {t('connections.needs.goes_on', { names: format.list(running) })}
                </Text>
              )}
            </Col>
          ),
        },
      ]}
    />
  );
}

/** The form that connects it again. Beside it stands why nobody can, where that is so. */
export function Repair({ detail, provider }: { detail: ConnectionDetail; provider: Provider | undefined }) {
  const { t } = useWords();
  const isNew = detail.state === 'connecting';
  const title = t(isNew ? 'connections.needs.finish' : 'connections.needs.repair');
  if (provider === undefined) return null;
  return (
    <Panel anchor="repair" label={title} gap={12}>
      <Text weight={600}>{title}</Text>
      {detail.state === 'degraded' ? <Text size="small">{t('connections.needs.attention')}</Text> : null}
      {provider.unavailable === null ? (
        <RepairForm connection={detail} provider={provider} />
      ) : (
        <Note title={provider.unavailable} />
      )}
    </Panel>
  );
}

export function NeedsYou({
  connection,
  provider,
}: {
  connection: Connection;
  provider: Provider | undefined;
}) {
  const { t, locale } = useWords();
  const read = useRead('connection.get', { connection_id: connection.id }, { events: ['connection.*'] });
  const { state } = connection;
  const minutes = read.state === 'ready' ? read.data.work.repair?.minutes : undefined;
  return (
    <Card
      title={
        state in titles
          ? t(titles[state as keyof typeof titles], { name: nameOf(connection) })
          : nameOf(connection)
      }
      note={minutes === undefined ? undefined : t('connections.needs.minutes', { count: minutes })}
      level={2}
      edge={state === 'lost' ? 'foul' : 'line'}
      actions={<Chip state={colourOf[state]}>{stateWord(locale, 'connections', state)}</Chip>}
    >
      <Reading read={read}>
        {(detail) => (
          <MainAside width="wide" aside={<Repair detail={detail} provider={provider} />}>
            <Happened detail={detail} outside={read.outside} />
          </MainAside>
        )}
      </Reading>
    </Card>
  );
}
