/** The logins that are over: ended by a person or by the server, and run out. */
import { levelWord, stateWord } from '@superseo/i18n';
import { ListReading } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { AgentBadge, Card, Col, List, ListGroup, ListRow, Text } from '@superseo/ui';
import type { Login } from './login.tsx';

const { useReadPages } = screenHooks('AgentLogins');
type Why = NonNullable<Login['ended']>['why'];

function useWhy() {
  const { t } = useWords();
  return ({ ended, person }: Login): string => {
    if (ended === null) return t('agentLogins.past.ran_out');
    const name = ended.by ?? person.name;
    const words: Record<Why, string> = {
      by_person: t('agentLogins.past.by_person', { name }),
      by_admin: t('agentLogins.past.by_admin', { name }),
      token_reuse: t('agentLogins.past.token_reuse'),
      code_reuse: t('agentLogins.past.code_reuse'),
      access_removed: t('agentLogins.past.access_removed'),
    };
    return words[ended.why];
  };
}

function PastLogin({ login, last }: { login: Login; last: boolean }) {
  const { t, format, locale } = useWords();
  const whyOf = useWhy();
  return (
    <ListRow
      title={t('agentLogins.past.row', { client: login.client.name, level: levelWord(locale, login.level) })}
      anchor={`login-${login.id}`}
      top
      last={last}
      lead={<AgentBadge name={login.client.name} />}
      meta={
        <Col gap={2}>
          <Text size="small">{whyOf(login)}</Text>
          <Text size="small" tone="dim">
            {t('agentLogins.past.lived', {
              from: format.dateTime(login.approved_at),
              to: format.dateTime(login.ended?.at ?? login.expires_at),
            })}
          </Text>
          <Text size="small" tone="dim">
            {t('agentLogins.past.calls', { count: login.calls.total })}
          </Text>
        </Col>
      }
    />
  );
}

export function PastLogins() {
  const { t, locale } = useWords();
  const ended = useReadPages('mcp.login_list', { state: 'ended', limit: 10 }, { events: ['login.*'] });
  const expired = useReadPages('mcp.login_list', { state: 'expired', limit: 10 }, { events: ['login.*'] });
  const groups = [
    { key: 'ended', read: ended },
    { key: 'expired', read: expired },
  ] as const;
  const isNone = groups.every(({ read }) => read.state === 'ready' && read.items.length === 0);
  return (
    <Card title={t('agentLogins.past.title')} body={isNone ? 'normal' : 'flush'}>
      {isNone ? (
        <Text tone="dim">{t('agentLogins.past.none')}</Text>
      ) : (
        groups.map(({ key, read }) => (
          <ListReading key={key} read={read} empty={null}>
            {(items) => (
              <>
                <ListGroup label={stateWord(locale, 'mcp_logins', key)} />
                <List label={stateWord(locale, 'mcp_logins', key)}>
                  {items.map((login, index) => (
                    <PastLogin key={login.id} login={login} last={index === items.length - 1} />
                  ))}
                </List>
              </>
            )}
          </ListReading>
        ))
      )}
    </Card>
  );
}
