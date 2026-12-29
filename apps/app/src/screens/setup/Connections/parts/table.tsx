/** The connections of one kind, each with its health, the access it holds and what works through it. */
import { stateWord } from '@superseo/i18n';
import { ActButton, ListReading } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Chip,
  Col,
  type Column,
  Empty,
  Link,
  List,
  ListRow,
  Mono,
  Note,
  Row,
  SectionHead,
  Table,
  Text,
} from '@superseo/ui';
import { type Connection, type ConnectionKind, colourOf } from './connection.ts';
import { shortScope } from './labels.ts';
import type { Removal } from './one.tsx';

const { useGo } = screenHooks('Connections');

export type Mailboxes = ReadPages<DataOf<'main', 'outreach.mailbox_list'>>;

export const kindWords = {
  source: {
    name: 'connections.kind.source',
    about: 'connections.about.source',
    none: 'connections.none.source',
  },
  numbers: {
    name: 'connections.kind.numbers',
    about: 'connections.about.numbers',
    none: 'connections.none.numbers',
  },
  network: {
    name: 'connections.kind.network',
    about: 'connections.about.network',
    none: 'connections.none.network',
  },
  mail: { name: 'connections.kind.mail', about: 'connections.about.mail', none: 'connections.none.mail' },
} as const satisfies Record<ConnectionKind, Record<'name' | 'about' | 'none', string>>;

/** Where the work of each kind is seen. A product source has no page of its own: its products are in the row. */
const pages = {
  source: null,
  numbers: { screen: 'Numbers', name: 'screen.Numbers', about: 'connections.foot.numbers' },
  network: { screen: 'Accounts', name: 'screen.Accounts', about: 'connections.foot.network' },
  mail: { screen: 'Mailboxes', name: 'screen.Mailboxes', about: 'connections.foot.mail' },
} as const satisfies Record<ConnectionKind, { screen: string; name: string; about: string } | null>;

export const credentialWords = {
  oauth: 'connections.credential.oauth',
  api_key: 'connections.credential.api_key',
  service_account: 'connections.credential.service_account',
  app_installation: 'connections.credential.app_installation',
  app_password: 'connections.credential.app_password',
  none: 'connections.credential.none',
} as const satisfies Record<Connection['access']['credential'], string>;

/** The state, and under it what else is known: a doubt, a switch of the platform, a pause that the provider asked. */
export function Health({ connection }: { connection: Connection }) {
  const { t, format, locale } = useWords();
  const { state, second_try_at, switched_off, slowed_until, quota, last_checked_at, state_at, lapse } =
    connection;
  const lines = [
    ...(switched_off ? [t('connections.row.switched_off')] : []),
    ...(second_try_at === null
      ? []
      : [t('connections.row.second_try', { at: format.dateTime(second_try_at) })]),
    ...(slowed_until === null ? [] : [t('connections.row.slowed', { at: format.time(slowed_until) })]),
    ...(quota === null
      ? []
      : [t('connections.row.quota', { share: format.percent(quota.used_percent / 100) })]),
    state !== 'healthy'
      ? t('connections.row.since', { at: format.dateTime(state_at) })
      : last_checked_at === null
        ? t('connections.row.unchecked')
        : t('connections.row.checked', { at: format.dateTime(last_checked_at) }),
    ...(lapse === null
      ? []
      : lapse.renews_itself
        ? [t('connections.row.renews')]
        : [t('connections.row.lapses', { at: format.date(lapse.at) }), t('connections.row.lapses_note')]),
  ];
  return (
    <Col gap={4} align="start">
      <Chip state={colourOf[state]}>{stateWord(locale, 'connections', state)}</Chip>
      {lines.map((line) => (
        <Text key={line} size="tiny" tone="faint">
          {line}
        </Text>
      ))}
    </Col>
  );
}

function MailboxRows({ mailboxes }: { mailboxes: Mailboxes }) {
  const { t, format, locale } = useWords();
  const go = useGo();
  return (
    <ListReading read={mailboxes} empty={null}>
      {(items) => (
        <Card title={t('connections.mail.boxes')} level={3} body="flush">
          <List label={t('connections.mail.boxes')}>
            {items.map((box, index) => (
              <ListRow
                key={box.id}
                title={box.address}
                href={go.to('Mailboxes', { mailbox: box.id })}
                last={index === items.length - 1}
                meta={
                  <Text size="small" tone="dim">
                    {box.platform_hold === null
                      ? [
                          t('connections.mail.today', {
                            sent: format.number(box.today.sent),
                            cap: format.number(box.cap.today),
                          }),
                          ...box.health.causes,
                        ].join(' · ')
                      : t('connections.mail.held')}
                  </Text>
                }
                trail={
                  <Chip
                    state={
                      box.health.level === 'good' ? 'fair' : box.health.level === 'warning' ? 'watch' : 'foul'
                    }
                  >
                    {stateWord(locale, 'mailboxes', box.state)}
                  </Chip>
                }
              />
            ))}
          </List>
        </Card>
      )}
    </ListReading>
  );
}

