/** Plan items grouped by surface with reason, evidence_class, running mode, accept/dispute/undo (18a §7.5, §14 row 38). */
import { standingKindWord } from '@superseo/i18n';
import { ActAnswer, ActButton } from '@superseo/screens/answer';
import { openCompanion } from '@superseo/screens/companion';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { DecidedWithoutYou, DecisionWaits, RouteMark, TierMark } from '@superseo/screens/records';
import { usePreferences } from '@superseo/screens/session';
import {
  Button,
  Card,
  Chip,
  Col,
  Empty,
  Field,
  Input,
  Link,
  Mono,
  Note,
  Row,
  Stack,
  Table,
  Tag,
  Text,
} from '@superseo/ui';
import { useState } from 'react';

const { useAct, useGo } = screenHooks('Onboard4Plan');

type PlanItem = DataOf<'main', 'plan.get'>['items'][number];
type Decision = DataOf<'main', 'decision.list'>['items'][number];

const surfaceKey = {
  search: 'onboard4Plan.surface.search',
  answers: 'onboard4Plan.surface.answers',
  stores: 'onboard4Plan.surface.stores',
  oss: 'onboard4Plan.surface.oss',
  communities: 'onboard4Plan.surface.communities',
  outreach: 'onboard4Plan.surface.outreach',
  site: 'onboard4Plan.surface.site',
  platform: 'onboard4Plan.surface.platform',
  measure: 'onboard4Plan.surface.measure',
  knowledge: 'onboard4Plan.surface.knowledge',
} as const satisfies Record<string, string>;

const evidenceKey = {
  documented: 'onboard4Plan.evidence.documented',
  measured: 'onboard4Plan.evidence.measured',
  vendor_published: 'onboard4Plan.evidence.vendor_published',
  practitioner: 'onboard4Plan.evidence.practitioner',
  own_results: 'onboard4Plan.evidence.own_results',
} as const satisfies Record<string, string>;

const waitsKey = {
  over_budget: 'onboard4Plan.waits.over_budget',
  new_connection: 'onboard4Plan.waits.new_connection',
  audience_waits: 'onboard4Plan.waits.audience_waits',
  discards_campaign: 'onboard4Plan.waits.discards_campaign',
  not_ours: 'onboard4Plan.waits.not_ours',
  insight_disputed: 'onboard4Plan.waits.insight_disputed',
  in_discussion: 'onboard4Plan.waits.in_discussion',
  answered: 'onboard4Plan.waits.answered',
} as const satisfies Record<PlanItem['waits_because'][number], string>;

const stateKey = {
  proposed: 'onboard4Plan.items.state.proposed',
  accepted: 'onboard4Plan.items.state.accepted',
  disputed: 'onboard4Plan.items.state.disputed',
  running: 'onboard4Plan.items.state.running',
  done: 'onboard4Plan.items.state.done',
  withdrawn: 'onboard4Plan.items.state.withdrawn',
} as const;

