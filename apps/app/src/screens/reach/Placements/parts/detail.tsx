/** The open placement drawer: checks, replies, tagged link, approval, and actions. Chapter 18a section 11.2. */
import { standingKindWord } from '@superseo/i18n';
import { ActAnswer, ActButton, ListReading, Reading } from '@superseo/screens/answer';
import { screenHooks, useHold, useWords } from '@superseo/screens/define';
import { CopyButton, Outside, RecordLink, RouteMark } from '@superseo/screens/records';
import {
  Button,
  Card,
  Chip,
  Code,
  Col,
  Drawer,
  Empty,
  Facts,
  Field,
  Input,
  Note,
  Row,
  Select,
  Stack,
  Tag,
  Text,
  Timeline,
} from '@superseo/ui';
import { useState } from 'react';
import {
  approvalStateWords,
  checkByWords,
  type LinkItem,
  type PlacementFull,
  type PlacementReply,
  pullRequestStateWords,
  releasedWords,
  replyKindWords,
  stateTones,
  stateWords,
  verifiedWords,
} from './shared.ts';

const { useRead, useReadPages, useAct, useGo } = screenHooks('Placements');

function ChecksSection({ placement }: { placement: PlacementFull }) {
  const { t, format } = useWords();
  const [evidenceUrl, setEvidenceUrl] = useState('');
  const [removedBy, setRemovedBy] = useState('');
  const [removedReason, setRemovedReason] = useState('');
  const [removedRule, setRemovedRule] = useState('');
  const [showVerify, setShowVerify] = useState(false);
  const [showRemove, setShowRemove] = useState(false);

  useHold(
    'dirty',
    (showVerify && evidenceUrl.trim() !== '') ||
      (showRemove && (removedBy.trim() !== '' || removedReason.trim() !== '' || removedRule.trim() !== '')),
  );

  const check = useAct('placement.check', { refresh: ['placement.get', 'placement.list'] });
  const verify = useAct('placement.verify', {
    refresh: ['placement.get', 'placement.list'],
    onDone: () => {
      setEvidenceUrl('');
      setShowVerify(false);
    },
  });
  const recordRemoval = useAct('placement.removal_record', {
    refresh: ['placement.get', 'placement.list'],
    onDone: () => {
      setRemovedBy('');
      setRemovedReason('');
      setRemovedRule('');
      setShowRemove(false);
    },
  });

  const removalData = recordRemoval.now.state === 'ok' ? recordRemoval.now.data : null;

  return (
    <Card
      title={t('placements.checks.title')}
      anchor="checks"
      actions={
        <Row wrap gap={8}>
          <ActButton
            act={check}
            input={{ placement_id: placement.id }}
            label={t('placements.checks.now')}
            size="small"
            icon="refresh"
            anchor="check-now"
            elsewhere
          />
          {placement.state !== 'live' ? (
            <Button
              label={t('placements.checks.verify')}
              size="small"
              anchor="open-verify"
              onPress={() => setShowVerify((open) => !open)}
            />
          ) : null}
          {placement.state !== 'removed' ? (
            <Button
              label={t('placements.checks.remove')}
              size="small"
              kind="danger"
              anchor="open-remove"
              onPress={() => setShowRemove((open) => !open)}
            />
          ) : null}
        </Row>
      }
    >
      <Stack gap={12}>
        <ActAnswer
          act={check}
          label={t('placements.checks.now')}
          done={
            check.now.state === 'ok' && check.now.data.next_check_at !== null
              ? t('placements.checks.now_done', { at: format.dateTime(check.now.data.next_check_at) })
              : t('placements.checks.now_done_plain')
          }
        />
        <ActAnswer
          act={verify}
          label={t('placements.checks.verify')}
          done={t('placements.checks.verify_done')}
        />
        <ActAnswer
          act={recordRemoval}
          label={t('placements.checks.remove')}
          done={
            removalData === null
              ? t('placements.checks.remove_done')
              : [
                  t('placements.checks.remove_done'),
                  removalData.standing_approvals_paused.length > 0
                    ? t('placements.checks.remove_paused', {
                        count: removalData.standing_approvals_paused.length,
                      })
                    : null,
                  removalData.tasks_held > 0
                    ? t('placements.checks.remove_held', { count: removalData.tasks_held })
                    : null,
                ]
                  .filter(Boolean)
                  .join(' ')
          }
        />
        {showVerify ? (
          <Stack gap={8}>
            <Field label={t('placements.checks.verify_url')} hint={t('placements.checks.verify_url_hint')}>
              <Input
                value={evidenceUrl}
                onChange={setEvidenceUrl}
                type="url"
                placeholder={t('placements.hand.url_placeholder')}
                anchor="verify-evidence-url"
              />
            </Field>
            <Row gap={8}>
              <ActButton
                act={verify}
                input={{
                  placement_id: placement.id,
                  ...(evidenceUrl.trim() === '' ? {} : { evidence: { url: evidenceUrl.trim() } }),
                }}
                label={t('placements.checks.verify_submit')}
                kind="ink"
                size="small"
                anchor="verify-submit"
              />
              <Button
                label={t('placements.detail.close')}
                size="small"
                kind="ghost"
                onPress={() => setShowVerify(false)}
              />
            </Row>
          </Stack>
        ) : null}
        {showRemove ? (
          <Stack gap={8}>
            <Field label={t('placements.checks.remove_by')} hint={t('placements.checks.remove_by_hint')}>
              <Input value={removedBy} onChange={setRemovedBy} anchor="remove-by" />
            </Field>
            <Field label={t('placements.checks.remove_reason')}>
              <Input value={removedReason} onChange={setRemovedReason} anchor="remove-reason" />
            </Field>
            <Field label={t('placements.checks.remove_rule')}>
              <Input value={removedRule} onChange={setRemovedRule} anchor="remove-rule" />
            </Field>
            <Row gap={8}>
              <ActButton
                act={recordRemoval}
                input={{
                  placement_id: placement.id,
                  ...(removedBy.trim() === '' ? {} : { by_whom: removedBy.trim() }),
                  ...(removedReason.trim() === '' ? {} : { reason: removedReason.trim() }),
                  ...(removedRule.trim() === '' ? {} : { rule: removedRule.trim() }),
                }}
                label={t('placements.checks.remove_submit')}
                kind="danger"
                size="small"
                anchor="remove-submit"
              />
              <Button
                label={t('placements.detail.close')}
                size="small"
                kind="ghost"
                onPress={() => setShowRemove(false)}
              />
            </Row>
          </Stack>
        ) : null}
        {placement.checks.length === 0 ? (
          <Empty icon="clock">{t('placements.checks.empty')}</Empty>
        ) : (
          <Timeline
            label={t('placements.checks.title')}
            items={placement.checks.map((item, idx) => ({
              key: `${item.at}-${idx}`,
              when: format.dateTime(item.at),
              title: item.found ? t('placements.checks.found') : t('placements.checks.missed'),
              state: item.found ? 'fair' : 'watch',
              stateLabel: t(checkByWords[item.by]),
              detail: item.note ?? undefined,
            }))}
          />
        )}
      </Stack>
    </Card>
  );
}

