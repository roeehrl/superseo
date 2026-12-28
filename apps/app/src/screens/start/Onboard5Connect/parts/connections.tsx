/** Provider connections card for Onboard5Connect (18a §7.6, §14 row 27). */
import { ActAnswer, ActButton, ListReading } from '@superseo/screens/answer';
import type { Read, ReadPages } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Outside } from '@superseo/screens/records';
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
type ConnectionPage = DataOf<'main', 'connection.list'>;
type Connection = ConnectionPage['items'][number];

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

const needsKey = {
  reconnect: 'onboard5Connect.connections.needs.reconnect',
  attention: 'onboard5Connect.connections.needs.attention',
  finish_connecting: 'onboard5Connect.connections.needs.finish_connecting',
  resume: 'onboard5Connect.connections.needs.resume',
} as const satisfies Record<NonNullable<Connection['needs']>, string>;

const apiParen = /\s*\([^)]*`[^`]+`[^)]*\)/g;
const backticks = /`([^`]+)`/g;

/** Removes raw parenthetical API method names from capability copy while keeping readable text. */
function plainCapabilityText(text: string): string {
  return text.replace(apiParen, '').replace(backticks, '$1').replace(/\s+/g, ' ').trim();
}

function hostCopyOf(provider: string) {
  if (provider === 'chrome_web_store') {
    return {
      label: 'onboard5Connect.connections.cws_host_label',
      placeholder: 'onboard5Connect.connections.cws_host_placeholder',
      hint: 'onboard5Connect.connections.cws_host_hint',
      button: 'onboard5Connect.connections.cws_continue',
    } as const;
  }
  return {
    label: 'onboard5Connect.connections.host_label',
    placeholder: 'onboard5Connect.connections.host_placeholder',
    hint: null,
    button: 'onboard5Connect.connections.continue_server',
  } as const;
}

type PlanData = DataOf<'main', 'plan.get'>;

export function ConnectionsCard({
  providers,
  connectionsRead,
  connectionsAll,
  planRead,
}: {
  providers: readonly CatalogEntry[];
  connectionsRead: ReadPages<ConnectionPage>;
  connectionsAll: boolean;
  planRead: Read<PlanData>;
}) {
  const { t } = useWords();
  const go = useGo();
  const [hosts, setHosts] = useState<Readonly<Record<string, string>>>({});
  const [secretValues, setSecretValues] = useState<Readonly<Record<string, Record<string, string>>>>({});

  const connect = useAct('connection.connect', {
    refresh: ['connection.list', 'connection.catalog', 'queue.runway_get'],
    forgets: true,
    onDone: (_data, input) => {
      setSecretValues((prev) => {
        if (!(input.provider in prev)) return prev;
        const next = { ...prev };
        delete next[input.provider];
        return next;
      });
    },
  });
  const reconnect = useAct('connection.reconnect', {
    refresh: ['connection.list', 'connection.catalog', 'queue.runway_get'],
    forgets: true,
  });

  const byProvider = new Map<string, Connection>();
  if (connectionsRead.state === 'ready') {
    for (const conn of connectionsRead.items) byProvider.set(conn.provider, conn);
  }
  const connectedCount = connectionsAll
    ? providers.filter((p) => byProvider.get(p.provider)?.state === 'healthy').length
    : null;
  const connectionsWay = go.way('Connections');
  const outsideEntries = connectionsRead.state === 'ready' ? connectionsRead.outside : [];
  const waitingPlanItems =
    planRead.state === 'ready'
      ? planRead.data.items.filter(
          (item) =>
            (item.state === 'accepted' || item.state === 'proposed') &&
            (item.needs_new_connection || item.gate_state !== 'open'),
        )
      : [];
  const waitingForProvider = (entry: CatalogEntry) => {
    const tokens = [entry.provider.replaceAll('_', ' ').toLowerCase(), entry.name.toLowerCase()];
    return waitingPlanItems.filter((item) => {
      const text = [
        item.blocked_on ?? '',
        ...item.gates.map((g) => g.says),
        ...item.gates.map((g) => g.needs ?? ''),
      ]
        .join(' ')
        .toLowerCase();
      return tokens.some((tok) => tok !== '' && text.includes(tok));
    });
  };

  const renderProviders = () =>
    providers.length === 0 ? (
      <Col pad={16}>
        <Empty icon="plug">{t('onboard5Connect.connections.empty')}</Empty>
      </Col>
    ) : (
      <List label={t('onboard5Connect.connections.title')}>
        {providers.map((entry, index) => {
          const existing = byProvider.get(entry.provider) ?? null;
          const waitingForThis = waitingForProvider(entry);
          const isOptional = planRead.state === 'ready' && waitingForThis.length === 0;
          const providerHost = hosts[entry.provider] ?? '';
          const fieldMap = secretValues[entry.provider] ?? {};
          const needsAction = existing === null;
          const isBroken = existing !== null && (existing.state === 'degraded' || existing.state === 'lost');
          const matchingOutside =
            existing !== null
              ? outsideEntries.filter(
                  (o) =>
                    o.source === existing.id ||
                    o.source.includes(existing.id) ||
                    o.source === existing.provider ||
                    o.source === existing.label,
                )
              : [];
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
                    <Chip state={isOptional ? 'plain' : 'magenta'}>
                      {t(
                        isOptional
                          ? 'onboard5Connect.connections.optional'
                          : 'onboard5Connect.connections.needs_you',
                      )}
                    </Chip>
                  )}
                  {isOptional && existing !== null ? (
                    <Tag look="plain">{t('onboard5Connect.connections.optional')}</Tag>
                  ) : null}
                  {existing?.external_name ? (
                    <Text size="small" tone="dim">
                      {existing.external_name}
                    </Text>
                  ) : null}
                </Row>
              }
              trail={
                existing !== null ? (
                  <Row gap={8} wrap>
                    {isBroken && entry.unavailable === null ? (
                      <ActButton
                        act={reconnect}
                        input={{ connection_id: existing.id }}
                        label={t('onboard5Connect.connections.reconnect')}
                        name={t('onboard5Connect.connections.reconnect_one', { name: entry.name })}
                        kind="ink"
                        size="small"
                        anchor={`reconnect-btn-${entry.provider}`}
                        elsewhere
                      />
                    ) : null}
                    <Button
                      label={t('onboard5Connect.manage')}
                      name={t('onboard5Connect.manage_one', { name: entry.name })}
                      size="small"
                      {...connectionsWay}
                    />
                  </Row>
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
                      {[...entry.gives.reads, ...entry.gives.writes.map((w) => w.what)]
                        .map(plainCapabilityText)
                        .filter((line) => line !== '')
                        .join(', ')}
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

                {waitingForThis.length > 0 ? (
                  <Text size="small" tone="dim">
                    {t('onboard5Connect.connections.waiting_for', {
                      items: waitingForThis.map((item) => item.title).join(', '),
                    })}
                  </Text>
                ) : null}

                {isBroken || existing?.needs != null || matchingOutside.length > 0 ? (
                  <Note
                    state={isBroken ? 'watch' : 'plain'}
                    title={
                      existing?.needs != null
                        ? t(needsKey[existing.needs])
                        : t('onboard5Connect.connections.reconnect_note')
                    }
                  >
                    {matchingOutside.length > 0 ? (
                      <Stack gap={4}>
                        {matchingOutside.map((o) => (
                          <Outside key={`${o.source}-${o.read_at}`} text={o} short />
                        ))}
                      </Stack>
                    ) : null}
                  </Note>
                ) : null}

                {entry.unavailable !== null ? (
                  <Note state="plain">
                    {t('onboard5Connect.connections.unavailable', { reason: entry.unavailable })}
                  </Note>
                ) : null}

                {needsAction && entry.unavailable === null ? (
                  <Stack gap={8}>
                    {entry.asks.needs_host
                      ? (() => {
                          const hostCopy = hostCopyOf(entry.provider);
                          return (
                            <Field
                              label={t(hostCopy.label)}
                              hint={hostCopy.hint !== null ? t(hostCopy.hint) : undefined}
                            >
                              <Input
                                anchor={`connect-host-${entry.provider}`}
                                value={providerHost}
                                onChange={(val) => setHosts((prev) => ({ ...prev, [entry.provider]: val }))}
                                placeholder={t(hostCopy.placeholder)}
                              />
                            </Field>
                          );
                        })()
                      : null}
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
                            ? t(hostCopyOf(entry.provider).button)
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
    );

  return (
    <Card
      title={t('onboard5Connect.connections.title')}
      level={2}
      note={
        connectedCount !== null
          ? t('onboard5Connect.connections.note', { connected: connectedCount, total: providers.length })
          : connectionsRead.state === 'loading' || (connectionsRead.state === 'ready' && !connectionsAll)
            ? t('onboard5Connect.connections.note_loading')
            : undefined
      }
      body="flush"
      footer={t('onboard5Connect.connections.footer')}
    >
      <Stack gap={0}>
        <ActAnswer
          act={connect}
          label={t('onboard5Connect.connections.connect')}
          done={t('onboard5Connect.connections.connected_ok')}
        />
        <ActAnswer
          act={reconnect}
          label={t('onboard5Connect.connections.reconnect')}
          done={t('onboard5Connect.connections.reconnected_ok')}
        />
        {reconnect.now.state === 'ok' && reconnect.now.data.consent !== null ? (
          <Col pad={16}>
            <Note state="sea" title={t('onboard5Connect.connections.consent_note')}>
              <Link href={reconnect.now.data.consent.url}>
                {t('onboard5Connect.connections.consent_open')}
              </Link>
            </Note>
          </Col>
        ) : null}
        {connect.now.state === 'ok' && connect.now.data.consent !== null ? (
          <Col pad={16}>
            <Note state="sea" title={t('onboard5Connect.connections.consent_note')}>
              <Link href={connect.now.data.consent.url}>{t('onboard5Connect.connections.consent_open')}</Link>
            </Note>
          </Col>
        ) : null}

        <ListReading read={connectionsRead} empty={renderProviders()}>
          {() => renderProviders()}
        </ListReading>
      </Stack>
    </Card>
  );
}
