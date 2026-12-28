/** Signed-in profiles list: place, challenge rate, suggestion, kept-alive, sign in and reset. */
import { stateWord } from '@superseo/i18n';
import { ActAnswer, ActButton, ListReading } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Card, Chip, Col, Empty, Link, List, ListRow, Note, Row, Text } from '@superseo/ui';
import { accountRefresh, placeLabel, profileColor } from './shared.ts';

const { useAct, useGo } = screenHooks('Accounts');

export function ProfilesCard({
  profiles,
  hasRunners,
}: {
  profiles: ReadPages<DataOf<'main', 'browser.profile_list'>>;
  hasRunners: boolean;
}) {
  const { t, format, locale } = useWords();
  const go = useGo();
  const reset = useAct('browser.profile_reset', { refresh: ['browser.profile_list', ...accountRefresh] });
  const signIn = useAct('browser.session_open', { refresh: accountRefresh });
  const opened = signIn.now.state === 'ok' ? signIn.now.data : null;
  return (
    <Card title={t('accounts.profiles.title')} note={t('accounts.profiles.about')} level={3} body="flush">
      <ActAnswer act={reset} label={t('accounts.profiles.reset')} done={t('accounts.profiles.reset_done')} />
      <ActAnswer
        act={signIn}
        label={t('accounts.profiles.sign_in')}
        done={t('accounts.account.sign_in_opened')}
      />
      {opened === null ? null : (
        <Link href={go.to('BrowserSession', { session: opened.id })}>
          {t('accounts.account.open_session')}
        </Link>
      )}
      {!hasRunners && profiles.state === 'ready' && profiles.items.length === 0 ? (
        <Note title={t('accounts.profiles.none_configured')} />
      ) : null}
      <ListReading read={profiles} empty={<Empty icon="user">{t('accounts.profiles.empty')}</Empty>}>
        {(items) => (
          <List label={t('accounts.profiles.title')}>
            {items.map((profile, index) => {
              const target =
                profile.place === 'runner' && profile.runner !== null
                  ? { place: 'runner' as const, runner_id: profile.runner.id }
                  : { place: 'cloud' as const };
              const place = placeLabel(
                profile.place,
                profile.runner,
                t('accounts.place.cloud'),
                t('accounts.place.runner'),
              );
              return (
                <ListRow
                  key={profile.id}
                  anchor={`profile-${profile.id}`}
                  title={`${profile.account.handle} · ${place}`}
                  last={index === items.length - 1}
                  meta={
                    <Col gap={2}>
                      <Text size="small" tone="dim">
                        {[
                          profile.last_used_at === null
                            ? null
                            : t('accounts.profiles.last_used', { at: format.dateTime(profile.last_used_at) }),
                          profile.kept_alive_at === null
                            ? null
                            : t('accounts.profiles.kept_alive', {
                                at: format.dateTime(profile.kept_alive_at),
                              }),
                          profile.sign_in_ends_at === null
                            ? null
                            : t('accounts.profiles.lapses', { day: format.day(profile.sign_in_ends_at) }),
                        ]
                          .filter((part): part is string => part !== null)
                          .join(' · ')}
                      </Text>
                      {profile.last_28_days.sessions === 0 ? null : (
                        <Text size="tiny" tone="faint">
                          {t('accounts.profiles.challenged', {
                            count: profile.last_28_days.challenged,
                            sessions: profile.last_28_days.sessions,
                          })}
                        </Text>
                      )}
                      {profile.suggestion === 'runner_only' ? (
                        <Chip state="watch">{t('accounts.profiles.suggest_runner')}</Chip>
                      ) : null}
                    </Col>
                  }
                  trail={
                    <Row wrap gap={8}>
                      <Chip state={profileColor[profile.state]}>
                        {stateWord(locale, 'browser_profiles', profile.state)}
                      </Chip>
                      <ActButton
                        act={signIn}
                        input={{ account_id: profile.account.id, sign_in_at: target }}
                        label={t('accounts.profiles.sign_in')}
                        name={t('accounts.profiles.sign_in_one', { name: profile.account.handle })}
                        size="small"
                        elsewhere
                      />
                      <ActButton
                        act={reset}
                        input={{ profile_id: profile.id }}
                        label={t('accounts.profiles.reset')}
                        name={t('accounts.profiles.reset_one', { name: profile.account.handle })}
                        size="small"
                        kind="danger"
                        elsewhere
                        anchor={`reset-profile-${profile.id}`}
                      />
                    </Row>
                  }
                />
              );
            })}
          </List>
        )}
      </ListReading>
    </Card>
  );
}
