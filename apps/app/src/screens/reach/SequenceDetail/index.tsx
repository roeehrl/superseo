/** SequenceDetail: `/sequences/:sequence`. Chapter 18a section 11.6. */
import { stateWord } from '@superseo/i18n';
import { ActAnswer, ActButton, NotRefreshed, Reading } from '@superseo/screens/answer';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { Button, Chip, Cols, Kpis, MainAside, Note, PageHead, Row, Stack, Text } from '@superseo/ui';
import { useState } from 'react';
import { GuardsCard, ResultsCard } from './parts/guards.tsx';
import { EditSequenceModal, EnrollModal, StartSequenceModal } from './parts/modals.tsx';
import { PeopleSection, StepsSection } from './parts/people.tsx';
import { ReleaseCard, SendingPlanCard } from './parts/plan.tsx';
import { leadKindWords, type SequenceDetailData, sequenceStateTone } from './parts/shared.ts';

const { useRead, useReadPages, useAct, useParams, useGo } = screenHooks('SequenceDetail');

function LoadedSequence({
  sequence,
  outside,
}: {
  sequence: SequenceDetailData;
  outside: ReturnType<typeof useReadPages>['outside'];
}) {
  const { t, format, locale } = useWords();
  const go = useGo();

  const [editOpen, setEditOpen] = useState(false);
  const [enrollOpen, setEnrollOpen] = useState(false);
  const [startOpen, setStartOpen] = useState(false);

  const preview = useRead(
    'outreach.sequence_preview',
    { sequence_id: sequence.id },
    { events: ['sequence.*', 'approval.*', 'standing.*', 'mailbox.*'] },
  );
  const approval = useRead(
    'approval.get',
    sequence.release ? { approval_id: sequence.release.approval_id } : null,
    { events: ['approval.*', 'sequence.*'] },
  );
  const standing = useRead(
    'standing.get',
    sequence.release?.standing_approval
      ? { standing_approval_id: sequence.release.standing_approval.id }
      : null,
    { events: ['standing.*'] },
  );
  const threads = useReadPages(
    'thread.list',
    { sequence_id: sequence.id, limit: 10 },
    { events: ['thread.*'] },
  );

  const pauseAct = useAct('outreach.sequence_pause', {
    refresh: ['outreach.sequence_get', 'outreach.sequence_preview'],
  });
  const resumeAct = useAct('outreach.sequence_resume', {
    refresh: ['outreach.sequence_get', 'outreach.sequence_preview'],
  });
  const stopAct = useAct('outreach.sequence_stop', {
    refresh: ['outreach.sequence_get', 'outreach.sequence_preview'],
  });

  const previewData = preview.state === 'ready' ? preview.data : null;
  const standingData = standing.state === 'ready' ? standing.data : null;

  const heldBefore = sequence.people_in_it.filter(
    (p) => p.state === 'held' && p.first_sent_at === null,
  ).length;
  const outcomeTotal = sequence.results.outcomes.reduce((sum, o) => sum + o.count, 0);

  const title =
    sequence.state === 'draft'
      ? t('sequenceDetail.title.draft', { name: sequence.name })
      : t('sequenceDetail.title.summary', {
          state: stateWord(locale, 'sequences', sequence.state),
          sent: t('sequenceDetail.title.sent', { count: sequence.messages.sent }),
          replies: t('sequenceDetail.title.replies', { count: sequence.replied }),
        });

  const eyebrow = sequence.audience
    ? t('sequenceDetail.eyebrow.audience', {
        audience: sequence.audience.name,
        kind: t(leadKindWords[sequence.lead_kind]),
      })
    : t('sequenceDetail.eyebrow', { kind: t(leadKindWords[sequence.lead_kind]), name: sequence.name });

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={eyebrow}
        title={title}
        sub={t('sequenceDetail.sub')}
        actions={
          <Row wrap gap={8}>
            <Chip state={sequenceStateTone[sequence.state]}>
              {stateWord(locale, 'sequences', sequence.state)}
            </Chip>
            {sequence.state === 'draft' ? (
              <>
                <Button
                  label={t('sequenceDetail.edit_draft')}
                  onPress={() => setEditOpen(true)}
                  anchor="edit-sequence"
                />
                <Button
                  label={t('sequenceDetail.add_people')}
                  onPress={() => setEnrollOpen(true)}
                  anchor="open-enroll"
                />
                <Button
                  label={t('sequenceDetail.ask_release')}
                  kind="primary"
                  onPress={() => setStartOpen(true)}
                  anchor="ask-release"
                />
              </>
            ) : null}
            {sequence.state === 'running' ? (
              <ActButton
                act={pauseAct}
                input={{ sequence_id: sequence.id }}
                label={t('sequenceDetail.pause')}
                icon="pause"
                anchor="pause-sequence"
                elsewhere
              />
            ) : null}
            {sequence.state === 'paused' || sequence.state === 'paused_itself' ? (
              <ActButton
                act={resumeAct}
                input={{ sequence_id: sequence.id }}
                label={t('sequenceDetail.resume')}
                kind="primary"
                anchor="resume-sequence"
                elsewhere
              />
            ) : null}
            {sequence.state === 'running' ||
            sequence.state === 'paused' ||
            sequence.state === 'paused_itself' ? (
              <ActButton
                act={stopAct}
                input={{ sequence_id: sequence.id }}
                label={t('sequenceDetail.stop')}
                kind="danger"
                anchor="stop-sequence"
                elsewhere
              />
            ) : null}
          </Row>
        }
      />

      <ActAnswer act={pauseAct} label={t('sequenceDetail.pause')} />
      <ActAnswer act={resumeAct} label={t('sequenceDetail.resume')} />
      <ActAnswer act={stopAct} label={t('sequenceDetail.stop')} />

      {sequence.state === 'paused_itself' ? (
        <Note
          state="watch"
          title={t('sequenceDetail.banner.paused_itself')}
          actions={
            <Button
              label={t('sequenceDetail.open_mailboxes')}
              size="small"
              href={go.to('Mailboxes', sequence.mailbox ? { mailbox: sequence.mailbox.id } : {})}
            />
          }
        >
          {sequence.state_reason ?? t('sequenceDetail.banner.paused_itself_default')}
        </Note>
      ) : null}

      {sequence.state === 'waiting_for_approval' ? (
        <Note state="magenta" title={t('sequenceDetail.banner.waiting')} />
      ) : null}

      {standingData?.state === 'paused' ? (
        <Note
          state="watch"
          title={t('sequenceDetail.banner.standing_paused')}
          actions={
            <Button
              label={t('sequenceDetail.open_standing')}
              size="small"
              href={go.to('StandingApprovalDetail', { standing: standingData.id })}
            />
          }
        >
          {standingData.paused !== null &&
          (standingData.paused.trip !== null ||
            standingData.paused.says !== null ||
            standingData.paused.reason !== null) ? (
            <Stack gap={4}>
              {standingData.paused.trip !== null || standingData.paused.says !== null ? (
                <Text size="small">
                  {standingData.paused.trip !== null && standingData.paused.says !== null
                    ? t('sequenceDetail.banner.standing_paused_trip', {
                        trip: standingData.paused.trip.replaceAll('_', ' '),
                        says: standingData.paused.says,
                      })
                    : (standingData.paused.says ?? standingData.paused.trip?.replaceAll('_', ' '))}
                </Text>
              ) : null}
              {standingData.paused.reason !== null ? (
                <Text size="small" tone="dim">
                  {t('sequenceDetail.banner.standing_reason', { reason: standingData.paused.reason })}
                </Text>
              ) : null}
            </Stack>
          ) : null}
        </Note>
      ) : standingData?.state === 'ended' ? (
        <Note
          state="plain"
          title={t('sequenceDetail.banner.standing_ended')}
          actions={
            <Button
              label={t('sequenceDetail.open_standing')}
              size="small"
              href={go.to('StandingApprovalDetail', { standing: standingData.id })}
            />
          }
        >
          {standingData.ended?.reason != null ? (
            <Text size="small" tone="dim">
              {t('sequenceDetail.banner.standing_reason', { reason: standingData.ended.reason })}
            </Text>
          ) : null}
        </Note>
      ) : null}

      <Kpis
        items={[
          {
            key: 'written_to',
            label: t('sequenceDetail.kpi.written_to'),
            value: format.number(sequence.people.written_to),
            unit: t('sequenceDetail.kpi.of_people', { count: sequence.people.all }),
            source:
              heldBefore > 0
                ? t('sequenceDetail.kpi.held_before', { count: heldBefore })
                : t('sequenceDetail.plan.survey_source'),
          },
          {
            key: 'sent',
            label: t('sequenceDetail.kpi.sent'),
            value: format.number(sequence.messages.sent),
            source: t('sequenceDetail.kpi.planned_more', { count: sequence.messages.planned }),
          },
          {
            key: 'replies',
            label: t('sequenceDetail.kpi.replies'),
            value: format.number(sequence.replied),
            source: t('sequenceDetail.results.title'),
          },
          {
            key: 'outcomes',
            label: t('sequenceDetail.kpi.outcomes'),
            value: format.number(outcomeTotal),
            source: t('sequenceDetail.results.outcomes'),
          },
          {
            key: 'bounced',
            label: t('sequenceDetail.kpi.bounced'),
            value: format.number(sequence.messages.bounced),
            source: t('sequenceDetail.kpi.bounced_of', {
              bounced: format.number(sequence.messages.bounced),
              sent: format.number(sequence.messages.sent),
            }),
          },
          {
            key: 'unsubscribed',
            label: t('sequenceDetail.kpi.unsubscribed'),
            value: format.number(sequence.unsubscribed),
            source:
              sequence.results.complaints > 0
                ? t('sequenceDetail.kpi.complaints', { count: sequence.results.complaints })
                : t('sequenceDetail.kpi.no_complaints'),
          },
        ]}
      />

      <MainAside
        width="wide"
        aside={
          <ReleaseCard
            sequence={sequence}
            previewRead={preview}
            approvalRead={approval}
            standingRead={standing}
          />
        }
      >
        <SendingPlanCard sequence={sequence} previewRead={preview} onEdit={() => setEditOpen(true)} />
      </MainAside>

      <Cols min={340} gap={16}>
        <GuardsCard sequence={sequence} preview={previewData} standingRead={standing} />
        <ResultsCard
          sequence={sequence}
          threadsRead={threads}
          outside={threads.outside.length > 0 ? threads.outside : outside}
        />
      </Cols>

      <StepsSection sequence={sequence} />
      <PeopleSection sequence={sequence} onAddPeople={() => setEnrollOpen(true)} />

      <EditSequenceModal open={editOpen} sequence={sequence} onClose={() => setEditOpen(false)} />
      <EnrollModal open={enrollOpen} sequenceId={sequence.id} onClose={() => setEnrollOpen(false)} />
      <StartSequenceModal
        open={startOpen}
        sequenceId={sequence.id}
        previewRead={preview}
        onClose={() => setStartOpen(false)}
      />
    </Stack>
  );
}

function SequenceDetail() {
  const { t } = useWords();
  const [params] = useParams();
  const go = useGo();

  const read = useRead(
    'outreach.sequence_get',
    { sequence_id: params.sequence },
    { events: ['sequence.*', 'approval.*', 'standing.*', 'mailbox.*', 'thread.*'] },
  );

  return (
    <Stack gap={16}>
      <Row>
        <Button
          label={t('sequenceDetail.back')}
          kind="ghost"
          size="small"
          href={go.to('Sequences', {})}
          anchor="back-to-sequences"
        />
      </Row>
      {read.state === 'ready' ? (
        <Stack gap={16}>
          <NotRefreshed read={read} />
          <LoadedSequence sequence={read.data} outside={read.outside} />
        </Stack>
      ) : (
        <Stack gap={16}>
          <PageHead title={t('sequenceDetail.title.default')} sub={t('sequenceDetail.sub')} />
          <Reading read={read}>{() => null}</Reading>
        </Stack>
      )}
    </Stack>
  );
}

export default defineScreen('SequenceDetail', {
  Component: SequenceDetail,
  title: (t) => t('screen.SequenceDetail'),
});
