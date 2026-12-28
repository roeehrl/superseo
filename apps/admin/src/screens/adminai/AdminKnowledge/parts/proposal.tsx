/** Selected proposal detail card with diff, lesson record, evidence outside quotes, gate and actions. */
import { ActButton, Reading } from '@superseo/screens/answer';
import { useRole } from '@superseo/screens/data';
import { screenHooks, useEngine, useHold, useWords } from '@superseo/screens/define';
import { Outside, type OutsideText } from '@superseo/screens/records';
import {
  Button,
  Card,
  Chip,
  Col,
  Del,
  Empty,
  Facts,
  Field,
  Input,
  Ins,
  Link,
  List,
  ListRow,
  Note,
  Row,
  Stack,
  Tag,
  Text,
  Textarea,
  useTheme,
} from '@superseo/ui';
import { Sounding } from '@superseo/ui/charts';
import { useState } from 'react';
import { View } from 'react-native';
import {
  directionWords,
  evidenceClassWords,
  fieldLabel,
  formatFieldValue,
  heldForWords,
  isSafeHttpUrl,
  kindWords,
  type ProposalDetail,
  type ProposalRow,
  productTypeWords,
  proposalStateTone,
  proposalStateWords,
  retiredReasonWords,
  sizeBandWords,
  strengthWords,
  surfaceWords,
} from './types.ts';

const { useRead, useAct, useForm, useParams, useGo } = screenHooks('AdminKnowledge');