function TaggedLinkSection({ placement }: { placement: PlacementFull }) {
  const { t, format } = useWords();
  const [form, setForm] = useState<LinkItem['form']>('tagged');
  const [destination, setDestination] = useState(placement.url);

  useHold('dirty', placement.link_id === null && destination.trim() !== placement.url.trim());

  const linkRead = useRead('link.get', placement.link_id === null ? null : { link_id: placement.link_id }, {
    events: ['placement.*'],
  });
  const mint = useAct('link.mint', {
    refresh: ['placement.get', 'placement.list', 'link.list', 'link.stats'],
  });
  const retire = useAct('link.retire', {
    refresh: ['link.get', 'link.list', 'link.stats', 'placement.get', 'placement.list'],
  });

  const shownLink = linkRead.state === 'ready' ? linkRead.data : placement.whole_link;

  return (
    <Card title={t('placements.link.title')} anchor="link">
      <Stack gap={12}>
        <ActAnswer act={mint} label={t('placements.link.mint')} done={t('placements.link.mint_done')} />
        <ActAnswer act={retire} label={t('placements.link.retire')} done={t('placements.link.retire_done')} />
        {shownLink !== null ? (
          <Stack gap={8}>
            <Row wrap gap={8}>
              <Tag>{shownLink.tag}</Tag>
              <CopyButton text={shownLink.url} label={t('placements.link.copy')} anchor="copy-tagged-link" />
              {shownLink.form === 'short' && shownLink.retired === null ? (
                <ActButton
                  act={retire}
                  input={{ link_id: shownLink.id }}
                  label={t('placements.link.retire')}
                  size="small"
                  kind="danger"
                  anchor="retire-link"
                  elsewhere
                />
              ) : null}
            </Row>
            <Code label={t('placements.link.title')}>{shownLink.url}</Code>
            <Facts
              items={[
                { key: 'tag', term: t('placements.link.tag'), value: shownLink.tag },
                { key: 'destination', term: t('placements.link.destination'), value: shownLink.destination },
                ...(shownLink.retired === null
                  ? []
                  : [
                      {
                        key: 'retired',
                        term: t('placements.link.all_col.state'),
                        value: t('placements.link.retired', { at: format.dateTime(shownLink.retired.at) }),
                      },
                    ]),
              ]}
            />
          </Stack>
        ) : placement.link_id !== null ? (
          <Reading read={linkRead}>{() => null}</Reading>
        ) : (
          <Stack gap={8}>
            <Text size="small" tone="dim">
              {t('placements.link.none')}
            </Text>
            <Field label={t('placements.link.mint_form')}>
              <Select
                value={form}
                onChange={(next) => {
                  if (next === 'tagged' || next === 'short' || next === 'store_token') setForm(next);
                }}
                options={[
                  { value: 'tagged', label: t('placements.link.form.tagged') },
                  { value: 'short', label: t('placements.link.form.short') },
                ]}
                closeLabel={t('placements.detail.close')}
              />
            </Field>
            <Field
              label={t('placements.link.mint_destination')}
              hint={t('placements.link.mint_destination_hint')}
            >
              <Input value={destination} onChange={setDestination} type="url" anchor="mint-destination" />
            </Field>
            <ActButton
              act={mint}
              input={{
                form,
                placement_id: placement.id,
                ...(destination.trim() === '' ? {} : { destination: destination.trim() }),
              }}
              label={t('placements.link.mint_submit')}
              kind="ink"
              size="small"
              anchor="mint-submit"
            />
          </Stack>
        )}
      </Stack>
    </Card>
  );
}