export function KindTable({
  kind,
  index,
  connections,
  mailboxes,
  products,
  removal,
}: {
  kind: ConnectionKind;
  index: number;
  connections: readonly Connection[];
  mailboxes: Mailboxes | null;
  /** The names of the products, by their id. */
  products: ReadonlyMap<string, string>;
  removal: Removal;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const words = kindWords[kind];
  const page = pages[kind];
  const columns: readonly Column<Connection>[] = [
    {
      key: 'provider',
      head: t('connections.column.provider'),
      share: 1.3,
      text: (one) => one.provider_name,
      cell: (one) => (
        <Col gap={2}>
          <Text weight={600}>{one.provider_name}</Text>
          {[one.label === one.provider_name ? null : one.label, one.external_name, one.host].map((line) =>
            line === null || line === '' ? null : (
              <Text key={line} size="tiny" tone="faint">
                {line}
              </Text>
            ),
          )}
        </Col>
      ),
    },
    {
      key: 'products',
      head: t('connections.column.products'),
      share: 0.9,
      cell: ({ product_ids }) => (
        <Text size="small" tone={product_ids.length === 0 ? 'faint' : 'ink'}>
          {product_ids.length === 0
            ? t('connections.row.no_product')
            : format.list(product_ids.flatMap((id) => products.get(id) ?? []))}
        </Text>
      ),
    },
    {
      key: 'health',
      head: t('connections.column.health'),
      share: 1.2,
      cell: (one) => <Health connection={one} />,
    },
    {
      key: 'access',
      head: t('connections.column.access'),
      share: 1.6,
      cell: ({ provider, access }) => (
        <Col gap={2}>
          <Text size="small">{t(credentialWords[access.credential])}</Text>
          {access.credential === 'none' ? null : (
            <Text size="tiny" tone="dim">
              {t(access.can_write ? 'connections.row.superseo_writes' : 'connections.row.superseo_reads')}
            </Text>
          )}
          {access.scopes.length === 0 ? null : (
            <Mono size="tiny" tone="faint">
              {access.credential === 'app_installation'
                ? t(
                    provider === 'github'
                      ? 'connections.row.github_permissions'
                      : 'connections.row.app_permissions',
                    { scopes: access.scopes.map(shortScope).join(' · ') },
                  )
                : access.scopes.map(shortScope).join(' · ')}
            </Mono>
          )}
        </Col>
      ),
    },
    {
      key: 'used',
      head: t('connections.column.used_for'),
      share: 1.4,
      cell: ({ used_for }) => (
        <Text size="small" tone={used_for.length === 0 ? 'faint' : 'ink'}>
          {used_for.length === 0
            ? t('connections.row.unused')
            : format.list(used_for.map(({ name }) => name))}
        </Text>
      ),
    },
    {
      key: 'last',
      head: t('connections.column.last'),
      share: 0.9,
      cell: ({ last_used_at }) => (
        <Text size="small" tone="dim">
          {last_used_at === null ? t('connections.row.never_used') : format.dateTime(last_used_at)}
        </Text>
      ),
    },
    {
      key: 'open',
      head: t('connections.column.open'),
      quiet: true,
      share: 1.3,
      cell: (one) =>
        one.state === 'connecting' ? (
          <Row wrap gap={8}>
            <Button
              label={t('connections.needs.finish')}
              name={t('connections.row.finish_one', { name: one.provider_name })}
              size="small"
              href={go.to('Connections', { connection: one.id })}
            />
            <ActButton
              act={removal.act}
              input={{ connection_id: one.id }}
              label={t('connections.row.remove')}
              name={t('connections.row.remove_one', { name: one.provider_name })}
              size="small"
              kind="danger"
              elsewhere
              anchor={`remove-connection-${one.id}`}
            />
          </Row>
        ) : (
          <Button
            label={t('connections.row.manage')}
            name={t('connections.row.manage_one', { name: one.provider_name })}
            size="small"
            href={go.to('Connections', { connection: one.id })}
          />
        ),
    },
  ];
  return (
    <Col gap={12}>
      <SectionHead
        index={String(index).padStart(2, '0')}
        title={t(words.name)}
        actions={
          <Text size="small" tone="faint">
            {t(words.about)}
          </Text>
        }
      />
      <Card
        body="flush"
        label={t(words.name)}
        footer={
          page === null ? undefined : (
            <Row wrap gap={8}>
              <Text size="small">{t(page.about)}</Text>
              <Link size="small" href={go.to(page.screen)}>
                {t(page.name)}
              </Link>
            </Row>
          )
        }
      >
        <Table
          label={t(words.name)}
          columns={columns}
          rows={connections}
          keyOf={({ id }) => id}
          anchorOf={({ id }) => `connection-${id}`}
          minWidth={960}
          empty={<Empty icon="plug">{t(words.none)}</Empty>}
        />
      </Card>
      {mailboxes === null ? null : <MailboxRows mailboxes={mailboxes} />}
      {kind === 'network' ? (
        <Note
          state="plain"
          icon="info"
          actions={
            <Link size="small" href={go.to('Accounts')}>
              {t('screen.Accounts')}
            </Link>
          }
        >
          {t('connections.network.media_only')}
        </Note>
      ) : null}
    </Col>
  );
}
