/** Selected proposal detail card with diff, evidence outside quotes, gate and actions. */
import { ActButton, Reading } from '@superseo/screens/answer';
import { useRole } from '@superseo/screens/data';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Outside, type OutsideText } from '@superseo/screens/records';
import {
  Button,
  Card,
  Chip,
  Col,
  Del,
  Empty,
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
} from '@superseo/ui';
import { Sounding } from '@superseo/ui/charts';
import { useState } from 'react';
import {
  formatUnknown,
  kindWords,
  type ProposalDetail,
  type ProposalRow,
  productTypeWords,
  proposalStateTone,
  proposalStateWords,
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
  const { t, format } = useWords();
  const role = useRole();
  const [, setParams] = useParams();
  const go = useGo();
  const [actionMode, setActionMode] = useState<'none' | 'reject' | 'ask'>('none');
  const [overrideReason, setOverrideReason] = useState('');
  const [approveReason, setApproveReason] = useState('');

  const isOwner = role === 'owner';
  const index = queue.findIndex((p) => p.id === proposal.id);
  const prev = index > 0 ? queue[index - 1] : undefined;
  const next = index >= 0 && index < queue.length - 1 ? queue[index + 1] : undefined;

  const approve = useAct('review.approve', {
    refresh: ['review.list', 'review.get', 'knowledge.list', 'knowledge.get'],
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
  const hasOverride = canOverride && overrideReason.trim().length >= 3;
  const gateBlocked = proposal.needs_comparison && gate !== null && !gate.is_met && !hasOverride;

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
                  ...(approveReason.trim().length >= 3 ? { reason: approveReason.trim() } : {}),
                  ...(hasOverride ? { override_reason: overrideReason.trim() } : {}),
                }}
                label={t('adminKnowledge.proposal.approve')}
                kind="primary"
                icon="check"
                anchor="proposal-approve"
                reason={gateBlocked ? (gate?.why ?? t('adminKnowledge.proposal.gate_blocked')) : undefined}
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
          {proposal.graded_by.length === 0 ? null : (
            <Text size="small" tone="faint">
              {t('adminKnowledge.proposal.graded_by', { graders: format.list(proposal.graded_by) })}
            </Text>
          )}
        </Row>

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
                  <Tag
                    look={change.action === 'add' ? 'shallows' : change.action === 'edit' ? 'land' : 'plain'}
                  >
                    {change.action === 'add'
                      ? t('adminKnowledge.proposal.change_add')
                      : change.action === 'edit'
                        ? t('adminKnowledge.proposal.change_edit')
                        : t('adminKnowledge.proposal.change_retire')}
                  </Tag>
                }
              >
                <Stack gap={6}>
                  {change.is_outdated ? (
                    <Note state="watch" title={t('adminKnowledge.proposal.outdated')} />
                  ) : null}
                  {change.retired_reason === null ? null : (
                    <Text size="small" tone="dim">
                      {t('adminKnowledge.proposal.retired_reason', { reason: change.retired_reason })}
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
                        {field.field}
                      </Text>
                      <Text size="small">
                        {field.before === null ? null : (
                          <>
                            <Del>{formatUnknown(field.before)}</Del>{' '}
                          </>
                        )}
                        <Ins>{formatUnknown(field.after)}</Ins>
                      </Text>
                    </Row>
                  ))}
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
            <List label={t('adminKnowledge.proposal.evidence_title')}>
              {proposal.read_sources.map((src, idx) => {
                const quote =
                  src.quoted_as === null
                    ? undefined
                    : outside.find((o) => o.source === src.quoted_as || o.from === src.quoted_as);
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
                        <Row wrap gap={6}>
                          <Tag>{t(strengthWords[src.source_kind])}</Tag>
                          {src.opened ? null : (
                            <Tag look="land">{t('adminKnowledge.proposal.source_not_opened')}</Tag>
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
                <Text size="small" tone="dim">
                  {t('adminKnowledge.proposal.gate_wins', {
                    wins: gate.comparison.wins,
                    ties: gate.comparison.ties,
                    losses: gate.comparison.losses,
                  })}
                </Text>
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
            <Field label={t('adminKnowledge.proposal.approve_reason')}>
              <Input value={approveReason} onChange={setApproveReason} anchor="proposal-approve-reason" />
            </Field>
            {canOverride ? (
              <Field
                label={t('adminKnowledge.proposal.override_label')}
                hint={t('adminKnowledge.proposal.override_hint')}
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

export function ProposalPanel({
  proposalId,
  queue,
}: {
  proposalId: string | null;
  queue: readonly ProposalRow[];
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