function ApprovalSection({ approvalId }: { approvalId: string }) {
  const { t, format } = useWords();
  const go = useGo();
  const approval = useRead('approval.get', { approval_id: approvalId }, { events: ['approval.*'] });
  const retry = useAct('placement.send_retry', {
    refresh: ['approval.get', 'placement.get', 'placement.list'],
  });
  const retryData = retry.now.state === 'ok' ? retry.now.data : null;

  return (
    <Card title={t('placements.detail.approval_card')}>
      <Reading read={approval}>
        {(data) => (
          <Stack gap={8}>
            <Facts
              items={[
                {
                  key: 'state',
                  term: t('placements.detail.meta.released'),
                  value: t('placements.detail.approval_state', { state: t(approvalStateWords[data.state]) }),
                },
                {
                  key: 'fingerprint',
                  term: t('placements.detail.approval_fingerprint'),
                  value: <Text face="mono">{data.fingerprint}</Text>,
                },
                ...(data.decided === null
                  ? []
                  : [
                      {
                        key: 'decided',
                        term: t('placements.detail.meta.posted'),
                        value: t('placements.detail.approval_decided', {
                          who: data.decided.by?.name ?? t('placements.checks.by.person'),
                          at: format.dateTime(data.decided.at),
                        }),
                      },
                    ]),
              ]}
            />
            {data.refused === null ? null : (
              <Note state="foul">
                {data.refused.reason === null
                  ? t('placements.detail.approval_refused_plain')
                  : t('placements.detail.approval_refused', { reason: data.refused.reason })}
              </Note>
            )}
            <Row wrap gap={8}>
              <Button
                label={t('placements.detail.open_approval')}
                size="small"
                href={go.to('ApprovalDetail', { approval: approvalId })}
              />
              {data.refused !== null && data.state === 'approved' ? (
                <ActButton
                  act={retry}
                  input={{ approval_id: approvalId }}
                  label={t('placements.detail.retry_send')}
                  size="small"
                  kind="danger"
                  anchor="send-retry"
                  elsewhere
                />
              ) : null}
            </Row>
            <ActAnswer
              act={retry}
              label={t('placements.detail.retry_send')}
              done={
                retryData === null
                  ? t('placements.detail.retry_done_plain')
                  : retryData.state === 'void'
                    ? t('placements.detail.retry_void')
                    : retryData.use_by !== null
                      ? t('placements.detail.retry_done', { until: format.dateTime(retryData.use_by) })
                      : t('placements.detail.retry_done_plain')
              }
            />
          </Stack>
        )}
      </Reading>
    </Card>
  );
}

