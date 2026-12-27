/** Provider connections card for Onboard5Connect (18a §7.6, §14 row 27). */
import { ActAnswer, ActButton } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Chip,
  Col,
  Empty,
  Field,
  Input,
  Link,
  List,
  ListRow,
  Note,
  Row,
  Stack,
  Tag,
  Text,
} from '@superseo/ui';
import { useState } from 'react';

const { useAct, useGo } = screenHooks('Onboard5Connect');

type CatalogEntry = DataOf<'main', 'connection.catalog'>['providers'][number];
type Connection = DataOf<'main', 'connection.list'>['items'][number];

const stateKey = {
  connecting: 'onboard5Connect.connections.connecting',
  healthy: 'onboard5Connect.connections.connected',
  degraded: 'onboard5Connect.connections.degraded',
  lost: 'onboard5Connect.connections.lost',
  paused: 'onboard5Connect.connections.paused',
  removed: 'onboard5Connect.connections.lost',
} as const;

const stateTone = {
  connecting: 'sea',
  healthy: 'fair',
  degraded: 'watch',
  lost: 'foul',
  paused: 'plain',
  removed: 'foul',
} as const;

export function ConnectionsCard({
  providers,
  connections,
}: {
  providers: readonly CatalogEntry[];
  connections: readonly Connection[];
}) {
  const { t } = useWords();
  const go = useGo();
  const [hosts, setHosts] = useState<Readonly<Record<string, string>>>({});
  const [secretValues, setSecretValues] = useState<Readonly<Record<string, Record<string, string>>>>({});

  const connect = useAct('connection.connect', {
    refresh: ['connection.list', 'connection.catalog', 'queue.runway_get'],
    forgets: true,
    onDone: () => {
      setSecretValues({});
    },
  });

  const byProvider = new Map<string, Connection>();
  for (const conn of connections) byProvider.set(conn.provider, conn);
  const connectedCount = providers.filter((p) => byProvider.get(p.provider)?.state === 'healthy').length;
  const connectionsWay = go.way('Connections');

  return (
    <Card
      title={t('onboard5Connect.connections.title')}
      level={2}
      note={t('onboard5Connect.connections.note', { connected: connectedCount, total: providers.length })}
      body="flush"
      footer={t('onboard5Connect.connections.footer')}
    >
      <Stack gap={0}>
        <ActAnswer
          act={connect}
          label={t('onboard5Connect.connections.connect')}
          done={t('onboard5Connect.connections.connected_ok')}
        />
        {connect.now.state === 'ok' && connect.now.data.consent !== null ? (
          <Col pad={16}>
            <Note state="sea" title={t('onboard5Connect.connections.consent_note')}>
              <Link href={connect.now.data.consent.url}>{t('onboard5Connect.connections.consent_open')}</Link>
            </Note>
          </Col>
        ) : null}

        {providers.length === 0 ? (
          <Col pad={16}>
            <Empty icon="plug">{t('onboard5Connect.connections.empty')}</Empty>
          </Col>
        ) : (
          <List label={t('onboard5Connect.connections.title')}>
            {providers.map((entry, index) => {
              const existing = byProvider.get(entry.provider) ?? null;
              const providerHost = hosts[entry.provider] ?? '';
              const fieldMap = secretValues[entry.provider] ?? {};
              const needsAction = existing === null;
              const isBroken =
                existing !== null && (existing.state === 'degraded' || existing.state === 'lost');
              const canConnect =
                entry.unavailable === null &&
                (!entry.asks.needs_host || providerHost.trim() !== '') &&
                entry.asks.fields.every((f) => !f.required || (fieldMap[f.name] ?? '').trim() !== '');

              return (
                <ListRow
                  key={entry.provider}
                  anchor={`connection-${entry.provider}`}
                  top
                  last={index === providers.length - 1}
                  title={entry.name}
                  meta={
                    <Row gap={6} wrap>
                      {existing !== null ? (
                        <Chip state={stateTone[existing.state]}>{t(stateKey[existing.state])}</Chip>
                      ) : (
                        <Chip state="magenta">{t('onboard5Connect.connections.needs_you')}</Chip>
                      )}
                      {existing?.external_name ? (
                        <Text size="small" tone="dim">
                          {existing.external_name}
                        </Text>
                      ) : null}
                    </Row>
                  }
                  trail={
                    existing !== null ? (
                      <Button
                        label={t('onboard5Connect.manage')}
                        name={t('onboard5Connect.manage_one', { name: entry.name })}
                        size="small"
                        {...connectionsWay}
                      />
                    ) : null
                  }
                >
                  <Stack gap={12}>
                    <Row gap={16} wrap align="start">
                      <Col gap={4} grow>
                        <Text size="tiny" face="mono" tone="faint">
                          {t('onboard5Connect.connections.what_for')}
                        </Text>
                        <Text size="small">
                          {[...entry.gives.reads, ...entry.gives.writes.map((w) => w.what)].join(', ')}
                        </Text>
                      </Col>
                      {entry.asks.scopes.length > 0 ? (
                        <Col gap={4} grow>
                          <Text size="tiny" face="mono" tone="faint">
                            {t('onboard5Connect.connections.asks')}
                          </Text>
                          <Row gap={4} wrap>
                            {entry.asks.scopes.map((scope) => (
                              <Tag key={scope}>{scope}</Tag>
                            ))}
                          </Row>
                        </Col>
                      ) : null}
                    </Row>

                    {isBroken ? (
                      <Note state="watch" title={t('onboard5Connect.connections.reconnect_note')} />
                    ) : null}

                    {needsAction && entry.unavailable === null ? (
                      <Stack gap={8}>
                        {entry.asks.needs_host ? (
                          <Field label={t('onboard5Connect.connections.host_label')}>
                            <Input
                              anchor={`connect-host-${entry.provider}`}
                              value={providerHost}
                              onChange={(val) => setHosts((prev) => ({ ...prev, [entry.provider]: val }))}
                              placeholder={t('onboard5Connect.connections.host_placeholder')}
                            />
                          </Field>
                        ) : null}
                        {entry.asks.fields.length > 0 ? (
                          <Row gap={8} wrap align="end">
                            {entry.asks.fields.map((field) => (
                              <Col key={field.name} grow>
                                <Field label={field.label}>
                                  <Input
                                    anchor={`connect-field-${entry.provider}-${field.name}`}
                                    value={fieldMap[field.name] ?? ''}
                                    secret={field.secret}
                                    onChange={(val) =>
                                      setSecretValues((prev) => ({
                                        ...prev,
                                        [entry.provider]: {
                                          ...(prev[entry.provider] ?? {}),
                                          [field.name]: val,
                                        },
                                      }))
                                    }
                                  />
                                </Field>
                              </Col>
                            ))}
                          </Row>
                        ) : null}
                        <Row>
                          <ActButton
                            act={connect}
                            input={{
                              provider: entry.provider,
                              ...(entry.asks.needs_host && providerHost.trim() !== ''
                                ? { host: providerHost.trim() }
                                : {}),
                              ...(Object.keys(fieldMap).length > 0 ? { values: fieldMap } : {}),
                            }}
                            label={
                              entry.asks.needs_host
                                ? t('onboard5Connect.connections.continue_server')
                                : t('onboard5Connect.connections.connect_one', { name: entry.name })
                            }
                            kind="ink"
                            size="small"
                            anchor={`connect-btn-${entry.provider}`}
                            disabled={!canConnect}
                            elsewhere
                          />
                        </Row>
                      </Stack>
                    ) : null}
                  </Stack>
                </ListRow>
              );
            })}
          </List>
        )}
      </Stack>
    </Card>
  );
}
