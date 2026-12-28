/** The open conversation detail panel. Chapter 18a section 11.1, settled in §14 rows 7–9. */
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { Outside, RouteMark, TierMark } from '@superseo/screens/records';
import {
  Button,
  Card,
  Chip,
  Dot,
  Facts,
  Field,
  Grow,
  Input,
  Note,
  Radios,
  Row,
  Stack,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import {
  cleanCannotQueueReason,
  type DismissalReason,
  dismissalReasons,
  freshnessDot,
  freshnessWords,
  kindWords,
  lookupOf,
  reasonWords,
  standingStateWords,
  stateTone,
  stateWords,
} from './types.ts';

const { useRead, useAct, useGo } = screenHooks('Opportunities');

export function OpportunityDetail({
  opportunityId,
  productKeyOf,
}: {
  opportunityId: string;
  productKeyOf: (productId: string) => string | undefined;
}) {
  const { t, format } = useWords();
  const { platform } = useEngine();
  const go = useGo();
  const [queueWhy, setQueueWhy] = useState('');
  const [dismissReason, setDismissReason] = useState<DismissalReason>('not_a_fit');
  const [dismissNote, setDismissNote] = useState('');
  const [dismissedText, setDismissedText] = useState<string | null>(null);

  const detail = useRead(
    'venue.opportunity_get',
    { opportunity_id: opportunityId },
    { events: ['opportunity.*', 'task.*', 'venue.*'] },
  );
  const item = detail.state === 'ready' ? detail.data : null;

  const venue = useRead('venue.get', item !== null ? { venue_id: item.venue.id } : null, {
    events: ['venue.*'],
  });
  const account = useRead(
    'account.get',
    item?.account !== null && item?.account !== undefined ? { account_id: item.account.id } : null,
    { events: ['placement.*'] },
  );
  const facts = useRead(
    'fact.list',
    item !== null ? { product_id: item.product.id, states: ['confirmed'], limit: 10 } : null,
    { events: ['product.*'] },
  );
  const run = useRead(
    'run.get',
    item?.found_by.run_id !== null && item?.found_by.run_id !== undefined
      ? { run_id: item.found_by.run_id }
      : null,
    { events: ['run.*'] },
  );

  const queue = useAct('venue.opportunity_queue', {
    refresh: ['venue.opportunity_list', 'venue.opportunity_get'],
  });
  const dismiss = useAct('venue.opportunity_dismiss', {
    refresh: ['venue.opportunity_list', 'venue.opportunity_get', 'lesson.list'],
    onDone: (res) => {
      setDismissedText(
        res.dismissed_for_this === null
          ? t('opportunities.detail.dismissed_done_plain')
          : t('opportunities.detail.dismissed_done', { count: res.dismissed_for_this }),
      );
    },
  });

  return (
    <Reading read={detail}>
      {(data) => {
        const productKey = productKeyOf(data.product.id);
        const postOutside = detail.outside.filter(
          (entry) =>
            entry.source === `opportunity:${data.id}` || entry.source.startsWith(`opportunity:${data.id}#`),
        );
        const otherOutside = detail.outside.filter((entry) => !postOutside.includes(entry));

        return (
          <Card
            title={`${data.product.name} · ${data.venue.name}`}
            level={2}
            actions={
              <Row wrap gap={8}>
                {data.kind !== null ? <Chip state="plain">{t(kindWords[data.kind])}</Chip> : null}
                <Chip state={stateTone[data.state]}>{t(stateWords[data.state])}</Chip>
                <Button
                  label={t('opportunities.action.open_thread')}
                  size="small"
                  iconEnd="open"
                  onPress={() => void platform.outside.open(data.url)}
                  anchor="open-thread"
                />
              </Row>
            }
            footer={
              <Row wrap gap={8}>
                <Text size="small" tone="dim">
                  {t('opportunities.detail.found_by')}:{' '}
                  {run.state === 'ready'
                    ? t('opportunities.detail.found_by_run', {
                        at: format.dateTime(data.seen_at),
                        cost: format.money(run.data.cost_micros),
                      })
                    : data.found_by.added_by !== null
                      ? t('opportunities.detail.found_by_added', { name: data.found_by.added_by.name })
                      : t('opportunities.detail.found_by_unknown', { at: format.dateTime(data.seen_at) })}
                </Text>
                {data.found_by.query !== null ? (
                  <Chip state="plain">
                    {t('opportunities.detail.found_by_query', { query: data.found_by.query.query })}
                  </Chip>
                ) : null}
                <Grow />
                {data.found_by.run_id !== null ? (
                  <Button
                    label={t('opportunities.action.show_work')}
                    size="small"
                    kind="ghost"
                    href={go.to('RunDetail', { run: data.found_by.run_id })}
                    anchor="show-work"
                  />
                ) : null}
              </Row>
            }
          >
            <Stack gap={16}>
              <Stack gap={8}>
                <Text size="small" weight={600}>
                  {t('opportunities.detail.post_title')}
                </Text>
                {data.author !== null ? (
                  <Text size="small" tone="dim">
                    {t('opportunities.detail.author', { author: data.author })}
                  </Text>
                ) : null}
                {postOutside.length > 0 ? (
                  postOutside.map((entry, idx) => (
                    <Outside
                      key={`${entry.source}-${idx}`}
                      text={entry}
                      language={data.language ?? undefined}
                      anchor={idx === 0 ? 'post' : undefined}
                    />
                  ))
                ) : (
                  <Text size="small" tone="dim" anchor="post">
                    {t('opportunities.detail.no_post_text')}
                  </Text>
                )}
              </Stack>

              {data.missing_fact !== null ? (
                <Note
                  state="watch"
                  icon="flag"
                  title={t('opportunities.detail.missing_fact_title')}
                  anchor="missing-fact"
                >
                  <Stack gap={6}>
                    <Text size="small">{data.missing_fact}</Text>
                    <Text size="small" tone="dim">
                      {t('opportunities.detail.missing_fact_note')}
                    </Text>
                    {productKey !== undefined ? (
                      <Row>
                        <Button
                          label={t('opportunities.action.profile')}
                          size="small"
                          href={go.to('ProductProfile', { product: productKey })}
                          anchor="missing-fact-profile"
                        />
                      </Row>
                    ) : null}
                  </Stack>
                </Note>
              ) : null}

              <Card title={t('opportunities.detail.fit_title')} level={3} anchor="fit">
                <Stack gap={12}>
                  <Row wrap gap={12}>
                    <Text size="figure" face="mono">
                      {data.fit === null ? t('opportunities.list.unscored') : format.number(data.fit)}
                    </Text>
                    <Text size="small" tone="dim">
                      {data.fit === null
                        ? t('opportunities.detail.fit_unscored')
                        : t('opportunities.detail.fit_score', { fit: data.fit })}
                    </Text>
                    <Grow />
                    <Row gap={6}>
                      <Dot state={freshnessDot[data.freshness]} />
                      <Text size="small" weight={600}>
                        {`${t('opportunities.detail.freshness')}: ${t(freshnessWords[data.freshness])}`}
                      </Text>
                    </Row>
                  </Row>
                  {data.stale_at !== null ? (
                    <Text size="small" tone="dim">
                      {t('opportunities.detail.stale_at', { at: format.dateTime(data.stale_at) })}
                    </Text>
                  ) : null}
                  {data.reasons.length > 0 ? (
                    <Stack gap={6}>
                      <Text size="label" face="mono" tone="faint">
                        {t('opportunities.detail.reasons_title')}
                      </Text>
                      {data.reasons.map((one, idx) => {
                        const matched =
                          one.evidence === null
                            ? undefined
                            : otherOutside.find((entry) => entry.source === one.evidence?.source);
                        return (
                          <Stack key={`${one.reason}-${idx}`} gap={4}>
                            <Row wrap gap={6}>
                              <Dot state="fair" />
                              <Text size="small" grow>
                                {one.reason}
                              </Text>
                            </Row>
                            {matched !== undefined ? (
                              <Outside text={matched} language={data.language ?? undefined} short />
                            ) : null}
                          </Stack>
                        );
                      })}
                    </Stack>
                  ) : null}
                  <Row wrap gap={8}>
                    <Text size="tiny" tone="dim">
                      {`${t('opportunities.detail.found_by')}: `}
                      {run.state === 'ready'
                        ? t('opportunities.detail.found_by_run', {
                            at: format.dateTime(data.seen_at),
                            cost: format.money(run.data.cost_micros),
                          })
                        : data.found_by.added_by !== null
                          ? t('opportunities.detail.found_by_added', { name: data.found_by.added_by.name })
                          : t('opportunities.detail.found_by_unknown', { at: format.dateTime(data.seen_at) })}
                    </Text>
                    <Grow />
                    {data.found_by.run_id !== null ? (
                      <Button
                        label={t('opportunities.action.show_work')}
                        size="small"
                        kind="ghost"
                        href={go.to('RunDetail', { run: data.found_by.run_id })}
                      />
                    ) : null}
                  </Row>
                  <Text size="small" tone="dim">
                    {t('opportunities.detail.fit_rule')}
                  </Text>
                </Stack>
              </Card>

              <Card title={t('opportunities.detail.fit_how_title')} level={3} anchor="fit-how">
                <Stack gap={6}>
                  <Text size="small">{t('opportunities.detail.fit_how_body')}</Text>
                  <Text size="small" tone="dim">
                    {t('opportunities.detail.fit_how_fresh')}
                  </Text>
                  <Text size="small" tone="dim">
                    {t('opportunities.detail.fit_how_risks')}
                  </Text>
                  <Text size="small" tone="dim">
                    {t('opportunities.detail.fit_how_threshold')}
                  </Text>
                </Stack>
              </Card>

              <Card
                title={t('opportunities.detail.risks_title')}
                level={3}
                actions={
                  <Button
                    label={t('opportunities.action.venue')}
                    size="small"
                    kind="ghost"
                    href={go.to('VenueDetail', { venue: data.venue.id })}
                    anchor="open-venue"
                  />
                }
                anchor="risks"
              >
                <Stack gap={8}>
                  {data.risks.length === 0 ? (
                    <Text size="small" tone="dim">
                      {t('opportunities.detail.no_risks')}
                    </Text>
                  ) : (
                    data.risks.map((risk, idx) => (
                      <Row key={`${risk.risk}-${idx}`} wrap gap={8}>
                        <Dot state={risk.is_blocking ? 'foul' : 'watch'} />
                        <Text size="small">{risk.risk}</Text>
                        {risk.is_blocking ? (
                          <Chip state="foul">{t('opportunities.detail.blocking')}</Chip>
                        ) : null}
                      </Row>
                    ))
                  )}
                  {venue.state === 'ready' ? (
                    <Stack gap={4}>
                      <Text size="small" weight={600}>
                        {t('opportunities.detail.rules_title')}
                      </Text>
                      <Row wrap gap={8}>
                        <RouteMark route={data.route} />
                        <TierMark tier={data.text_tier} />
                        <Text size="small" tone="dim">
                          {venue.data.verification.last_verified_at === null
                            ? t('opportunities.detail.rules_unverified')
                            : t('opportunities.detail.rules_verified', {
                                day: format.day(venue.data.verification.last_verified_at),
                              })}
                        </Text>
                      </Row>
                      {venue.data.rules.slice(0, 3).map((r, i) => (
                        <Text key={i} size="small" tone="dim">
                          {r.text}
                        </Text>
                      ))}
                    </Stack>
                  ) : null}
                </Stack>
              </Card>

              <Card
                title={t('opportunities.detail.standing_title')}
                level={3}
                actions={
                  <Button
                    label={t('opportunities.action.accounts')}
                    size="small"
                    kind="ghost"
                    href={go.to('Accounts', {})}
                    anchor="open-accounts"
                  />
                }
                anchor="standing"
              >
                {data.account === null ? (
                  <Text size="small" tone="dim">
                    {t('opportunities.detail.no_account')}
                  </Text>
                ) : (
                  <Stack gap={6}>
                    <Row wrap gap={8}>
                      <Text size="small" face="mono" weight={600}>
                        {data.account.handle}
                      </Text>
                      {data.account_standing !== null ? (
                        <Chip state={data.account_standing.is_paused ? 'watch' : 'fair'}>
                          {t('opportunities.detail.account_standing', {
                            standing: (() => {
                              const w = lookupOf(standingStateWords, data.account_standing.standing);
                              return w !== undefined ? t(w) : data.account_standing.standing;
                            })(),
                          })}
                        </Chip>
                      ) : null}
                      {data.account_standing?.is_paused ? (
                        <Chip state="watch">{t('opportunities.detail.account_paused')}</Chip>
                      ) : null}
                    </Row>
                    {account.state === 'ready' ? (
                      <Facts
                        items={[
                          {
                            key: 'pace',
                            term: t('opportunities.detail.term_pacing'),
                            value: t('opportunities.detail.account_pace', {
                              day: account.data.pacing.day.used,
                              dayMost: account.data.pacing.day.most,
                              week: account.data.pacing.week.used,
                              weekMost: account.data.pacing.week.most,
                            }),
                          },
                          ...(account.data.promotional_share === null
                            ? []
                            : [
                                {
                                  key: 'promo',
                                  term: t('opportunities.detail.term_promo'),
                                  value: t('opportunities.detail.account_promo', {
                                    used: Math.round(account.data.promotional_share * 100),
                                    limit: account.data.promotional_limit.percent,
                                  }),
                                },
                              ]),
                        ]}
                      />
                    ) : null}
                  </Stack>
                )}
              </Card>

              <Card
                title={t('opportunities.detail.facts_title')}
                level={3}
                actions={
                  productKey !== undefined ? (
                    <Button
                      label={t('opportunities.action.profile')}
                      size="small"
                      kind="ghost"
                      href={go.to('ProductProfile', { product: productKey })}
                      anchor="open-profile"
                    />
                  ) : null
                }
              >
                <Reading read={facts}>
                  {(list) =>
                    list.items.length === 0 ? (
                      <Text size="small" tone="dim">
                        {t('opportunities.detail.no_facts')}
                      </Text>
                    ) : (
                      <Stack gap={6}>
                        {list.items.map((fact) => (
                          <Text key={fact.id} size="small">
                            {fact.statement}
                          </Text>
                        ))}
                      </Stack>
                    )
                  }
                </Reading>
              </Card>

              {data.state === 'dismissed' && data.dismissal !== null ? (
                <Note
                  state="plain"
                  icon="flag"
                  title={t('opportunities.detail.dismissed_already', {
                    reason: t(reasonWords[data.dismissal.reason]),
                  })}
                  anchor="dismissed-note"
                >
                  {data.dismissal.note}
                </Note>
              ) : null}

              {dismissedText !== null ? (
                <Note state="fair" icon="check" title={dismissedText} anchor="dismissed-result" />
              ) : null}

              <Card title={t('opportunities.detail.queue_title')} level={3}>
                <Stack gap={12}>
                  <Text size="small" tone="dim">
                    {t('opportunities.detail.queue_note')}
                  </Text>
                  {data.cannot_queue !== null
                    ? (() => {
                        const cleaned = cleanCannotQueueReason(data.cannot_queue);
                        return (
                          <Note
                            state="watch"
                            icon="info"
                            title={
                              cleaned.alreadyQueued
                                ? t('opportunities.detail.cannot_queue_already_queued')
                                : t('opportunities.detail.cannot_queue', { reason: cleaned.text })
                            }
                            actions={
                              cleaned.alreadyQueued && data.task_id !== null ? (
                                <Button
                                  label={t('opportunities.action.today')}
                                  size="small"
                                  kind="ghost"
                                  href={go.to('Main', {})}
                                />
                              ) : undefined
                            }
                          />
                        );
                      })()
                    : null}
                  <Field label={t('opportunities.detail.queue_why')}>
                    <Input
                      value={queueWhy}
                      onChange={setQueueWhy}
                      placeholder={t('opportunities.detail.queue_why_placeholder')}
                      anchor="queue-why"
                    />
                  </Field>
                  <ActAnswer
                    act={queue}
                    label={t('opportunities.action.queue')}
                    done={t('opportunities.detail.queued_done')}
                  />
                  <Row wrap gap={8}>
                    <ActButton
                      act={queue}
                      input={{
                        opportunity_id: data.id,
                        ...(queueWhy.trim() === '' ? {} : { why: queueWhy.trim() }),
                      }}
                      label={t('opportunities.action.queue')}
                      kind="ink"
                      icon="plus"
                      disabled={
                        data.cannot_queue !== null || data.state === 'queued' || data.state === 'answered'
                      }
                      anchor="queue-btn"
                      elsewhere
                    />
                    <Button
                      label={t('opportunities.action.discuss')}
                      kind="ghost"
                      href={go.to('Chats', {})}
                      anchor="discuss-btn"
                    />
                    {data.task_id !== null ? (
                      <Button
                        label={t('opportunities.action.today')}
                        size="small"
                        kind="ghost"
                        href={go.to('Main', {})}
                        anchor="open-today"
                      />
                    ) : null}
                  </Row>
                </Stack>
              </Card>

              {data.state !== 'dismissed' ? (
                <Card title={t('opportunities.detail.dismiss_title')} level={3}>
                  <Stack gap={12}>
                    <Text size="small" tone="dim">
                      {t('opportunities.detail.dismiss_note')}
                    </Text>
                    <Radios<DismissalReason>
                      label={t('opportunities.detail.dismiss_reason')}
                      value={dismissReason}
                      onChange={setDismissReason}
                      options={dismissalReasons.map((value) => ({
                        value,
                        label: t(reasonWords[value]),
                        anchor: `dismiss-reason-${value}`,
                      }))}
                    />
                    <Field label={t('opportunities.detail.dismiss_words')}>
                      <Input
                        value={dismissNote}
                        onChange={setDismissNote}
                        placeholder={t('opportunities.detail.dismiss_words_placeholder')}
                        anchor="dismiss-note"
                      />
                    </Field>
                    <ActAnswer
                      act={dismiss}
                      label={t('opportunities.action.dismiss')}
                      done={dismissedText ?? t('opportunities.detail.dismissed_done_plain')}
                    />
                    <Row>
                      <ActButton
                        act={dismiss}
                        input={{
                          opportunity_id: data.id,
                          reason: dismissReason,
                          ...(dismissNote.trim() === '' ? {} : { note: dismissNote.trim() }),
                        }}
                        label={t('opportunities.action.dismiss')}
                        anchor="dismiss-btn"
                        elsewhere
                      />
                    </Row>
                  </Stack>
                </Card>
              ) : null}
            </Stack>
          </Card>
        );
      }}
    </Reading>
  );
}
