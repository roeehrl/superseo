/** Options sheet for correcting the reply kind (`thread.kind_set`) and setting the lead stage (`lead.stage_set`). Chapter 18b section 6.6. */
import { replyKindWord, stateWord } from '@superseo/i18n';
import { ActAnswer, ActButton } from '@superseo/screens/answer';
import { screenHooks, useHold, useWords } from '@superseo/screens/define';
import { Button, Field, Link, Modal, Row, Select, Stack, Text, Textarea } from '@superseo/ui';
import { useState } from 'react';
import {
  closedReasonLabels,
  closedReasons,
  type FullThread,
  kinds,
  type Lead,
  replyReads,
  stageOptions,
} from './reply.ts';

const { useAct, useGo } = screenHooks('PhoneReply');

export function MoreSheet({
  thread,
  lead,
  onClose,
  onDone,
}: {
  thread: FullThread;
  lead: Lead | null;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const { t, locale } = useWords();
  const go = useGo();
  const currentKind = thread.reply?.reply_kind ?? null;
  const [pickedStage, setPickedStage] = useState<Lead['stage'] | null>(null);
  const stage = pickedStage ?? lead?.stage ?? thread.lead.stage;
  const [closedReason, setClosedReason] = useState<(typeof closedReasons)[number]>('declined');
  const [note, setNote] = useState('');

  const sort = useAct('thread.kind_set', {
    refresh: [...replyReads],
    onDone: ({ kind }) =>
      onDone(
        t('phoneReply.kind.done', {
          kind: kind === null ? t('phoneReply.kind.none') : replyKindWord(locale, kind),
        }),
      ),
  });
  const setLeadStage = useAct('lead.stage_set', {
    refresh: [...replyReads],
    onDone: ({ lead: next }) =>
      onDone(t('phoneReply.stage.done', { stage: stateWord(locale, 'leads', next.stage) })),
  });
  useHold('dialog', true);

  return (
    <Modal
      open
      size="small"
      title={t('phoneReply.more.title')}
      closeLabel={t('phoneReply.more.close')}
      onClose={onClose}
      anchor="more-sheet"
    >
      <Stack gap={16}>
        {thread.reply === null || thread.state === 'closed' ? null : (
          <Stack gap={8}>
            <Text weight={600}>{t('phoneReply.kind.change')}</Text>
            <Row wrap gap={6}>
              {kinds
                .filter((one) => one !== currentKind)
                .map((one) => (
                  <ActButton
                    key={one}
                    act={sort}
                    input={{ thread_id: thread.id, kind: one }}
                    label={replyKindWord(locale, one)}
                    size="small"
                    elsewhere
                    anchor={`more-kind-${one}`}
                  />
                ))}
            </Row>
            <ActAnswer act={sort} label={t('phoneReply.kind.change')} />
          </Stack>
        )}

        <Stack gap={8}>
          <Text weight={600}>{t('phoneReply.stage.set')}</Text>
          <Field label={t('phoneReply.stage.label')}>
            <Select
              value={stage}
              onChange={(next) => setPickedStage(next as Lead['stage'])}
              closeLabel={t('phoneReply.more.close')}
              options={stageOptions.map((one) => ({
                value: one,
                label: stateWord(locale, 'leads', one),
              }))}
              anchor="stage-select"
            />
          </Field>
          {stage === 'closed' ? (
            <Field label={t('phoneReply.stage.closed_reason')}>
              <Select
                value={closedReason}
                onChange={(next) => setClosedReason(next as (typeof closedReasons)[number])}
                closeLabel={t('phoneReply.more.close')}
                options={closedReasons.map((one) => ({
                  value: one,
                  label: t(closedReasonLabels[one]),
                }))}
                anchor="closed-reason-select"
              />
            </Field>
          ) : null}
          <Field label={t('phoneReply.stage.note')} hint={t('phoneReply.stage.note_hint')}>
            <Textarea value={note} onChange={setNote} rows={2} maxLength={2000} anchor="stage-note" />
          </Field>
          <ActButton
            act={setLeadStage}
            input={{
              lead_id: thread.lead_id,
              stage,
              ...(stage === 'closed' ? { closed_reason: closedReason } : {}),
              note: note.trim(),
            }}
            label={t('phoneReply.stage.save')}
            kind="ink"
            size="small"
            elsewhere
            anchor="stage-save"
          />
          <ActAnswer act={setLeadStage} label={t('phoneReply.stage.save')} />
        </Stack>

        <Row justify="spread" gap={8}>
          <Link size="small" href={go.to('LeadDetail', { lead: thread.lead_id })} anchor="open-lead">
            {t('phoneReply.open_lead')}
          </Link>
          <Button label={t('phoneReply.more.close')} kind="ghost" size="small" onPress={onClose} />
        </Row>
      </Stack>
    </Modal>
  );
}
