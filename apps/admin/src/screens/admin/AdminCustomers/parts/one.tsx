/** Who one organization is: its state, its people, its products, its agents, and what it has behind the walls. */
import { levelWord, roleWord, stateWord } from '@superseo/i18n';
import { screenHooks, useWords } from '@superseo/screens/define';
import { CopyButton } from '@superseo/screens/records';
import {
  Button,
  Card,
  Chip,
  Col,
  Cols,
  Facts,
  Link,
  List,
  ListRow,
  Mono,
  Note,
  Row,
  Stack,
  Text,
} from '@superseo/ui';
import { type Detail, dot, stateColours, stateWords } from './customer.ts';
import { InviteAgain } from './invite.tsx';
import { Health } from './list.tsx';

const { useGo } = screenHooks('AdminCustomers');

export const agentWords = {
  orchestrator: 'adminCustomers.agent.orchestrator',
  supervisor: 'adminCustomers.agent.supervisor',
  learner: 'adminCustomers.agent.learner',
  researcher: 'adminCustomers.agent.researcher',
  auditor: 'adminCustomers.agent.auditor',
  planner: 'adminCustomers.agent.planner',
  listener: 'adminCustomers.agent.listener',
  drafter: 'adminCustomers.agent.drafter',
  reviewer: 'adminCustomers.agent.reviewer',
  outreach: 'adminCustomers.agent.outreach',
  sorter: 'adminCustomers.agent.sorter',
  analyst: 'adminCustomers.agent.analyst',
  operator: 'adminCustomers.agent.operator',
} as const satisfies Record<Detail['agents']['by_type'][number]['type'], string>;

const typeWords = {
  store_app: 'adminCustomers.type.store_app',
  browser_extension: 'adminCustomers.type.browser_extension',
  desktop_plugin: 'adminCustomers.type.desktop_plugin',
  open_source: 'adminCustomers.type.open_source',
  appliance: 'adminCustomers.type.appliance',
  business_platform: 'adminCustomers.type.business_platform',
} as const satisfies Record<NonNullable<Detail['product_list'][number]['type']>, string>;

function StopNote({
  stop,
  title,
  org,
  anchor,
}: {
  stop: NonNullable<Detail['suspended']>;
  title: string;
  org: string;
  anchor: string;
}) {
  const { t, format } = useWords();
  const go = useGo();
  return (
    <Note state="foul" title={title} anchor={anchor}>
      <Stack gap={4}>
        <Text>
          {[
            stop.by === null
              ? t('adminCustomers.one.stopped_at', { at: format.dateTime(stop.at) })
              : t('adminCustomers.one.stopped_by', { at: format.dateTime(stop.at), name: stop.by }),
            stop.reason,
          ].join(dot)}
        </Text>
        <Link href={go.to('AdminAbuse', { org })}>{t('adminCustomers.one.in_abuse')}</Link>
      </Stack>
    </Note>
  );
}

function People({ detail }: { detail: Detail }) {
  const { t, locale } = useWords();
  const { members, invitations_open } = detail;
  return (
    <Card
      title={t('adminCustomers.list.people')}
      level={3}
      body="flush"
      note={t('adminCustomers.one.invited', { count: invitations_open })}
      anchor="people"
    >
      {members.length === 0 ? (
        <Col pad={16}>
          <Text tone="dim">{t('adminCustomers.one.nobody')}</Text>
        </Col>
      ) : (
        <List label={t('adminCustomers.list.people')}>
          {members.map(({ membership_id, name, role }, place) => (
            <ListRow
              key={membership_id}
              title={name}
              last={place === members.length - 1}
              trail={
                <Text size="small" tone="dim">
                  {roleWord(locale, role)}
                </Text>
              }
            />
          ))}
        </List>
      )}
    </Card>
  );
}

function Products({ detail }: { detail: Detail }) {
  const { t, locale } = useWords();
  const { product_list } = detail;
  return (
    <Card title={t('adminCustomers.list.products')} level={3} body="flush" anchor="products">
      {product_list.length === 0 ? (
        <Col pad={16}>
          <Text tone="dim">{t('adminCustomers.one.no_product')}</Text>
        </Col>
      ) : (
        <List label={t('adminCustomers.list.products')}>
          {product_list.map(({ id, name, type, state, is_paused }, place) => (
            <ListRow
              key={id}
              title={name}
              last={place === product_list.length - 1}
              meta={
                <Text size="small" tone="dim">
                  {type === null ? t('adminCustomers.type.none') : t(typeWords[type])}
                </Text>
              }
              trail={
                <Chip state={is_paused ? 'watch' : 'plain'}>
                  {is_paused ? t('adminCustomers.one.paused') : stateWord(locale, 'products', state)}
                </Chip>
              }
            />
          ))}
        </List>
      )}
    </Card>
  );
}