function RepliesSection({ placementId }: { placementId: string }) {
  const { t, format } = useWords();
  const go = useGo();
  const replies = useReadPages(
    'placement.reply_list',
    { placement_id: placementId, limit: 50 },
    { events: ['opportunity.*', 'placement.*'], idOf: (row) => row.opportunity_id },
  );

  return (
    <Card title={t('placements.replies.title')} anchor="replies">
      <ListReading read={replies} empty={<Empty icon="chat">{t('placements.replies.empty')}</Empty>}>
        {(items) => (
          <Stack gap={12}>
            {items.map((reply: PlacementReply) => {
              const outside = replies.outside.find((entry) => entry.source === reply.url) ?? null;
              return (
                <Col key={reply.opportunity_id} gap={6}>
                  <Row wrap gap={8}>
                    <Chip>
                      {reply.kind === null ? t('placements.replies.unsorted') : t(replyKindWords[reply.kind])}
                    </Chip>
                    <Text size="small" tone="faint">
                      {format.dateTime(reply.seen_at)}
                    </Text>
                    <Button
                      label={t('placements.replies.open')}
                      size="small"
                      kind="ghost"
                      href={go.to('Opportunities', { opportunity: reply.opportunity_id })}
                    />
                  </Row>
                  {outside !== null ? (
                    <Outside text={outside} language={reply.language ?? undefined} short />
                  ) : (
                    <Text size="small" tone="faint">
                      {t('placements.replies.no_text')}
                    </Text>
                  )}
                </Col>
              );
            })}
          </Stack>
        )}
      </ListReading>
    </Card>
  );
}

