/** The steps that a person does, "I posted it", and the way out. Chapter 18a section 8.5. */
import { ActAnswer, ActButton } from '@superseo/screens/answer';
import { useWhyNot } from '@superseo/screens/data';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Chip,
  Col,
  Field,
  Input,
  List,
  ListRow,
  Modal,
  Mono,
  Row,
  Stack,
  Text,
  Textarea,
} from '@superseo/ui';
import { useState } from 'react';
import { isOpen, type Task, taskReads } from './brief.ts';

const { useForm } = screenHooks('Brief');

function Skip({ task, onSkipped }: { task: Task; onSkipped: () => void }) {
  const { t } = useWords();
  const { words } = useEngine();
  const [isAsked, setAsked] = useState(false);
  const whyNot = useWhyNot('task.skip');
  const form = useForm('task.skip', {
    initial: { task_id: task.id, reason: '' },
    refresh: taskReads,
    onDone: () => {
      setAsked(false);
      onSkipped();
    },
  });
  const reason = form.field('reason');
  const close = () => {
    form.reset();
    setAsked(false);
  };
  return (
    <>
      <Button
        label={t('brief.post.skip')}
        kind="ghost"
        anchor="skip"
        disabled={whyNot !== null}
        reason={whyNot ?? undefined}
        onPress={() => setAsked(true)}
      />
      <Modal
        open={isAsked}
        size="small"
        title={t('brief.post.skip_title')}
        lead={t('brief.post.skip_about')}
        closeLabel={words('answer.close')}
        onClose={close}
        footer={
          <ActButton
            form={form}
            label={t('brief.post.skip')}
            kind="ink"
            anchor="skip-now"
            disabled={(reason.value ?? '').trim() === ''}
            reason={(reason.value ?? '').trim() === '' ? t('brief.post.reason_missing') : undefined}
          />
        }
      >
        <Field label={t('brief.post.reason')} error={reason.error}>
          <Textarea
            value={reason.value ?? ''}
            onChange={reason.onChange}
            rows={3}
            maxLength={500}
            anchor="skip-reason"
          />
        </Field>
      </Modal>
    </>
  );
}

export function PostIt({
  draftId,
  task,
  venue,
  submitUrl,
  blockedReason,
  onRecheckPacing,
  onPosted,
  onSkipped,
}: {
  draftId: string;
  task: Task | null;
  venue: string;
  /** Where no task gives the steps: the page of the place. */
  submitUrl: string | null;
  blockedReason?: string | null;
  onRecheckPacing?: () => void;
  onPosted: (placement: string) => void;
  onSkipped: () => void;
}) {
  const { t } = useWords();
  const form = useForm('placement.record', {
    initial: { url: '', draft_id: draftId, ...(task === null ? {} : { task_id: task.id }) },
    refresh: taskReads,
    onDone: ({ id }) => onPosted(id),
  });
  const url = form.field('url');
  const isMissing = (url.value ?? '').trim() === '';
  const steps = task?.steps ?? (submitUrl === null ? [] : [{ says: venue, url: submitUrl }]);
  return (
    <Card
      title={t('brief.post.title')}
      note={t('brief.post.note', { venue })}
      body="flush"
      footer={
        <Stack gap={12} grow>
          <Field label={t('brief.post.address')} hint={t('brief.post.address_hint')} error={url.error}>
            <Input value={url.value ?? ''} onChange={url.onChange} type="url" mono anchor="post-address" />
          </Field>
          <Row wrap>
            <ActButton
              form={form}
              label={t('brief.post.done')}
              kind="primary"
              icon="check"
              anchor="posted"
              disabled={isMissing}
              reason={isMissing ? t('brief.post.missing') : undefined}
              elsewhere
            />
            {task === null ? null : <Skip task={task} onSkipped={onSkipped} />}
          </Row>
          <ActAnswer act={form.act} label={t('brief.post.done')} />
          <Text size="small" tone="dim">
            {t('brief.post.done_about')}
          </Text>
        </Stack>
      }
    >
      {steps.length === 0 ? (
        <Stack pad={16}>
          <Text>{t('brief.post.none')}</Text>
        </Stack>
      ) : (
        <List label={t('brief.post.title')}>
          {steps.map(({ says, url: address }, at) => (
            <ListRow
              key={says}
              top
              title={says}
              last={at === steps.length - 1}
              lead={
                <Mono size="tiny" tone="faint">
                  {String(at + 1)}
                </Mono>
              }
              trail={
                address === null ? undefined : (
                  <Button
                    label={t('brief.post.open')}
                    icon="open"
                    size="small"
                    disabled={blockedReason !== null && blockedReason !== undefined}
                    reason={blockedReason ?? undefined}
                    onPress={onRecheckPacing}
                    href={blockedReason ? undefined : address}
                    anchor="submit-page"
                  />
                )
              }
            />
          ))}
        </List>
      )}
    </Card>
  );
}

export function WhatHappensAfter({ task }: { task: Task }) {
  const { t } = useWords();
  return (
    <Card title={t('brief.after.title')}>
      {task.after.length === 0 ? (
        <Text>{t('brief.after.none')}</Text>
      ) : (
        <Row wrap gap={12} align="start" anchor="after" label={t('brief.after.title')}>
          {task.after.map((says, at) => (
            <Col key={says} grow gap={4}>
              <Row gap={6} align="center">
                <Chip state={at === 0 ? 'sea' : 'plain'}>{String(at + 1)}</Chip>
                <Text size="tiny" tone="faint">
                  {t('brief.after.step', { step: at + 1 })}
                </Text>
              </Row>
              <Text size="small">{says}</Text>
            </Col>
          ))}
        </Row>
      )}
    </Card>
  );
}

export const canPost = (task: Task | null): boolean => task === null || isOpen(task);