function Known({ detail }: { detail: Detail }) {
  const { t, format, locale } = useWords();
  const { agents, sent, behind_walls: walls, runners } = detail;
  const { counts } = sent;
  return (
    <Facts
      items={[
        {
          key: 'id',
          term: t('adminCustomers.one.id'),
          value: (
            <Row wrap gap={8}>
              <Mono size="control">{detail.id}</Mono>
              <CopyButton text={detail.id} label={t('adminCustomers.one.copy')} anchor="copy-id" />
            </Row>
          ),
          anchor: 'org-id',
        },
        { key: 'zone', term: t('adminCustomers.invite.zone'), value: detail.time_zone },
        { key: 'health', term: t('adminCustomers.one.health'), value: <Health customer={detail} /> },
        {
          key: 'agents',
          term: t('adminCustomers.one.agents'),
          value: [
            ...agents.by_type.map(({ type, count, paused }) =>
              paused === 0
                ? t('adminCustomers.one.agent', { name: t(agentWords[type]), n: format.number(count) })
                : t('adminCustomers.one.agent_paused', {
                    name: t(agentWords[type]),
                    n: format.number(count),
                    paused: format.number(paused),
                  }),
            ),
            t('adminCustomers.one.runs', { count: agents.runs_today }),
            t('adminCustomers.one.items', { count: agents.items_waiting }),
          ].join(dot),
        },
        {
          key: 'logins',
          term: t('adminCustomers.one.logins'),
          value:
            agents.logins.length === 0
              ? t('adminCustomers.one.none')
              : agents.logins
                  .map(({ level, count }) =>
                    t('adminCustomers.one.login_count', {
                      level: levelWord(locale, level),
                      n: format.number(count),
                    }),
                  )
                  .join(dot),
        },
        {
          key: 'runners',
          term: t('adminCustomers.list.runners'),
          value:
            runners.enrolled === 0
              ? t('adminCustomers.list.no_runner')
              : t('adminCustomers.list.online', { online: runners.online, all: runners.enrolled }),
        },
        {
          key: 'sent',
          term: t('adminCustomers.one.sent', { count: sent.days }),
          value: [
            t('adminCustomers.one.emails', { count: counts.email }),
            t('adminCustomers.one.by_api', { count: counts.api }),
            t('adminCustomers.one.pull_requests', { count: counts.pull_request }),
            t('adminCustomers.one.by_browser', { count: counts.browser }),
            t('adminCustomers.one.by_hand', { count: counts.by_hand }),
            t('adminCustomers.one.mailboxes', {
              all: format.number(sent.mailboxes),
              paused: format.number(sent.mailboxes_paused_themselves),
            }),
          ].join(dot),
          anchor: 'sent',
        },
        {
          key: 'walls',
          term: t('adminCustomers.one.walls'),
          value: (
            <Col gap={2}>
              <Text>
                {[
                  t('adminCustomers.one.mail', {
                    threads: format.number(walls.mail_threads),
                    messages: format.number(walls.mail_messages),
                  }),
                  t('adminCustomers.one.repositories', { count: walls.repositories }),
                  t('adminCustomers.one.chats', {
                    chats: format.number(walls.chats),
                    messages: format.number(walls.chat_messages),
                  }),
                  t('adminCustomers.one.profiles', {
                    all: format.number(walls.browser_profiles),
                    out: format.number(walls.browser_profiles_signed_out),
                  }),
                  t('adminCustomers.one.recordings', { count: walls.recordings }),
                  t('adminCustomers.one.vault', { count: walls.vault_entries }),
                ].join(dot)}
              </Text>
              <Text size="small" tone="dim">
                {t('adminCustomers.one.walls_about')}
              </Text>
            </Col>
          ),
          anchor: 'walls',
        },
      ]}
    />
  );
}

export function Identity({ detail }: { detail: Detail }) {
  const { t, format } = useWords();
  const go = useGo();
  const { id, name, state, plan, suspended, sending_stopped, created_at } = detail;
  return (
    <Card
      title={name}
      level={2}
      anchor="one-organization"
      note={[
        t('adminCustomers.list.since', { at: format.date(created_at) }),
        t('adminCustomers.one.on_plan', { plan: plan.name }),
      ].join(dot)}
      actions={<Chip state={stateColours[state]}>{t(stateWords[state])}</Chip>}
    >
      <Stack>
        {suspended === null ? null : (
          <StopNote stop={suspended} title={t('adminCustomers.one.suspended')} org={id} anchor="suspended" />
        )}
        {sending_stopped === null ? null : (
          <StopNote
            stop={sending_stopped}
            title={t('adminCustomers.one.sending_stopped')}
            org={id}
            anchor="sending-stopped"
          />
        )}
        <Row wrap gap={8}>
          <Button
            label={t('adminCustomers.one.view_as')}
            icon="eye"
            size="small"
            anchor="view-as"
            {...go.way('AdminSupport')}
          />
          <Button
            label={t('adminCustomers.one.sending')}
            icon="shield"
            size="small"
            anchor="sending-record"
            href={go.to('AdminAbuse', { org: id })}
          />
          <Button
            label={t('adminCustomers.one.audit')}
            icon="history"
            size="small"
            anchor="audit-rows"
            href={go.to('AdminRecords', { part: 'audit', org: id })}
          />
        </Row>
        <Known detail={detail} />
        <Cols min={280}>
          <People detail={detail} />
          <Products detail={detail} />
        </Cols>
        {detail.members.length === 0 ? <InviteAgain key={id} detail={detail} /> : null}
      </Stack>
    </Card>
  );
}