function ProposalBody({
  proposal,
  outside,
  queue,
}: {
  proposal: ProposalDetail;
  outside: readonly OutsideText[];
  queue: readonly ProposalRow[];
}) {
  const { t, format, locale } = useWords();
  const { platform } = useEngine();
  const role = useRole();
  const [, setParams] = useParams();
  const go = useGo();
  const [actionMode, setActionMode] = useState<'none' | 'reject' | 'ask'>('none');
  const [overrideReason, setOverrideReason] = useState('');
  const [approveReason, setApproveReason] = useState('');

  useHold('dirty', approveReason.trim().length > 0 || overrideReason.trim().length > 0);

  const isOwner = role === 'owner';
  const index = queue.findIndex((p) => p.id === proposal.id);
  const prev = index > 0 ? queue[index - 1] : undefined;
  const next = index >= 0 && index < queue.length - 1 ? queue[index + 1] : undefined;

  const approve = useAct('review.approve', {
    refresh: ['review.list', 'review.get', 'knowledge.list', 'knowledge.get'],
    onDone: () => {
      setApproveReason('');
      setOverrideReason('');
    },
  });

  const rejectForm = useForm('review.reject', {
    initial: { proposal_id: proposal.id, reason: '' },
    record: proposal.id,
    refresh: ['review.list', 'review.get'],
    onDone: () => setActionMode('none'),
  });

  const askForm = useForm('review.ask', {
    initial: { proposal_id: proposal.id, question: '' },
    record: proposal.id,
    refresh: ['review.list', 'review.get'],
    onDone: () => setActionMode('none'),
  });

  const isOpen = proposal.state === 'proposed' || proposal.state === 'compared';
  const gate = proposal.gate;
  const canOverride = isOwner && gate !== null && !gate.is_met && gate.can_be_overridden;
  const approveReasonTrimmed = approveReason.trim();
  const overrideReasonTrimmed = overrideReason.trim();
  const approveReasonError =
    approveReasonTrimmed.length > 0 && approveReasonTrimmed.length < 3
      ? t('adminKnowledge.proposal.reason_too_short')
      : undefined;
  const overrideReasonError =
    overrideReasonTrimmed.length > 0 && overrideReasonTrimmed.length < 3
      ? t('adminKnowledge.proposal.reason_too_short')
      : undefined;
  const hasOverride = canOverride && overrideReasonTrimmed.length >= 3;
  const gateBlocked = proposal.needs_comparison && gate !== null && !gate.is_met && !hasOverride;
  const approveDisabledReason =
    approveReasonError ??
    overrideReasonError ??
    (gateBlocked ? (gate?.why ?? t('adminKnowledge.proposal.gate_blocked')) : undefined);

  const proposer =
    proposal.proposed_by.by === 'research_run'
      ? t('adminKnowledge.proposal.proposed_run')
      : proposal.proposed_by.by === 'lesson'
        ? t('adminKnowledge.proposal.proposed_lesson')
        : t('adminKnowledge.proposal.proposed_staff', { name: proposal.proposed_by.name ?? '' });

  return (
    <Card
      title={proposal.title}
      level={2}
      anchor="open-proposal"
      actions={
        <Row wrap gap={6} align="center">
          <Chip state={proposalStateTone(proposal.state)}>{t(proposalStateWords[proposal.state])}</Chip>
          {index >= 0 ? (
            <>
              <Button
                label={t('adminKnowledge.proposal.prev')}
                icon="up"
                size="small"
                disabled={prev === undefined}
                onPress={() => prev && setParams({ proposal: prev.id })}
              />
              <Button
                label={t('adminKnowledge.proposal.next')}
                icon="down"
                size="small"
                disabled={next === undefined}
                onPress={() => next && setParams({ proposal: next.id })}
              />
              <Text size="small" tone="faint">
                {t('adminKnowledge.proposal.position', { index: index + 1, total: queue.length })}
              </Text>
            </>
          ) : null}
        </Row>
      }
      footer={
        isOpen ? (
          <Stack gap={12}>
            <Row wrap gap={8}>
              <ActButton
                act={approve}
                input={{
                  proposal_id: proposal.id,
                  ...(gate?.comparison ? { eval_run_id: gate.comparison.id } : {}),
                  ...(approveReasonTrimmed.length >= 3 ? { reason: approveReasonTrimmed } : {}),
                  ...(hasOverride ? { override_reason: overrideReasonTrimmed } : {}),
                }}
                label={t('adminKnowledge.proposal.approve')}
                kind="primary"
                icon="check"
                anchor="proposal-approve"
                reason={approveDisabledReason}
                done={t('adminKnowledge.proposal.approved_done')}
              />
              <Button
                label={t('adminKnowledge.proposal.reject_open')}
                icon="x"
                anchor="proposal-reject-open"
                onPress={() => setActionMode(actionMode === 'reject' ? 'none' : 'reject')}
              />
              <Button
                label={t('adminKnowledge.proposal.ask_open')}
                kind="ghost"
                anchor="proposal-ask-open"
                disabled={proposal.state !== 'proposed'}
                reason={
                  proposal.state !== 'proposed' ? t('adminKnowledge.proposal.ask_only_proposed') : undefined
                }
                onPress={() => setActionMode(actionMode === 'ask' ? 'none' : 'ask')}
              />
            </Row>

            {actionMode === 'reject' ? (
              <Stack gap={8}>
                <Field label={t('adminKnowledge.proposal.reject_reason')} error={rejectForm.errors.reason}>
                  <Textarea
                    value={String(rejectForm.values.reason ?? '')}
                    onChange={(value) => rejectForm.set({ reason: value })}
                    anchor="proposal-reject-reason"
                  />
                </Field>
                <ActButton
                  form={rejectForm}
                  label={t('adminKnowledge.proposal.reject_submit')}
                  anchor="proposal-reject-submit"
                  done={t('adminKnowledge.proposal.rejected_done')}
                />
              </Stack>
            ) : null}

            {actionMode === 'ask' ? (
              <Stack gap={8}>
                <Field label={t('adminKnowledge.proposal.ask_question')} error={askForm.errors.question}>
                  <Textarea
                    value={String(askForm.values.question ?? '')}
                    onChange={(value) => askForm.set({ question: value })}
                    anchor="proposal-ask-question"
                  />
                </Field>
                <ActButton
                  form={askForm}
                  label={t('adminKnowledge.proposal.ask_submit')}
                  anchor="proposal-ask-submit"
                  done={t('adminKnowledge.proposal.asked_done')}
                />
              </Stack>
            ) : null}
          </Stack>
        ) : (
          <Text size="small" tone="dim">
            {t('adminKnowledge.proposal.already_decided', {
              state: t(proposalStateWords[proposal.state]),
            })}
          </Text>
        )
      }
    >
      <Stack gap={16}>
        <Row wrap gap={8}>
          <Tag>{t(kindWords[proposal.kind])}</Tag>
          {proposal.surface === null ? null : <Tag>{t(surfaceWords[proposal.surface])}</Tag>}
          {proposal.product_types.map((pt) => (
            <Tag key={pt}>{t(productTypeWords[pt])}</Tag>
          ))}
          <Text size="small" tone="dim">
            {proposer}
          </Text>
          {proposal.expires_at === null || !isOpen ? null : (
            <Tag look="plain">
              {t('adminKnowledge.proposal.expires_at', { at: format.day(proposal.expires_at) })}
            </Tag>
          )}
          {proposal.graded_by.length === 0 ? null : (
            <Text size="small" tone="faint">
              {t('adminKnowledge.proposal.graded_by', { graders: format.list(proposal.graded_by) })}
            </Text>
          )}
        </Row>

        {proposal.question === null ? null : (
          <Note state="watch" title={t('adminKnowledge.proposal.question_title')} anchor="proposal-question">
            <Stack gap={4}>
              <Text size="small">{proposal.question}</Text>
              {proposal.asked_at === null ? null : (
                <Text size="small" tone="faint">
                  {t('adminKnowledge.proposal.question_asked_at', { at: format.dateTime(proposal.asked_at) })}
                </Text>
              )}
            </Stack>
          </Note>
        )}

        {proposal.record === null ? null : (
          <Card title={t('adminKnowledge.proposal.record_title')} level={4} anchor="lesson-record">
            <Facts
              termWidth={150}
              items={[
                {
                  key: 'claim',
                  term: t('adminKnowledge.proposal.record_claim'),
                  value: proposal.record.claim,
                },
                {
                  key: 'direction',
                  term: t('adminKnowledge.proposal.record_direction'),
                  value: (
                    <Chip
                      state={
                        proposal.record.direction === 'helped'
                          ? 'fair'
                          : proposal.record.direction === 'hurt'
                            ? 'foul'
                            : 'plain'
                      }
                    >
                      {t(directionWords[proposal.record.direction])}
                    </Chip>
                  ),
                },
                {
                  key: 'evidence_class',
                  term: t('adminKnowledge.proposal.record_evidence_class'),
                  value: t(evidenceClassWords[proposal.record.evidence_class]),
                },
                {
                  key: 'size',
                  term: t('adminKnowledge.proposal.record_size'),
                  value: t(sizeBandWords[proposal.record.size]),
                },
                {
                  key: 'held_for',
                  term: t('adminKnowledge.proposal.record_held_for'),
                  value: t(heldForWords[proposal.record.held_for]),
                },
                {
                  key: 'surface',
                  term: t('adminKnowledge.proposal.record_surface'),
                  value: t(surfaceWords[proposal.record.surface]),
                },
                {
                  key: 'product_type',
                  term: t('adminKnowledge.proposal.record_product_type'),
                  value: t(productTypeWords[proposal.record.product_type]),
                },
                ...(proposal.record.place === null
                  ? []
                  : [
                      {
                        key: 'place',
                        term: t('adminKnowledge.proposal.record_place'),
                        value: proposal.record.place,
                      },
                    ]),
                {
                  key: 'mechanism',
                  term: t('adminKnowledge.proposal.record_mechanism'),
                  value: proposal.record.mechanism,
                },
                ...(proposal.record.relates_to === null
                  ? []
                  : [
                      {
                        key: 'relates_to',
                        term: t('adminKnowledge.proposal.record_relates_to'),
                        value: (
                          <Link href={go.to('AdminKnowledge', { item: proposal.record.relates_to })}>
                            {proposal.record.relates_to}
                          </Link>
                        ),
                      },
                    ]),
              ]}
            />
          </Card>
        )}

        {proposal.note === '' ? null : (
          <Col gap={4}>
            <Text size="small" weight={600}>
              {t('adminKnowledge.proposal.note_title')}
            </Text>
            <Text size="small" tone="dim">
              {proposal.note}
            </Text>
          </Col>
        )}

        <Stack gap={8}>
          <Text size="small" weight={600}>
            {t('adminKnowledge.proposal.changes_title')}
          </Text>
          <List label={t('adminKnowledge.proposal.changes_title')}>
            {proposal.changes.map((change, idx) => (
              <ListRow
                key={`${change.action}-${change.item?.id ?? idx}`}
                anchor={`diff-${idx + 1}`}
                title={
                  change.item === null
                    ? t('adminKnowledge.proposal.change_add')
                    : `${change.action === 'retire' ? t('adminKnowledge.proposal.change_retire') : t('adminKnowledge.proposal.change_edit')} · ${change.item.title}`
                }
                last={idx === proposal.changes.length - 1}
                meta={
                  change.item === null && change.action === 'add' ? undefined : (
                    <Tag
                      look={
                        change.action === 'add' ? 'shallows' : change.action === 'edit' ? 'land' : 'plain'
                      }
                    >
                      {change.action === 'add'
                        ? t('adminKnowledge.proposal.change_add')
                        : change.action === 'edit'
                          ? t('adminKnowledge.proposal.change_edit')
                          : t('adminKnowledge.proposal.change_retire')}
                    </Tag>
                  )
                }
              >
                <Stack gap={6}>
                  {change.is_outdated ? (
                    <Note state="watch" title={t('adminKnowledge.proposal.outdated')} />
                  ) : null}
                  {change.retired_reason === null ? null : (
                    <Text size="small" tone="dim">
                      {t('adminKnowledge.proposal.retired_reason', {
                        reason: t(retiredReasonWords[change.retired_reason]),
                      })}
                    </Text>
                  )}
                  {change.replaced_by === null ? null : (
                    <Text size="small" tone="dim">
                      {t('adminKnowledge.proposal.replaced_by', { title: change.replaced_by.title })}
                    </Text>
                  )}
                  {change.fields.map((field) => (
                    <Row key={field.field} wrap gap={8}>
                      <Text size="small" weight={600}>
                        {fieldLabel(field.field, t)}
                      </Text>
                      <Text size="small">
                        {field.before === null ? null : (
                          <>
                            <Del>{formatFieldValue(field.field, field.before, t, locale)}</Del>{' '}
                          </>
                        )}
                        <Ins>{formatFieldValue(field.field, field.after, t, locale)}</Ins>
                      </Text>
                    </Row>
                  ))}
                  {change.sources === null || change.sources.length === 0 ? null : (
                    <Stack gap={4}>
                      <Text size="small" weight={600}>
                        {t('adminKnowledge.proposal.updated_sources', { count: change.sources.length })}
                      </Text>
                      {change.sources.map((src, sIdx) => (
                        <Row key={`${src.url}-${sIdx}`} wrap gap={6} align="center">
                          <Text size="small" tone="dim">
                            {src.publisher || src.url}
                          </Text>
                          <Tag>{t(strengthWords[src.source_kind])}</Tag>
                          {src.opened ? null : (
                            <Tag look="land">{t('adminKnowledge.proposal.source_not_opened')}</Tag>
                          )}
                        </Row>
                      ))}
                    </Stack>
                  )}
                </Stack>
              </ListRow>
            ))}
          </List>
        </Stack>

        <Stack gap={8}>
          <Text size="small" weight={600}>
            {t('adminKnowledge.proposal.evidence_title')}
          </Text>
          {proposal.read_sources.length === 0 ? (
            <Text size="small" tone="faint">
              {t('adminKnowledge.proposal.evidence_empty')}
            </Text>
          ) : (
            <>
              <EvidenceTimeline sources={proposal.read_sources} />
              <List label={t('adminKnowledge.proposal.evidence_title')}>
                {proposal.read_sources.map((src, idx) => {
                  const quote =
                    src.quoted_as === null
                      ? undefined
                      : outside.find((o) => o.source === src.quoted_as || o.from === src.quoted_as);
                  const captureUrl = isSafeHttpUrl(src.capture_url) ? src.capture_url : null;
                  return (
                    <ListRow
                      key={`${src.url}-${idx}`}
                      anchor={`source-${idx + 1}`}
                      title={src.publisher || src.url || ''}
                      last={idx === proposal.read_sources.length - 1}
                      meta={
                        <Col gap={4}>
                          <Text size="small" tone="dim">
                            {src.source_date === null
                              ? t('adminKnowledge.proposal.source_no_date', { read: format.day(src.read_on) })
                              : t('adminKnowledge.proposal.source_meta', {
                                  read: format.day(src.read_on),
                                  published: format.day(src.source_date),
                                })}
                          </Text>
                          <Row wrap gap={6} align="center">
                            <Tag>{t(strengthWords[src.source_kind])}</Tag>
                            {src.opened ? null : (
                              <Tag look="land">{t('adminKnowledge.proposal.source_not_opened')}</Tag>
                            )}
                            {captureUrl === null ? null : (
                              <Button
                                label={t('adminKnowledge.proposal.open_capture')}
                                size="small"
                                kind="ghost"
                                iconEnd="open"
                                anchor={`source-capture-${idx + 1}`}
                                onPress={() => void platform.outside.open(captureUrl)}
                              />
                            )}
                          </Row>
                        </Col>
                      }
                    >
                      {quote === undefined ? null : <Outside text={quote} short />}
                    </ListRow>
                  );
                })}
              </List>
            </>
          )}
          {proposal.weakened_by === '' ? null : (
            <Note state="plain" title={t('adminKnowledge.proposal.weakened_title')}>
              <Text size="small">{proposal.weakened_by}</Text>
            </Note>
          )}
        </Stack>

        <Stack gap={8}>
          <Text size="small" weight={600}>
            {t('adminKnowledge.proposal.gate_title')}
          </Text>
          {gate === null ? (
            <Text size="small" tone="dim">
              {t('adminKnowledge.proposal.gate_not_needed')}
            </Text>
          ) : (
            <Stack gap={8}>
              <Row justify="spread" wrap gap={8}>
                <Chip state={gate.is_met ? 'fair' : 'foul'}>
                  {gate.is_met
                    ? t('adminKnowledge.proposal.gate_met')
                    : t('adminKnowledge.proposal.gate_blocked')}
                </Chip>
                {gate.comparison === null ? null : (
                  <Link
                    href={go.to('AdminEvaluations', {
                      task: gate.comparison.task,
                      run: gate.comparison.id,
                    })}
                  >
                    {t('adminKnowledge.proposal.gate_eval_link')}
                  </Link>
                )}
              </Row>
              {!gate.is_met && gate.why !== null ? (
                <Note state="foul" title={gate.why} anchor="proposal-gate-why" />
              ) : null}
              {gate.holds_until === null ? null : (
                <Text size="small" tone="dim">
                  {t('adminKnowledge.proposal.gate_holds_until', { at: format.dateTime(gate.holds_until) })}
                </Text>
              )}
              {gate.comparison?.baseline_score == null ? null : (
                <Sounding
                  value={gate.comparison.baseline_score}
                  most={1}
                  tone="quiet"
                  says={format.percent(gate.comparison.baseline_score)}
                  label={`${t('adminKnowledge.proposal.gate_baseline')}: ${format.percent(gate.comparison.baseline_score)}`}
                />
              )}
              {gate.comparison?.score == null ? null : (
                <Sounding
                  value={gate.comparison.score}
                  most={1}
                  tone="ours"
                  says={format.percent(gate.comparison.score)}
                  label={`${t('adminKnowledge.proposal.gate_score')}: ${format.percent(gate.comparison.score)}`}
                />
              )}
              {gate.comparison === null ? null : (
                <Row wrap gap={12}>
                  <Text size="small" tone="dim">
                    {t('adminKnowledge.proposal.gate_wins', {
                      wins: gate.comparison.wins,
                      ties: gate.comparison.ties,
                      losses: gate.comparison.losses,
                    })}
                  </Text>
                  <Text size="small" tone={gate.comparison.must_pass_failures > 0 ? 'foul' : 'dim'}>
                    {t('adminKnowledge.proposal.gate_must_pass_fail', {
                      count: gate.comparison.must_pass_failures,
                    })}
                  </Text>
                </Row>
              )}
            </Stack>
          )}
        </Stack>

        <Stack gap={6}>
          <Text size="small" weight={600}>
            {t('adminKnowledge.proposal.touches_title')}
          </Text>
          <Text size="small" tone="dim">
            {t('adminKnowledge.proposal.touches_items', {
              count: proposal.touches.plan_items,
              orgs: proposal.touches.organizations,
            })}
          </Text>
          <Text size="small" tone="dim">
            {t('adminKnowledge.proposal.touches_campaigns', { count: proposal.touches.campaigns })}
          </Text>
          <Text size="small" tone="dim">
            {t('adminKnowledge.proposal.touches_lessons', { count: proposal.touches.lessons })}
          </Text>
          <Text size="small" tone="dim">
            {t('adminKnowledge.proposal.touches_playbooks', { count: proposal.touches.playbooks })}
          </Text>
          <Row wrap gap={16}>
            <Link href={go.to('AdminInstructions', {})}>{t('adminKnowledge.proposal.playbooks_link')}</Link>
            <Link href={go.to('AdminRulebook', {})}>{t('adminKnowledge.proposal.rulebook_link')}</Link>
          </Row>
        </Stack>

        {isOpen ? (
          <Stack gap={8}>
            <Field label={t('adminKnowledge.proposal.approve_reason')} error={approveReasonError}>
              <Input value={approveReason} onChange={setApproveReason} anchor="proposal-approve-reason" />
            </Field>
            {canOverride ? (
              <Field
                label={t('adminKnowledge.proposal.override_label')}
                hint={t('adminKnowledge.proposal.override_hint')}
                error={overrideReasonError}
              >
                <Input
                  value={overrideReason}
                  onChange={setOverrideReason}
                  anchor="proposal-override-reason"
                />
              </Field>
            ) : null}
          </Stack>
        ) : null}
      </Stack>
    </Card>
  );
}

