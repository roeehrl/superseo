/** The platform's own app at each provider, and the providers where it has none. */
import { screenHooks, useWords } from '@superseo/screens/define';
import { Button, Card, Chip, Col, Empty, Icon, Row, Table, Text } from '@superseo/ui';
import {
  type Connector,
  type ConnectorList,
  colourOf,
  dot,
  nameOf,
  needsNoKey,
  stateWords,
} from './connector.ts';
import { FirstQuota } from './quota.tsx';

const { useGo } = screenHooks('AdminConnectors');

export function Health({ connector }: { connector: Connector }) {
  const { t, format } = useWords();
  const { state, last_check_ms, last_checked_at } = connector;
  const said = [
    ...(last_check_ms === null ? [] : [t('adminConnectors.health.ms', { ms: format.number(last_check_ms) })]),
    ...(last_checked_at === null
      ? []
      : [t('adminConnectors.health.checked', { at: format.dateTime(last_checked_at) })]),
  ];
  return (
    <Col gap={4}>
      <Row>
        <Chip state={colourOf[state]}>{t(stateWords[state])}</Chip>
      </Row>
      {said.length === 0 ? null : (
        <Text size="small" tone="faint">
          {said.join(dot)}
        </Text>
      )}
    </Col>
  );
}

/** Whether a key is there and how old it is. Nothing here could show the key: no answer holds it. */
export function KeyState({ connector: { key } }: { connector: Connector }) {
  const { t, format } = useWords();
  if (needsNoKey(key))
    return (
      <Text size="small" tone="faint">
        {t('adminConnectors.key.needless')}
      </Text>
    );
  if (!key.is_set)
    return (
      <Text size="small" tone="faint">
        {t('adminConnectors.key.none')}
      </Text>
    );
  return (
    <Col gap={4}>
      <Row gap={6}>
        <Icon name="lock" tone="faint" />
        <Text size="small">
          {key.set_at === null ? null : t('adminConnectors.key.set', { at: format.date(key.set_at) })}
        </Text>
      </Row>
      {key.is_due ? (
        <Row>
          <Chip state="watch">{t('adminConnectors.key.due')}</Chip>
        </Row>
      ) : null}
      {key.previous_until === null ? null : (
        <Text size="small" tone="dim">
          {t('adminConnectors.key.previous', { at: format.dateTime(key.previous_until) })}
        </Text>
      )}
    </Col>
  );
}

export function ProviderApps({
  connectors,
  selected,
}: {
  connectors: readonly Connector[];
  selected: string | null;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const readAt = connectors
    .flatMap(({ quota_read_at }) => quota_read_at ?? [])
    .sort()
    .at(-1);
  return (
    <Card
      title={t('adminConnectors.apps.title')}
      note={
        readAt === undefined ? undefined : t('adminConnectors.quota.as_of', { at: format.dateTime(readAt) })
      }
      level={2}
      body="flush"
      footer={
        <Text size="small" tone="dim">
          {t('adminConnectors.apps.never_back')}
        </Text>
      }
    >
      <Table
        label={t('adminConnectors.apps.title')}
        rows={connectors}
        keyOf={({ id }) => id}
        anchorOf={({ id }) => `connector-${id}`}
        selected={selected ?? undefined}
        minWidth={760}
        columns={[
          {
            key: 'provider',
            head: t('adminConnectors.apps.provider'),
            share: 1.5,
            text: nameOf,
            cell: (one) => (
              <Col gap={2}>
                <Text weight={600}>{nameOf(one)}</Text>
                {/* An app that serves itself alone has said its name already. */}
                {one.serves.every(({ name }) => name === one.name) ? null : (
                  <Text size="small" tone="faint">
                    {format.list(one.serves.map(({ name }) => name))}
                  </Text>
                )}
              </Col>
            ),
          },
          {
            key: 'key',
            head: t('adminConnectors.apps.key'),
            share: 1.3,
            cell: (one) => <KeyState connector={one} />,
          },
          {
            key: 'quota',
            head: t('adminConnectors.apps.quota'),
            share: 1.8,
            cell: (one) => <FirstQuota connector={one} />,
          },
          {
            key: 'health',
            head: t('adminConnectors.apps.health'),
            share: 1.4,
            cell: (one) => <Health connector={one} />,
          },
          {
            key: 'open',
            head: t('adminConnectors.apps.open'),
            quiet: true,
            share: 0.9,
            cell: (one) => (
              <Button
                label={t('adminConnectors.apps.manage')}
                name={t('adminConnectors.apps.manage_one', { name: nameOf(one) })}
                size="small"
                href={go.to('AdminConnectors', { connector: one.id })}
              />
            ),
          },
        ]}
      />
    </Card>
  );
}

export function Theirs({ providers }: { providers: ConnectorList['without_credential'] }) {
  const { t, format } = useWords();
  return (
    <Card
      title={t('adminConnectors.theirs.title')}
      note={format.number(providers.length)}
      level={2}
      body="flush"
      footer={
        <Text size="small" tone="dim">
          {t('adminConnectors.theirs.about')}
        </Text>
      }
    >
      <Table
        label={t('adminConnectors.theirs.title')}
        rows={providers}
        keyOf={({ id }) => id}
        minWidth={600}
        empty={<Empty icon="plug">{t('adminConnectors.theirs.none')}</Empty>}
        columns={[
          {
            key: 'provider',
            head: t('adminConnectors.apps.provider'),
            text: ({ name }) => name,
            cell: ({ name, is_enabled }) => (
              <Row wrap gap={8}>
                <Text weight={600}>{name}</Text>
                {is_enabled ? null : <Chip>{t('adminConnectors.state.off')}</Chip>}
              </Row>
            ),
          },
          {
            key: 'how',
            head: t('adminConnectors.theirs.how'),
            share: 1.5,
            cell: ({ how }) => <Text size="small">{how}</Text>,
          },
          {
            key: 'limits',
            head: t('adminConnectors.theirs.limits'),
            share: 1.5,
            cell: ({ limits }) => (
              <Text size="small" tone="dim">
                {limits.join(dot)}
              </Text>
            ),
          },
        ]}
      />
    </Card>
  );
}
