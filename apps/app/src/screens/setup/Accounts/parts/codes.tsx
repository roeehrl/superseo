/** Sign-in codes section (D62) and the two browser rules card. */
import { Reading } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Button, Card, Chip, Col, Empty, Facts, Link, List, ListRow, Note, Row, Text } from '@superseo/ui';
import { type Account, codeSourceWords } from './shared.ts';

const { useGo } = screenHooks('Accounts');

export function RulesCard() {
  const { t } = useWords();
  return (
    <Card title={t('accounts.rules.title')} level={3}>
      <Facts
        items={[
          { key: 'sealed', term: t('accounts.rules.one_title'), value: t('accounts.rules.one_about') },
          { key: 'sites', term: t('accounts.rules.two_title'), value: t('accounts.rules.two_about') },
        ]}
      />
    </Card>
  );
}

export function CodesCard({
  accounts,
  events,
}: {
  accounts: readonly Account[];
  events: Read<DataOf<'main', 'event.list'>>;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const entered = (data: DataOf<'main', 'event.list'>) => data.events;
  return (
    <Col gap={12}>
      <Card
        title={t('accounts.codes.by_account')}
        level={3}
        body="flush"
        footer={
          <Row wrap gap={12}>
            <Link size="small" href={go.to('AccessLog')}>
              {t('accounts.codes.access_log')}
            </Link>
            <Link size="small" href={go.to('Connections')}>
              {t('accounts.codes.connections')}
            </Link>
            <Link size="small" href={go.to('StandingApprovals')}>
              {t('accounts.codes.standing')}
            </Link>
          </Row>
        }
      >
        {accounts.length === 0 ? (
          <Empty icon="user">{t('accounts.codes.by_account_empty')}</Empty>
        ) : (
          <List label={t('accounts.codes.by_account')}>
            {accounts.map((account, index) => (
              <ListRow
                key={account.id}
                anchor={`codes-${account.id}`}
                title={`${account.handle} · ${account.place.name}`}
                last={index === accounts.length - 1}
                meta={
                  <Text size="small" tone="dim">
                    {t('accounts.codes.source_label', { source: t(codeSourceWords[account.code_source]) })}
                  </Text>
                }
                trail={
                  <Row wrap gap={8}>
                    <Chip state={account.code_source === 'none' ? 'plain' : 'sea'}>
                      {t(codeSourceWords[account.code_source])}
                    </Chip>
                    <Button
                      label={t('accounts.codes.open_account')}
                      size="small"
                      href={go.to('Accounts', { account: account.id })}
                    />
                  </Row>
                }
              />
            ))}
          </List>
        )}
      </Card>
      <Card title={t('accounts.section.codes')} level={3} body="flush">
        <Reading read={events}>
          {(data) => {
            if (data.missed) return <Note state="watch" title={t('accounts.codes.missed')} />;
            const list = entered(data);
            return list.length === 0 ? (
              <Empty icon="lock">{t('accounts.codes.empty')}</Empty>
            ) : (
              <Col gap={0}>
                {data.more ? <Note title={t('accounts.codes.more', { count: list.length })} /> : null}
                <List label={t('accounts.section.codes')}>
                  {list.map((event, index) => (
                    <ListRow
                      key={event.number}
                      title={t('accounts.codes.entered')}
                      last={index === list.length - 1}
                      meta={
                        <Text size="small" tone="dim">
                          {format.dateTime(event.at)}
                        </Text>
                      }
                    />
                  ))}
                </List>
              </Col>
            );
          }}
        </Reading>
      </Card>
    </Col>
  );
}
