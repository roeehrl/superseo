/** "Let the platform post here as me" (D60 / Owner Decision 9) + standing.propose. Chapter 18b section 2.8. */
import { ActAnswer, ActButton } from '@superseo/screens/answer';
import { type InputOf, screenHooks, useWords } from '@superseo/screens/define';
import { useStandingName } from '@superseo/screens/records';
import { useProducts } from '@superseo/screens/shell';
import {
  Button,
  Card,
  Chip,
  Empty,
  Field,
  Input,
  List,
  ListRow,
  Note,
  Row,
  Select,
  Stack,
  Text,
  Textarea,
} from '@superseo/ui';
import { useState } from 'react';
import { type StandingRow, standingStateWords, standingTripWords, type VenueData } from './shared.ts';

const { useAct, useGo } = screenHooks('VenueDetail');

export function AutopostCard({ venue, standings }: { venue: VenueData; standings: readonly StandingRow[] }) {
  const { t, format } = useWords();
  const go = useGo();
  const productsRead = useProducts();
  const products = productsRead.state === 'ready' ? productsRead.data.items : [];
  const nameOfStanding = useStandingName();

  const toggle = useAct('venue.autopost_set', {
    refresh: ['venue.get', 'venue.list', 'standing.list', 'task.list'],
  });
  const propose = useAct('standing.propose', {
    refresh: ['standing.list'],
    onDone: (data) => {
      go('StandingApprovalDetail', { standing: data.standing_approval.id });
    },
  });

  const [productId, setProductId] = useState<string | null>(products[0]?.id ?? null);
  const [accountId, setAccountId] = useState<string | null>(venue.autopost?.accounts[0]?.account.id ?? null);
  const [reason, setReason] = useState('');
  const [perDay, setPerDay] = useState('1');
  const [perWeek, setPerWeek] = useState('2');
  const [budgetUsd, setBudgetUsd] = useState('5.00');

  if (venue.autopost === null) return null;
  const autopost = venue.autopost;
  const onAccounts = autopost.accounts.filter((a) => a.is_on);
  const browserStandings = standings.filter((s) => s.kind === 'browser_post');
  const pausedByTrips = browserStandings.filter((s) => s.state === 'paused' && s.paused?.trip !== null);

  const requestedOn = (toggle.asked() as InputOf<'main', 'venue.autopost_set'> | null)?.is_on;
  const toggleDialogLabel =
    requestedOn === false
      ? t('venueDetail.autopost.turn_off')
      : requestedOn === true
        ? t('venueDetail.autopost.turn_on')
        : t('venueDetail.autopost.title');

  const chosenProductId = productId ?? products[0]?.id ?? null;
  const chosenAccountId = accountId ?? autopost.accounts[0]?.account.id ?? null;

  return (
    <Card
      level={2}
      title={t('venueDetail.autopost.title')}
      note={t('venueDetail.autopost.sub')}
      anchor="autopost"
    >
      <Stack gap={16}>
        {onAccounts.length === 0 ? (
          <Note state="plain" title={t('venueDetail.autopost.off_note')} />
        ) : (
          <Stack gap={8}>
            {onAccounts.map((acc) => {
              const matchingStanding = browserStandings.find(
                (s) => s.account_id === acc.account.id && s.state === 'active',
              );
              return (
                <Note
                  key={acc.account.id}
                  state="magenta"
                  title={t('venueDetail.autopost.on_banner', { account: acc.account.handle })}
                >
                  <Stack gap={4}>
                    {acc.set_at === null ? null : (
                      <Text size="small">
                        {acc.set_by
                          ? t('venueDetail.autopost.on_meta', {
                              who: acc.set_by.name,
                              at: format.dateTime(acc.set_at),
                            })
                          : t('venueDetail.autopost.on_meta_plain', {
                              at: format.dateTime(acc.set_at),
                            })}
                      </Text>
                    )}
                    <Text size="small">
                      {autopost.pace.community === null
                        ? t('venueDetail.autopost.on_pace', {
                            count: autopost.pace.account_per_day,
                            posts: autopost.pace.account_per_week.posts,
                            days: autopost.pace.account_per_week.days,
                          })
                        : t('venueDetail.autopost.on_pace_community', {
                            count: autopost.pace.account_per_day,
                            posts: autopost.pace.account_per_week.posts,
                            days: autopost.pace.account_per_week.days,
                            orgPosts: autopost.pace.community.posts,
                            orgDays: autopost.pace.community.days,
                          })}
                    </Text>
                    <Text size="small">
                      {matchingStanding
                        ? nameOfStanding(matchingStanding)
                        : t('venueDetail.autopost.standing_none')}
                    </Text>
                  </Stack>
                </Note>
              );
            })}
          </Stack>
        )}

        {pausedByTrips.length === 0 ? null : (
          <Stack gap={8}>
            {pausedByTrips.map((standing) => {
              const trip = standing.paused?.trip;
              const tripLabel = trip ? t(standingTripWords[trip]) : t('venueDetail.autopost.trip.unknown');
              return (
                <Note
                  key={standing.id}
                  state="foul"
                  title={t('venueDetail.autopost.standing_paused_trip', { trip: tripLabel })}
                  actions={
                    <Button
                      label={t('venueDetail.autopost.standing_open')}
                      size="small"
                      href={go.to('StandingApprovalDetail', { standing: standing.id })}
                    />
                  }
                />
              );
            })}
          </Stack>
        )}

        {/* Product facts: automated-posting rule and account risk (D60) */}
        <Stack gap={8}>
          <Text size="small" weight={600}>
            {t('venueDetail.autopost.rule_heading')}
          </Text>
          <Note state="watch" title={autopost.automation_rule ?? t('venueDetail.autopost.rule_missing')}>
            {autopost.automation_rule_read_on === null ? null : (
              <Text size="small" tone="dim">
                {t('venueDetail.autopost.rule_read_on', {
                  day: format.day(autopost.automation_rule_read_on),
                })}
              </Text>
            )}
          </Note>

          <Text size="small" weight={600}>
            {t('venueDetail.autopost.risk_heading')}
          </Text>
          <Text size="small">{autopost.account_risk ?? t('venueDetail.autopost.risk_default')}</Text>

          <Text size="small" weight={600}>
            {t('venueDetail.autopost.pace_heading')}
          </Text>
          <Stack gap={4}>
            <Text size="small">
              {t('venueDetail.autopost.pace_day', { count: autopost.pace.account_per_day })}
            </Text>
            <Text size="small">
              {t('venueDetail.autopost.pace_week', {
                posts: autopost.pace.account_per_week.posts,
                days: autopost.pace.account_per_week.days,
              })}
            </Text>
            {autopost.pace.community === null ? null : (
              <Text size="small">
                {t('venueDetail.autopost.pace_community', {
                  posts: autopost.pace.community.posts,
                  days: autopost.pace.community.days,
                })}
              </Text>
            )}
          </Stack>
        </Stack>

        {/* Per-account switch */}
        {autopost.accounts.length === 0 ? (
          <Empty
            action={
              <Button label={t('venueDetail.accounts.manage')} size="small" href={go.to('Accounts', {})} />
            }
          >
            {t('venueDetail.autopost.no_accounts')}
          </Empty>
        ) : (
          <Stack gap={8}>
            <List label={t('venueDetail.autopost.title')}>
              {autopost.accounts.map((acc) => (
                <ListRow
                  key={acc.account.id}
                  title={acc.account.label || acc.account.handle}
                  meta={
                    <Row wrap gap={8}>
                      <Text size="small" tone="dim">
                        {acc.account.handle}
                      </Text>
                      <Chip state={acc.is_on ? 'magenta' : 'plain'}>
                        {t(
                          acc.is_on ? 'venueDetail.autopost.account_on' : 'venueDetail.autopost.account_off',
                        )}
                      </Chip>
                      {acc.is_of_network ? (
                        <Text size="small" tone="dim">
                          {t('venueDetail.autopost.of_network')}
                        </Text>
                      ) : null}
                    </Row>
                  }
                  trail={
                    <ActButton
                      act={toggle}
                      input={{
                        venue_id: venue.id,
                        account_id: acc.account.id,
                        is_on: !acc.is_on,
                      }}
                      label={t(acc.is_on ? 'venueDetail.autopost.turn_off' : 'venueDetail.autopost.turn_on')}
                      kind="danger"
                      size="small"
                      anchor={`autopost-toggle-${acc.account.id}`}
                      elsewhere
                    />
                  }
                />
              ))}
            </List>
            <ActAnswer
              act={toggle}
              label={toggleDialogLabel}
              done={
                toggle.now.state === 'ok'
                  ? t(
                      toggle.now.data.is_on
                        ? 'venueDetail.autopost.done_on'
                        : 'venueDetail.autopost.done_off',
                      { account: toggle.now.data.account.handle },
                    )
                  : undefined
              }
            />
          </Stack>
        )}

        {/* Standing approval status & propose form */}
        <Stack gap={8}>
          <Text size="small" weight={600}>
            {t('venueDetail.autopost.standing_heading')}
          </Text>
          {browserStandings.length === 0 ? (
            <Text size="small" tone="dim">
              {t('venueDetail.autopost.standing_none')}
            </Text>
          ) : (
            <List label={t('venueDetail.autopost.standing_heading')}>
              {browserStandings.map((s) => (
                <ListRow
                  key={s.id}
                  title={nameOfStanding(s)}
                  href={go.to('StandingApprovalDetail', { standing: s.id })}
                  trail={
                    <Chip state={s.state === 'active' ? 'sea' : s.state === 'paused' ? 'foul' : 'plain'}>
                      {t(standingStateWords[s.state])}
                    </Chip>
                  }
                />
              ))}
            </List>
          )}

          {products.length > 0 && autopost.accounts.length > 0 ? (
            <Stack gap={12}>
              <Text size="small" weight={600}>
                {t('venueDetail.autopost.propose_title')}
              </Text>
              <Row wrap gap={12} align="end">
                <Field label={t('venueDetail.autopost.propose_product')}>
                  <Select
                    label={t('venueDetail.autopost.propose_product')}
                    value={chosenProductId}
                    onChange={setProductId}
                    options={products.map((p) => ({ value: p.id, label: p.name }))}
                    closeLabel={t('venueDetail.override.close')}
                    anchor="propose-product"
                  />
                </Field>
                <Field label={t('venueDetail.autopost.propose_account')}>
                  <Select
                    label={t('venueDetail.autopost.propose_account')}
                    value={chosenAccountId}
                    onChange={setAccountId}
                    options={autopost.accounts.map((a) => ({ value: a.account.id, label: a.account.handle }))}
                    closeLabel={t('venueDetail.override.close')}
                    anchor="propose-account"
                  />
                </Field>
                <Field label={t('venueDetail.autopost.propose_day')}>
                  <Input type="number" value={perDay} onChange={setPerDay} anchor="propose-day" />
                </Field>
                <Field label={t('venueDetail.autopost.propose_week')}>
                  <Input type="number" value={perWeek} onChange={setPerWeek} anchor="propose-week" />
                </Field>
                <Field label={t('venueDetail.autopost.propose_budget')}>
                  <Input type="number" value={budgetUsd} onChange={setBudgetUsd} anchor="propose-budget" />
                </Field>
              </Row>
              <Field label={t('venueDetail.autopost.propose_reason')}>
                <Textarea
                  value={reason}
                  onChange={setReason}
                  placeholder={t('venueDetail.autopost.propose_reason_placeholder')}
                  anchor="propose-reason"
                />
              </Field>
              <ActButton
                act={propose}
                input={{
                  product_id: chosenProductId ?? '',
                  kind: 'browser_post',
                  venue_id: venue.id,
                  account_id: chosenAccountId,
                  route: 'browser',
                  scope: { text_kinds: ['post'] },
                  caps: {
                    per_day: Math.max(1, Number.parseInt(perDay, 10) || 1),
                    per_week: Math.max(1, Number.parseInt(perWeek, 10) || 1),
                  },
                  budget_cents: Math.max(0, Math.round((Number.parseFloat(budgetUsd) || 0) * 100)),
                  reason: reason.trim(),
                }}
                label={t('venueDetail.autopost.propose_submit')}
                disabled={chosenProductId === null || chosenAccountId === null || reason.trim().length < 3}
                anchor="propose-submit"
                done={t('venueDetail.autopost.propose_done')}
              />
            </Stack>
          ) : null}
        </Stack>
      </Stack>
    </Card>
  );
}