function EvidenceTimeline({ sources }: { sources: readonly ProposalDetail['read_sources'][number][] }) {
  const { format } = useWords();
  const { colors } = useTheme();
  const dated = sources
    .map((src, index) => {
      const day = src.source_date ?? src.read_on;
      const ms = Date.parse(`${day.slice(0, 10)}T00:00:00Z`);
      return Number.isFinite(ms)
        ? { key: `${src.url}-${index}`, day, ms, isPublished: src.source_date !== null }
        : null;
    })
    .filter((item): item is { key: string; day: string; ms: number; isPublished: boolean } => item !== null)
    .sort((a, b) => a.ms - b.ms);
  const first = dated[0];
  const last = dated.at(-1);
  if (first === undefined || last === undefined) return null;
  const span = Math.max(1, last.ms - first.ms);
  return (
    <Col gap={4} aria-hidden>
      <View style={{ height: 18, justifyContent: 'center', position: 'relative' }}>
        <View
          style={{
            position: 'absolute',
            start: 4,
            end: 4,
            height: 2,
            backgroundColor: colors.line2,
          }}
        />
        {dated.map(({ key, ms, isPublished }) => {
          const pct = dated.length === 1 ? 50 : Math.min(100, Math.max(0, ((ms - first.ms) / span) * 100));
          return (
            <View
              key={key}
              style={{
                position: 'absolute',
                start: `${pct}%`,
                marginStart: -4,
                width: 8,
                height: 8,
                borderRadius: 4,
                borderWidth: 1.5,
                borderColor: colors.card,
                backgroundColor: isPublished ? colors.ink : colors.ink3,
              }}
            />
          );
        })}
      </View>
      <Row justify="spread" gap={8}>
        <Text size="tiny" face="mono" tone="faint">
          {format.day(first.day)}
        </Text>
        <Text size="tiny" face="mono" tone="faint">
          {format.day(last.day)}
        </Text>
      </Row>
    </Col>
  );
}

export function ProposalPanel({
  proposalId,
  queue,
  queueState,
}: {
  proposalId: string | null;
  queue: readonly ProposalRow[];
  queueState: 'idle' | 'loading' | 'refused' | 'failed' | 'ready';
}) {
  const { t } = useWords();
  const read = useRead('review.get', proposalId === null ? null : { proposal_id: proposalId }, {
    events: [
      'proposal.approved',
      'proposal.rejected',
      'proposal.asked',
      'proposal.compared',
      'proposal.rolled_back',
    ],
  });

  if (proposalId === null) {
    if (queueState !== 'ready') return null;
    return (
      <Card level={2}>
        <Empty icon="library">{t('adminKnowledge.proposal.none')}</Empty>
      </Card>
    );
  }

  if (read.state === 'refused' && read.refusal.reason === 'not_found') {
    return (
      <Card level={2}>
        <Empty icon="library">{t('adminKnowledge.proposal.gone')}</Empty>
      </Card>
    );
  }

  return (
    <Reading read={read}>
      {(data) => (
        <ProposalBody
          key={data.id}
          proposal={data}
          outside={read.state === 'ready' ? read.outside : []}
          queue={queue}
        />
      )}
    </Reading>
  );
}
