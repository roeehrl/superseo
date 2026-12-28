/** Starter standing approval cards with 3 example drafts for Onboard5Connect (18a §7.6, §14 row 38). */
import { ActAnswer, ActButton, ListReading, Reading } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Outside, useStandingName } from '@superseo/screens/records';
import {
  Button,
  Card,
  Chip,
  Col,
  Empty,
  Field,
  List,
  ListRow,
  Note,
  Panel,
  Row,
  Stack,
  Text,
  Textarea,
} from '@superseo/ui';
import { useState } from 'react';

const { useRead, useAct, useGo } = screenHooks('Onboard5Connect');

type StandingPage = DataOf<'main', 'standing.list'>;

function StarterExamples({ standingId }: { standingId: string }) {
  const { t, format } = useWords();
  const detail = useRead('standing.get', { standing_approval_id: standingId }, { events: ['standing.*'] });
  return (
    <Reading read={detail}>
      {(data) => {
        if (data.examples.length === 0) return null;
        const outside = detail.state === 'ready' ? detail.outside : [];
        return (
          <Col gap={8}>
            <Text size="tiny" face="mono" tone="faint">
              {t('onboard5Connect.starters.examples', { count: data.examples.length })}
            </Text>
            {data.examples.slice(0, 3).map((example) => {
              const passed = example.checks.filter((c) => c.stands === 'pass').length;
              const answeredSource = example.answers?.source ?? null;
              const matchingOutside =
                answeredSource !== null ? outside.filter((o) => o.source === answeredSource) : [];
              return (
                <Panel key={example.id} look="well" gap={4}>
                  <Row gap={8} wrap>
                    <Text weight={600} size="small">
                      {example.title}
                    </Text>
                    <Chip state={passed === example.checks.length ? 'fair' : 'watch'}>
                      {t('onboard5Connect.starters.checks_passed', {
                        passed: format.number(passed),
                        total: format.number(example.checks.length),
                      })}
                    </Chip>
                  </Row>
                  {matchingOutside.map((entry) => (
                    <Outside key={`${entry.source}-${entry.read_at}`} text={entry} short />
                  ))}
                  {example.body !== null ? (
                    <Text size="small" tone="dim">
                      {example.body}
                    </Text>
                  ) : null}
                </Panel>
              );
            })}
          </Col>
        );
      }}
    </Reading>
  );
}

export function StartersCard({ standings }: { standings: ReadPages<StandingPage> }) {
  const { t, format } = useWords();
  const go = useGo();
  const standingName = useStandingName();
  const [decliningId, setDecliningId] = useState<string | null>(null);
  const [declineReason, setDeclineReason] = useState('');
  const decline = useAct('standing.decline', {
    refresh: ['standing.list', 'queue.runway_get'],
    onDone: () => {
      setDecliningId(null);
      setDeclineReason('');
    },
  });
  const standingWay = go.way('StandingApprovals');

  return (
    <Card
      title={t('onboard5Connect.starters.title')}
      level={2}
      note={t('onboard5Connect.starters.note')}
      body="flush"
      actions={
        <Button label={t('onboard5Connect.open_standing')} size="small" kind="ghost" {...standingWay} />
      }
    >
      <Stack gap={0}>
        <Col pad={16}>
          <Text size="small" tone="dim">
            {t('onboard5Connect.starters.intro')}
          </Text>
        </Col>
        <ActAnswer
          act={decline}
          label={t('onboard5Connect.starters.not_now')}
          done={t('onboard5Connect.starters.declined_ok')}
        />
        <ListReading
          read={standings}
          empty={
            <Col pad={16}>
              <Empty icon="approve">{t('onboard5Connect.starters.empty')}</Empty>
            </Col>
          }
        >
          {(items) => (
            <List label={t('onboard5Connect.starters.title')}>
              {items.map((item, index) => {
                const detailWay = go.way('StandingApprovalDetail', { standing: item.id });
                const capText = [
                  ...(item.caps.per_day !== null
                    ? [t('onboard5Connect.starters.caps_day', { count: item.caps.per_day })]
                    : []),
                  ...(item.caps.per_week !== null
                    ? [t('onboard5Connect.starters.caps_week', { count: item.caps.per_week })]
                    : []),
                  t('onboard5Connect.starters.ends', { day: format.day(item.ends_at) }),
                ].join(' · ');

                return (
                  <ListRow
                    key={item.id}
                    anchor={`standing-${item.id}`}
                    top
                    last={index === items.length - 1}
                    title={standingName(item)}
                    meta={capText}
                  >
                    <Stack gap={8}>
                      <Text size="small">{item.sentence}</Text>
                      {item.no_longer_possible !== null ? (
                        <Note state="watch" title={t('onboard5Connect.starters.needs_account')}>
                          {item.no_longer_possible}
                        </Note>
                      ) : null}
                      <StarterExamples standingId={item.id} />
                      <Row gap={8} wrap>
                        <Button
                          {...detailWay}
                          label={t('onboard5Connect.starters.read_give')}
                          size="small"
                          kind="ink"
                          disabled={detailWay.disabled || item.no_longer_possible !== null}
                        />
                        <Button
                          label={t('onboard5Connect.starters.not_now')}
                          name={t('onboard5Connect.starters.not_now_one', { name: standingName(item) })}
                          size="small"
                          kind="ghost"
                          anchor={`standing-decline-${item.id}`}
                          disabled={item.may_approve !== null && !item.may_approve.allowed}
                          reason={
                            item.may_approve !== null && !item.may_approve.allowed
                              ? (item.may_approve.why ?? t('onboard5Connect.starters.cannot_approve'))
                              : undefined
                          }
                          onPress={() => {
                            setDecliningId(item.id);
                            setDeclineReason('');
                          }}
                        />
                      </Row>
                      {decliningId === item.id ? (
                        <Stack gap={8} anchor={`standing-decline-form-${item.id}`}>
                          <Field label={t('onboard5Connect.starters.decline_prompt')}>
                            <Textarea
                              value={declineReason}
                              onChange={setDeclineReason}
                              rows={2}
                              maxLength={1000}
                              placeholder={t('onboard5Connect.starters.decline_placeholder')}
                              anchor={`standing-decline-reason-${item.id}`}
                            />
                          </Field>
                          <Row gap={8}>
                            <ActButton
                              act={decline}
                              input={{
                                standing_approval_id: item.id,
                                reason: declineReason.trim(),
                              }}
                              label={t('onboard5Connect.starters.decline_send')}
                              kind="ink"
                              size="small"
                              anchor={`standing-decline-send-${item.id}`}
                              disabled={declineReason.trim() === ''}
                              elsewhere
                            />
                            <Button
                              label={t('onboard5Connect.starters.decline_cancel')}
                              size="small"
                              kind="ghost"
                              onPress={() => {
                                setDecliningId(null);
                                setDeclineReason('');
                              }}
                            />
                          </Row>
                        </Stack>
                      ) : null}
                    </Stack>
                  </ListRow>
                );
              })}
            </List>
          )}
        </ListReading>
        <Col pad={16}>
          <Note state="magenta" title={t('onboard5Connect.starters.always_yes')}>
            {t('onboard5Connect.starters.always_yes_body')}
          </Note>
        </Col>
      </Stack>
    </Card>
  );
}