export function PlanItemsBySurface({
  productId,
  items,
  decisions,
}: {
  productId: string;
  items: readonly PlanItem[];
  decisions: readonly Decision[];
}) {
  const { t, format, locale } = useWords();
  const { mode } = usePreferences();
  const go = useGo();
  const [disputingId, setDisputingId] = useState<string | null>(null);
  const [reason, setReason] = useState('');

  const accept = useAct('plan.item_accept', { refresh: ['plan.get', 'decision.list'], queues: true });
  const dispute = useAct('plan.item_dispute', {
    refresh: ['plan.get', 'decision.list'],
    onDone: () => {
      setDisputingId(null);
      setReason('');
    },
  });
  const undo = useAct('decision.undo', { refresh: ['plan.get', 'decision.list'] });

  const openItems = items.filter((item) => item.state === 'proposed');

  if (items.length === 0) {
    return (
      <Card body="normal">
        <Empty icon="list">{t('onboard4Plan.items.empty')}</Empty>
      </Card>
    );
  }

  const grouped = new Map<string, PlanItem[]>();
  for (const item of items) {
    const list = grouped.get(item.surface) ?? [];
    list.push(item);
    grouped.set(item.surface, list);
  }

  const runLabel = (item: PlanItem): string => {
    if (item.runs.how === 'alone') {
      return item.runs.standing_kind !== null
        ? t('onboard4Plan.items.how.alone_kind', {
            kind: standingKindWord(locale, item.runs.standing_kind),
          })
        : t('onboard4Plan.items.how.alone');
    }
    if (item.runs.how === 'yes_each') {
      return item.runs.standing_kind !== null
        ? t('onboard4Plan.items.how.standing_step5')
        : t('onboard4Plan.items.how.yes_each');
    }
    if (item.runs.how === 'by_hand') return t('onboard4Plan.items.how.by_hand');
    return t('onboard4Plan.items.how.nothing');
  };

  const humanizeGateSays = (says: string): string => {
    const cleaned = says.trim().replace(/[.;]+$/, '');
    if (
      /releases?\s+the\s+(?:first\s+set\s+of\s+)?prompts(?:\s+and\s+confirms\s+the\s+budget)?/i.test(cleaned)
    ) {
      return 'Approve the drafted AI test questions';
    }
    return cleaned;
  };

  const decisionByRecord = new Map<string, Decision>();
  for (const decision of decisions) {
    if (decision.record_kind === 'plan_item') decisionByRecord.set(decision.record_id, decision);
  }

  return (
    <Stack gap={16}>
      <ActAnswer
        act={accept}
        label={t('onboard4Plan.items.accept')}
        done={t('onboard4Plan.items.accepted_ok')}
      />
      <ActAnswer
        act={dispute}
        label={t('onboard4Plan.items.dispute')}
        done={t('onboard4Plan.items.disputed_ok')}
      />
      <ActAnswer act={undo} label={t('onboard4Plan.items.cancel')} />

      {openItems.length > 1 ? (
        <Card body="tight">
          <Row gap={12} justify="spread" align="center" wrap>
            <Text size="small" tone="dim">
              {t('onboard4Plan.items.open_summary', { count: openItems.length })}
            </Text>
            <Button
              label={t('onboard4Plan.items.accept_all_count', { count: openItems.length })}
              size="small"
              kind="ink"
              anchor="accept-all-open"
              disabled={accept.whyNot !== null || accept.isBusy}
              reason={accept.whyNot ?? undefined}
              call={{ operation: 'plan.item_accept', input: { item_id: openItems[0]?.id ?? '' } }}
              onPress={() => {
                if (accept.whyNot !== null) return;
                for (const item of openItems) {
                  void accept.act({ item_id: item.id });
                }
              }}
            />
          </Row>
        </Card>
      ) : null}

      {[...grouped.entries()].map(([surface, groupItems]) => {
        const key = surfaceKey[surface as keyof typeof surfaceKey];
        const title = key !== undefined ? t(key) : surface;
        return (
          <Card key={surface} title={title} level={2} note={format.number(groupItems.length)} body="flush">
            <Table
              label={title}
              rows={groupItems}
              keyOf={(item) => item.id}
              anchorOf={(item) => `plan-item-${item.id}`}
              minWidth={860}
              columns={[
                {
                  key: 'item',
                  head: t('onboard4Plan.items.col.item'),
                  share: 3.4,
                  text: (item) => `${item.title}. ${item.reason}`,
                  cell: (item) => {
                    const decision = decisionByRecord.get(item.id);
                    const openFacts = item.facts_needed.filter((f) => f.state === 'open');
                    const threadWay =
                      item.thread_id !== null ? go.way('Chats', { thread: item.thread_id }) : null;
                    const knowledgeWay = go.way('Knowledge', { surface: item.surface });
                    const evidenceRaw =
                      item.evidence_class !== null
                        ? evidenceKey[item.evidence_class as keyof typeof evidenceKey] !== undefined
                          ? t(evidenceKey[item.evidence_class as keyof typeof evidenceKey])
                          : item.evidence_class
                        : null;
                    const evidenceWord =
                      evidenceRaw !== null && evidenceRaw.length > 0
                        ? `${evidenceRaw[0]?.toUpperCase() ?? ''}${evidenceRaw.slice(1)}`
                        : null;
                    const waitsReasons = [...new Set(item.waits_because.map((why) => t(waitsKey[why])))];
                    return (
                      <Stack gap={6}>
                        <Text weight={600}>{item.title}</Text>
                        {item.detail !== '' && item.detail !== item.title ? (
                          <Text size="small">{item.detail}</Text>
                        ) : null}
                        <Text size="small" tone="dim">
                          {item.reason}
                        </Text>
                        <Row gap={6} wrap>
                          {mode === 'power' &&
                          item.playbook_key !== null &&
                          item.playbook_row_version !== null ? (
                            <Mono size="tiny" tone="faint">
                              {t('onboard4Plan.items.playbook', {
                                key: item.playbook_key,
                                version: item.playbook_row_version,
                              })}
                            </Mono>
                          ) : null}
                          {evidenceWord !== null ? (
                            knowledgeWay.href !== undefined ? (
                              <Link href={knowledgeWay.href}>
                                <Tag>
                                  {t('onboard4Plan.items.evidence_open', {
                                    kind: evidenceWord,
                                  })}
                                </Tag>
                              </Link>
                            ) : (
                              <Tag>
                                {t('onboard4Plan.items.evidence_open', {
                                  kind: evidenceWord,
                                })}
                              </Tag>
                            )
                          ) : null}
                          <Chip
                            state={
                              item.state === 'accepted' || item.state === 'done'
                                ? 'fair'
                                : item.state === 'disputed'
                                  ? 'magenta'
                                  : 'plain'
                            }
                          >
                            {item.state === 'running' &&
                            item.gate_state === 'blocked_until' &&
                            item.blocked_until !== null
                              ? t('onboard4Plan.items.wait_until', { day: format.day(item.blocked_until) })
                              : item.state === 'running' && item.gate_state === 'blocked_on'
                                ? t('onboard4Plan.items.wait_gate')
                                : t(stateKey[item.state])}
                          </Chip>
                        </Row>
                        {openFacts.map((fact) => {
                          const isQuestion = fact.question.trim().endsWith('?');
                          const cleaned = fact.question.replace(/\bso the 0 is\b/i, 'so the $0 is');
                          return (
                            <Text key={fact.question} size="tiny" tone="watch">
                              {t(
                                isQuestion
                                  ? 'onboard4Plan.items.facts_open'
                                  : 'onboard4Plan.items.facts_detail',
                                {
                                  question: cleaned,
                                },
                              )}
                            </Text>
                          );
                        })}
                        {item.state === 'proposed' ? (
                          <Col gap={4}>
                            {item.default_action === 'accept' ? (
                              <DecisionWaits
                                would={t('onboard4Plan.defaults.waits_accepted')}
                                answer_by={item.answer_by}
                              />
                            ) : waitsReasons.length > 0 ? (
                              <Text size="tiny" tone="watch">
                                {waitsReasons.join(' ')}
                              </Text>
                            ) : (
                              <DecisionWaits would={null} answer_by={item.answer_by} />
                            )}
                          </Col>
                        ) : null}
                        {item.defaulted_at !== null ? (
                          <DecidedWithoutYou
                            planItem
                            decision={{
                              id: decision?.id ?? `plan_item:${item.id}`,
                              at: item.defaulted_at,
                              can_undo: decision?.can_undo ?? item.can_undo,
                            }}
                            name={item.title}
                            undo={undo}
                          />
                        ) : null}
                        {item.state === 'disputed' && item.dispute_reason !== null ? (
                          <Note state="magenta">
                            <Stack gap={4}>
                              <Text size="small">
                                {t('onboard4Plan.items.dispute_reason', {
                                  reason: item.dispute_reason,
                                })}
                              </Text>
                              {threadWay?.href !== undefined && item.thread_id !== null ? (
                                <Button
                                  label={t('onboard4Plan.items.open_thread')}
                                  size="small"
                                  kind="ghost"
                                  icon="chat"
                                  onPress={() =>
                                    openCompanion({
                                      productId,
                                      threadId: item.thread_id,
                                      anchor: { kind: 'plan_item', id: item.id, name: item.title },
                                    })
                                  }
                                />
                              ) : null}
                            </Stack>
                          </Note>
                        ) : null}
                        {disputingId === item.id ? (
                          <Stack gap={8}>
                            <Field label={t('onboard4Plan.items.dispute_label')}>
                              <Input
                                anchor={`dispute-reason-${item.id}`}
                                value={reason}
                                onChange={setReason}
                                placeholder={t('onboard4Plan.items.dispute_placeholder')}
                              />
                            </Field>
                            <Row gap={8}>
                              <ActButton
                                act={dispute}
                                input={{ item_id: item.id, reason: reason.trim() }}
                                label={t('onboard4Plan.items.dispute_submit')}
                                size="small"
                                kind="primary"
                                disabled={reason.trim() === ''}
                                elsewhere
                              />
                              <Button
                                label={t('onboard4Plan.items.cancel')}
                                size="small"
                                kind="ghost"
                                onPress={() => {
                                  setDisputingId(null);
                                  setReason('');
                                }}
                              />
                            </Row>
                          </Stack>
                        ) : null}
                      </Stack>
                    );
                  },
                },
                {
                  key: 'route',
                  head: t('onboard4Plan.items.col.route'),
                  share: 1.7,
                  text: (item) => [item.route, item.text_tier].filter(Boolean).join(' '),
                  cell: (item) => (
                    <Col gap={4} align="start">
                      {item.route !== null ? <RouteMark route={item.route} /> : null}
                      {item.text_tier !== null ? <TierMark tier={item.text_tier} /> : null}
                    </Col>
                  ),
                },
                {
                  key: 'how',
                  head: t('onboard4Plan.items.col.how'),
                  share: 1.9,
                  cell: (item) => (
                    <Chip
                      state={
                        item.runs.how === 'alone' ||
                        item.runs.how === 'nothing' ||
                        (item.runs.how === 'yes_each' && item.runs.standing_kind !== null)
                          ? 'sea'
                          : 'plain'
                      }
                    >
                      {runLabel(item)}
                    </Chip>
                  ),
                },
                {
                  key: 'gate',
                  head: t('onboard4Plan.items.col.gate'),
                  share: 1.6,
                  cell: (item) =>
                    item.gates.length === 0
                      ? t('onboard4Plan.items.gate_none')
                      : item.gates.map((g) => humanizeGateSays(g.says)).join(' · '),
                },
                {
                  key: 'lead',
                  head: t('onboard4Plan.items.col.lead'),
                  share: 0.9,
                  cell: (item) =>
                    item.lead_time_days !== null
                      ? t('onboard4Plan.items.lead_days', { count: item.lead_time_days })
                      : t('onboard4Plan.items.lead_none'),
                },
                {
                  key: 'effort',
                  head: t('onboard4Plan.items.col.effort'),
                  share: 1.0,
                  cell: (item) =>
                    item.effort_minutes === 0
                      ? t('onboard4Plan.items.effort_none')
                      : item.is_weekly
                        ? t('onboard4Plan.items.effort_weekly', { minutes: item.effort_minutes })
                        : t('onboard4Plan.items.effort_once', { minutes: item.effort_minutes }),
                },
                {
                  key: 'call',
                  head: t('onboard4Plan.items.col.call'),
                  share: 1.75,
                  quiet: true,
                  cell: (item) => (
                    <Row gap={6} wrap>
                      {item.state === 'proposed' || item.state === 'disputed' ? (
                        <ActButton
                          act={accept}
                          input={{ item_id: item.id }}
                          label={t('onboard4Plan.items.accept')}
                          name={t('onboard4Plan.items.accept_one', { title: item.title })}
                          size="small"
                          kind="ink"
                          anchor={`accept-${item.id}`}
                          elsewhere
                        />
                      ) : null}
                      {item.state === 'proposed' || item.state === 'accepted' ? (
                        <Button
                          label={t('onboard4Plan.items.dispute')}
                          name={t('onboard4Plan.items.dispute_one', { title: item.title })}
                          size="small"
                          kind="ghost"
                          anchor={`dispute-${item.id}`}
                          onPress={() => {
                            setDisputingId(item.id);
                            setReason('');
                          }}
                        />
                      ) : null}
                      <Button
                        label={t('onboard4Plan.items.ask')}
                        name={t('onboard4Plan.items.ask_one', { title: item.title })}
                        size="small"
                        kind="ghost"
                        icon="spark"
                        anchor={`ask-${item.id}`}
                        onPress={() =>
                          openCompanion({
                            productId,
                            anchor: { kind: 'plan_item', id: item.id, name: item.title },
                            ...(item.thread_id === null ? {} : { threadId: item.thread_id }),
                          })
                        }
                      />
                    </Row>
                  ),
                },
              ]}
            />
          </Card>
        );
      })}
    </Stack>
  );
}