export function PlacementDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const { t, format, locale } = useWords();
  const go = useGo();
  const read = useRead(
    'placement.get',
    { placement_id: id },
    { events: ['placement.*', 'approval.*', 'standing.*'] },
  );

  return (
    <Drawer
      open
      width="wide"
      title={
        read.state === 'ready'
          ? (read.data.title ?? t('placements.table.untitled'))
          : t('placements.detail.title')
      }
      closeLabel={t('placements.detail.close')}
      onClose={onClose}
      anchor="placement-drawer"
    >
      <Reading read={read}>
        {(placement) => {
          const liveTextOutside = read.outside.find((entry) => entry.source === placement.url) ?? null;
          const evidenceOutside =
            placement.evidence !== null && placement.evidence.url !== placement.url
              ? (read.outside.find((entry) => entry.source === placement.evidence?.url) ?? null)
              : null;
          return (
            <Stack gap={16}>
              <Row wrap gap={8}>
                <Chip state={stateTones[placement.state]}>{t(stateWords[placement.state])}</Chip>
                <RouteMark route={placement.route} />
                <Tag>{t(releasedWords[placement.released.how])}</Tag>
                {placement.released.standing_approval !== null ? (
                  <Button
                    label={standingKindWord(locale, placement.released.standing_approval.kind)}
                    size="small"
                    kind="ghost"
                    href={go.to('StandingApprovalDetail', {
                      standing: placement.released.standing_approval.id,
                    })}
                  />
                ) : null}
                {placement.text !== null ? (
                  <Button
                    label={t('placements.detail.open_draft')}
                    size="small"
                    kind="ghost"
                    href={go.to('Draft', { draft: placement.text.draft_id })}
                  />
                ) : null}
                {placement.evidence?.run_id != null ? (
                  <Button
                    label={t('placements.detail.open_run')}
                    size="small"
                    kind="ghost"
                    href={go.to('RunDetail', { run: placement.evidence.run_id })}
                  />
                ) : null}
                <Button
                  label={t('placements.detail.open_venue')}
                  size="small"
                  kind="ghost"
                  href={go.to('VenueDetail', { venue: placement.venue_id })}
                />
              </Row>

              {placement.removed === null ? null : (
                <Note state="foul" title={t('placements.removed.title')}>
                  <Stack gap={4}>
                    <Text>
                      {placement.removed.by_whom === null
                        ? t('placements.removed.at', { at: format.dateTime(placement.removed.at) })
                        : t('placements.removed.by', {
                            who: placement.removed.by_whom,
                            at: format.dateTime(placement.removed.at),
                          })}
                    </Text>
                    {placement.removed.rule === null ? null : (
                      <Text size="small">
                        {t('placements.removed.rule', { rule: placement.removed.rule })}
                      </Text>
                    )}
                    {placement.removed.reason === null ? null : (
                      <Outside
                        text={{
                          from: placement.removed.by_whom ?? placement.place.name,
                          source: placement.url,
                          read_at: placement.removed.at,
                          text: placement.removed.reason,
                        }}
                        short
                      />
                    )}
                  </Stack>
                </Note>
              )}

              <Card title={t('placements.detail.title')}>
                <Facts
                  items={[
                    { key: 'where', term: t('placements.detail.meta.where'), value: placement.place.name },
                    {
                      key: 'posted',
                      term: t('placements.detail.meta.posted'),
                      value: format.dateTime(placement.posted_at),
                    },
                    {
                      key: 'verified',
                      term: t('placements.table.col.state'),
                      value:
                        placement.verified_by === null
                          ? t('placements.verified.none')
                          : t(verifiedWords[placement.verified_by]),
                    },
                    {
                      key: 'last',
                      term: t('placements.detail.meta.last_check'),
                      value:
                        placement.last_checked_at === null
                          ? t('placements.detail.meta.never_checked')
                          : format.dateTime(placement.last_checked_at),
                    },
                    {
                      key: 'next',
                      term: t('placements.detail.meta.next_check'),
                      value:
                        placement.next_check_at === null
                          ? t('placements.detail.meta.never_checked')
                          : format.dateTime(placement.next_check_at),
                    },
                    {
                      key: 'differs',
                      term: t('placements.detail.meta.differs'),
                      value:
                        placement.differs_from_approved === null
                          ? t('placements.detail.meta.differs_unknown')
                          : placement.differs_from_approved
                            ? t('placements.detail.meta.differs_yes')
                            : t('placements.detail.meta.differs_no'),
                    },
                    ...(placement.pull_request === null
                      ? []
                      : [
                          {
                            key: 'pr',
                            term: t('placements.detail.meta.pr'),
                            value: t('placements.detail.meta.pr_line', {
                              number: format.number(placement.pull_request.number),
                              state: t(pullRequestStateWords[placement.pull_request.state]),
                            }),
                          },
                        ]),
                    ...(placement.missed_checks === 0
                      ? []
                      : [
                          {
                            key: 'missed',
                            term: t('placements.detail.meta.missed'),
                            value: t('placements.detail.meta.missed_line', {
                              count: placement.missed_checks,
                            }),
                          },
                        ]),
                    ...(placement.campaign === null
                      ? []
                      : [
                          {
                            key: 'campaign',
                            term: t('placements.detail.open_campaign'),
                            value: (
                              <RecordLink kind="campaigns" id={placement.campaign.id}>
                                {placement.campaign.name}
                              </RecordLink>
                            ),
                          },
                        ]),
                  ]}
                />
                <CopyButton text={placement.url} label={t('placements.detail.open_post')} />
              </Card>

              {placement.text?.body != null ? (
                <Card title={t('placements.detail.approved_text')}>
                  <Text>{placement.text.body}</Text>
                </Card>
              ) : null}

              {liveTextOutside === null ? null : (
                <Card title={t('placements.detail.live_text')}>
                  <Outside text={liveTextOutside} />
                </Card>
              )}

              {evidenceOutside === null ? null : (
                <Card title={t('placements.detail.evidence_passage')}>
                  <Outside text={evidenceOutside} />
                </Card>
              )}

              <TaggedLinkSection placement={placement} />

              {placement.released.approval_id === null ? null : (
                <ApprovalSection approvalId={placement.released.approval_id} />
              )}

              <ChecksSection placement={placement} />
              <RepliesSection placementId={placement.id} />

              <Card title={t('placements.history.title')}>
                {placement.history.length === 0 ? (
                  <Empty icon="clock">{t('placements.history.empty')}</Empty>
                ) : (
                  <Timeline
                    label={t('placements.history.title')}
                    items={placement.history.map((item, idx) => ({
                      key: `${item.at}-${idx}`,
                      when: format.dateTime(item.at),
                      title: item.what,
                      detail: item.by?.name,
                    }))}
                  />
                )}
              </Card>
            </Stack>
          );
        }}
      </Reading>
    </Drawer>
  );
}
