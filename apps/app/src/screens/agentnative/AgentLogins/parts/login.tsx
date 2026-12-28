/** One login that works now: who it is, how far it may go, how long it lives, and the button that ends it. */
import { type LoginLevel, loginLevel } from '@superseo/api-contract/manifest/access';
import { levelWord, roleWord, stateWord } from '@superseo/i18n';
import { ActButton } from '@superseo/screens/answer';
import type { Act } from '@superseo/screens/data';
import { type DataOf, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import {
  AgentBadge,
  Card,
  Chip,
  Col,
  Heading,
  Kpis,
  List,
  ListRow,
  Mono,
  Note,
  Progress,
  Row,
  Tag,
  Text,
} from '@superseo/ui';
import { CallCounts, type Calls } from './calls.tsx';

const { useRead, useGo } = screenHooks('AgentLogins');

const hourMs = 3_600_000;

export type Login = DataOf<'main', 'mcp.login_list'>['items'][number];
export type EndLogin = Act<DataOf<'main', 'mcp.login_end'>, { login_id: string }>;

/** Where a client that nobody checked sends the person back to, in full (24 section 5). */
function Unverified({ clientId }: { clientId: string }) {
  const { t } = useWords();
  const read = useRead('mcp.client_list', { is_verified: false, limit: 200 }, { events: ['login.*'] });
  const client = read.state === 'ready' ? read.data.items.find(({ id }) => id === clientId) : undefined;
  return (
    <Note state="watch" title={t('agentLogins.login.unverified')} anchor="unverified">
      <Col gap={4}>
        <Text>{t('agentLogins.login.unverified_about')}</Text>
        {client?.redirect_uris.map((address) => (
          <Mono key={address} size="small">
            {address}
          </Mono>
        ))}
      </Col>
    </Note>
  );
}

function useWho() {
  const { t, locale } = useWords();
  return ({ person }: Login) =>
    person.role === null
      ? t('agentLogins.login.of_gone', { name: person.name })
      : t('agentLogins.login.of', { name: person.name, role: roleWord(locale, person.role as 'owner') });
}

/** What is left of a login, as a share of what its level lasts and in words. */
function useLeft(login: Login) {
  const { format } = useWords();
  const { clock } = useEngine();
  const left = Math.max(0, new Date(login.expires_at).getTime() - clock.now().getTime());
  const lasts = loginLevel(login.level as LoginLevel).mainLasts;
  const all = (lasts?.hours ?? 0) * hourMs;
  return {
    share: all === 0 ? 0 : Math.min(1, left / all),
    isShort: left < 24 * hourMs,
    words: format.duration(left),
  };
}

export function LoginCard({
  login,
  organization,
  calls,
  end,
}: {
  login: Login;
  organization: string;
  calls: Calls;
  end: EndLogin;
}) {
  const { t, format, locale } = useWords();
  const whoOf = useWho();
  const left = useLeft(login);
  const until = format.dateTime(login.expires_at);
  return (
    <Card
      anchor={`login-${login.id}`}
      label={login.client.name}
      edge="sea"
      footer={<Text size="small">{t('agentLogins.login.end_about')}</Text>}
    >
      <Col gap={16}>
        <Row wrap align="start" gap={16}>
          <AgentBadge name={login.client.name} />
          <Col grow gap={4}>
            <Row wrap gap={8}>
              <Heading level={2}>{login.client.name}</Heading>
              <Chip state="sea">{stateWord(locale, 'mcp_logins', login.state)}</Chip>
              {login.client.is_verified ? <Tag>{t('agentLogins.login.verified')}</Tag> : null}
            </Row>
            <Text size="small" tone="dim">
              {whoOf(login)}
            </Text>
          </Col>
          <ActButton
            act={end}
            elsewhere
            input={{ login_id: login.id }}
            label={t('agentLogins.login.end')}
            kind="danger"
            icon="stop"
            anchor={`end-${login.id}`}
          />
        </Row>
        {login.client.is_verified ? null : <Unverified clientId={login.client.id} />}
        <Kpis
          items={[
            {
              key: 'level',
              label: t('agentLogins.login.level'),
              value: levelWord(locale, login.level),
              source: t('agentLogins.login.level_about'),
            },
            {
              key: 'organization',
              label: t('agentLogins.login.organization'),
              value: organization,
              source: t('agentLogins.login.organization_about'),
            },
            {
              key: 'approved',
              label: t('agentLogins.login.approved'),
              value: format.day(login.approved_at),
              source:
                login.renewed_at === null
                  ? t('agentLogins.login.never_renewed')
                  : t('agentLogins.login.renewed', { day: format.day(login.renewed_at) }),
            },
            {
              key: 'until',
              label: t('agentLogins.login.until'),
              value: left.isShort ? format.time(login.expires_at) : format.day(login.expires_at),
              drawing: (
                <Progress label={t('agentLogins.login.until')} share={left.share} value={until} state="sea" />
              ),
              source: t(login.renews ? 'agentLogins.login.renews' : 'agentLogins.login.does_not_renew', {
                time: left.words,
              }),
            },
            {
              key: 'last',
              label: t('agentLogins.login.last_call'),
              value:
                login.last_call === null
                  ? t('agentLogins.login.no_call')
                  : format.dateTime(login.last_call.at),
              source:
                login.last_call === null
                  ? t('agentLogins.login.no_call_about')
                  : (login.last_call.operation ?? login.last_call.tool),
            },
            {
              key: 'calls',
              label: t('agentLogins.login.calls'),
              value: format.number(login.calls.total),
              source: t('agentLogins.login.calls_about', { count: login.calls.refused }),
            },
          ]}
        />
        <CallCounts calls={calls} />
      </Col>
    </Card>
  );
}

/** The logins that work now beside the one that is open. An admin sees those of the whole team. */
export function OtherLogins({ logins, end }: { logins: readonly Login[]; end: EndLogin }) {
  const { t, format, locale } = useWords();
  const whoOf = useWho();
  const go = useGo();
  if (logins.length === 0) return null;
  return (
    <Card title={t('agentLogins.others.title')} body="flush" note={format.number(logins.length)}>
      <List label={t('agentLogins.others.title')}>
        {logins.map((login, index) => (
          <ListRow
            key={login.id}
            title={t('agentLogins.others.row', {
              name: login.client.name,
              until: format.dateTime(login.expires_at),
            })}
            anchor={`login-${login.id}`}
            href={go.to('AgentLogins', { login: login.id })}
            last={index === logins.length - 1}
            lead={<AgentBadge name={login.client.name} />}
            meta={
              <Row wrap gap={8}>
                <Tag>{levelWord(locale, login.level)}</Tag>
                {login.client.is_verified ? null : <Tag look="land">{t('agentLogins.login.unverified')}</Tag>}
                <Text size="small" tone="dim">
                  {whoOf(login)}
                </Text>
              </Row>
            }
            trail={
              <ActButton
                act={end}
                elsewhere
                input={{ login_id: login.id }}
                label={t('agentLogins.login.end')}
                name={t('agentLogins.login.end_one', { name: login.client.name })}
                size="small"
                anchor={`end-${login.id}`}
              />
            }
          />
        ))}
      </List>
    </Card>
  );
}
