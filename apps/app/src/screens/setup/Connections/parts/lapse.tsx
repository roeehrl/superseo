/** What will lapse: each access with a known end, the earliest first, and what stops then. */
import { Reading } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Card, Chip, Col, Empty, Link, List, ListRow, Row, Tag, Text } from '@superseo/ui';
import { type Connection, nameOf } from './connection.ts';

const { useGo } = screenHooks('Connections');

type Lapsing = Connection & { readonly lapse: NonNullable<Connection['lapse']> };

const lapsing = (connections: readonly Connection[]): readonly Lapsing[] =>
  connections
    .filter((one): one is Lapsing => one.lapse !== null)
    .sort((one, other) => one.lapse.at.localeCompare(other.lapse.at));

/** One that needs a person comes before one that renews itself, however early that is. */
export function firstLapse(connections: readonly Connection[]) {
  const all = lapsing(connections);
  const first = all.find(({ lapse }) => !lapse.renews_itself) ?? all[0];
  return first === undefined
    ? null
    : { connection: first, at: first.lapse.at, renews: first.lapse.renews_itself };
}

export function Lapses({
  connections,
  runway,
}: {
  connections: readonly Connection[];
  runway: Read<DataOf<'main', 'queue.runway_get'>>;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const rows = lapsing(connections);
  return (
    <Card
      title={t('connections.lapse.title')}
      body="flush"
      footer={
        <Row wrap gap={8}>
          <Text size="small">{t('connections.lapse.about')}</Text>
          <Link size="small" href={go.to('Main', {})}>
            {t('screen.Main')}
          </Link>
        </Row>
      }
    >
      <Reading read={runway}>
        {({ first_stop }) =>
          rows.length === 0 ? (
            <Empty icon="clock">{t('connections.lapse.none')}</Empty>
          ) : (
            <List label={t('connections.lapse.title')}>
              {rows.map((connection, index) => {
                const { id, lapse, used_for } = connection;
                const names = format.list(used_for.map(({ name }) => name));
                return (
                  <ListRow
                    key={id}
                    title={nameOf(connection)}
                    href={go.to('Connections', { connection: id })}
                    top
                    last={index === rows.length - 1}
                    lead={<Text size="small">{format.day(lapse.at)}</Text>}
                    meta={
                      <Col gap={4}>
                        <Text size="small" tone="dim">
                          {used_for.length === 0
                            ? t('connections.lapse.stops_none')
                            : lapse.renews_itself
                              ? t('connections.lapse.goes_on', { names })
                              : t('connections.lapse.stops', { names })}
                        </Text>
                        <Row wrap gap={8}>
                          {lapse.renews_itself ? <Tag>{t('connections.lapse.renews')}</Tag> : null}
                          {first_stop?.move.record?.id === id ? (
                            <Chip state="watch">{t('connections.lapse.first_stop')}</Chip>
                          ) : null}
                        </Row>
                      </Col>
                    }
                  />
                );
              })}
            </List>
          )
        }
      </Reading>
    </Card>
  );
}
