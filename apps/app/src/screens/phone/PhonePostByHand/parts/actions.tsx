/** Foot actions and Skip modal for PhonePostByHand. Chapter 18b section 6.4. */
import { ActAnswer, ActButton } from '@superseo/screens/answer';
import { useWhyNot } from '@superseo/screens/data';
import { screenHooks, useEngine, useHold, useWords } from '@superseo/screens/define';
import { Announce, Button, Col, Field, Input, Modal, Note, Row, Stack, Text, Textarea } from '@superseo/ui';
import {
  type Draft,
  isOpen,
  noonOf,
  paceFullOf,
  postRefresh,
  type Task,
  unmetGateOf,
  type Venue,
} from './post.ts';

const { useForm } = screenHooks('PhonePostByHand');

export function SkipModal({
  task,
  onClose,
  onDone,
}: {
  task: Task;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useWords();
  const { words } = useEngine();
  const form = useForm('task.skip', {
    record: task.id,
    initial: { task_id: task.id, reason: '' },
    refresh: [...postRefresh],
    onDone,
  });
  const reason = form.field('reason');
  const ready = (reason.value ?? '').trim().length >= 3;
  useHold('dialog', true);
  return (
    <Modal
      open
      size="small"
      title={t('phonePostByHand.act.skip.title')}
      closeLabel={words('answer.close')}
      onClose={onClose}
      anchor="skip-dialog"
    >
      <Stack gap={12}>
        <Text>{t('phonePostByHand.act.skip.about')}</Text>
        <Field label={t('phonePostByHand.act.skip.reason')} error={reason.error}>
          <Textarea value={reason.value ?? ''} onChange={reason.onChange} rows={3} anchor="skip-reason" />
        </Field>
        <Row gap={8}>
          <Button
            label={t('phonePostByHand.act.cancel')}
            kind="ghost"
            onPress={onClose}
            anchor="skip-cancel"
          />
          <ActButton
            form={form}
            label={t('phonePostByHand.act.skip.confirm')}
            kind="ink"
            disabled={!ready}
            reason={ready ? undefined : t('phonePostByHand.act.skip.need_reason')}
            anchor="skip-confirm"
          />
        </Row>
      </Stack>
    </Modal>
  );
}

export function Foot({
  draft,
  task,
  venue,
  onWrite,
  isWriting,
}: {
  draft: Draft;
  task: Task | null;
  venue: Venue | null;
  onWrite: () => void;
  isWriting: boolean;
}) {
  const { t, format } = useWords();
  const { platform } = useEngine();
  const record = useForm('placement.record', {
    record: draft.id,
    initial: {
      url: '',
      ...(draft.task_id === null ? {} : { task_id: draft.task_id }),
      draft_id: draft.id,
      product_id: draft.product_id,
      venue_id: draft.venue_id,
      ...(draft.link_id === null ? {} : { link_id: draft.link_id }),
    },
    refresh: [...postRefresh],
  });
  const whyNotRecord = useWhyNot('placement.record');
  const whyNotWrite = useWhyNot('draft.save');
  const urlField = record.field('url');
  const postUrl = task?.url ?? venue?.url ?? null;
  const unmet = task === null ? null : unmetGateOf(task);
  const full = paceFullOf(venue, {
    hasLink: draft.link_id !== null,
    accountId: task?.account_id ?? draft.account_id,
  });
  const paused = venue?.is_paused === true;
  const openReason = paused
    ? t('phonePostByHand.act.open_thread_disabled_paused')
    : unmet !== null
      ? unmet.opens_on !== null
        ? t('phonePostByHand.act.open_thread_disabled_gate_until', {
            day: format.day(noonOf(unmet.opens_on)),
            says: unmet.says,
          })
        : t('phonePostByHand.act.open_thread_disabled_gate_reason', { says: unmet.says })
      : full !== null
        ? full.kind === 'community_links'
          ? full.freeAt !== null
            ? t('phonePostByHand.act.open_thread_disabled_pace_links_until', {
                at: format.dateTime(full.freeAt),
              })
            : t('phonePostByHand.act.open_thread_disabled_pace_links')
          : full.kind === 'account'
            ? full.freeAt !== null
              ? t('phonePostByHand.act.open_thread_disabled_pace_account_until', {
                  at: format.dateTime(full.freeAt),
                })
              : t('phonePostByHand.act.open_thread_disabled_pace_account')
            : full.freeAt !== null
              ? t('phonePostByHand.act.open_thread_disabled_pace_until', {
                  at: format.dateTime(full.freeAt),
                })
              : t('phonePostByHand.act.open_thread_disabled_pace')
        : postUrl === null
          ? t('phonePostByHand.act.open_thread_no_url')
          : undefined;
  const canAct = (task === null || isOpen(task)) && draft.state !== 'discarded' && draft.state !== 'sent';
  const postedData = record.act.now.state === 'ok' ? record.act.now.data : null;

  if (!canAct) return null;

  return (
    <Stack gap={8}>
      <Announce>
        {postedData === null ? null : (
          <Note state="fair" icon="check" title={t('phonePostByHand.act.posted_done')} anchor="posted-done">
            <Stack gap={4}>
              {postedData.over_pace.map((item) => (
                <Text key={item.limit} size="small" tone="watch">
                  {t('phonePostByHand.act.over_pace', { says: item.says })}
                </Text>
              ))}
              {postedData.tasks_held > 0 ? (
                <Text size="small">
                  {t('phonePostByHand.act.tasks_held', { count: postedData.tasks_held })}
                </Text>
              ) : null}
            </Stack>
          </Note>
        )}
      </Announce>
      <Row gap={8}>
        <Col grow>
          <Button
            label={t('phonePostByHand.act.open_thread')}
            kind="ink"
            icon="open"
            block
            disabled={openReason !== undefined}
            reason={openReason}
            onPress={() => {
              if (postUrl !== null) void platform.outside.open(postUrl);
            }}
            anchor="open-thread"
          />
        </Col>
        {isWriting ? null : (
          <Button
            label={t('phonePostByHand.act.write')}
            icon="edit"
            disabled={whyNotWrite !== null}
            reason={whyNotWrite ?? undefined}
            onPress={onWrite}
            anchor="open-write"
          />
        )}
      </Row>
      <Field label={t('phonePostByHand.act.url_label')} error={urlField.error}>
        <Stack gap={8}>
          <Input
            value={urlField.value ?? ''}
            onChange={urlField.onChange}
            type="url"
            mono
            disabled={whyNotRecord !== null}
            placeholder={t('phonePostByHand.act.url_placeholder')}
            anchor="posted-url"
          />
          <ActButton
            form={record}
            label={t('phonePostByHand.act.posted')}
            icon="check"
            block
            disabled={whyNotRecord !== null || (urlField.value ?? '').trim() === ''}
            reason={
              whyNotRecord ??
              ((urlField.value ?? '').trim() === '' ? t('phonePostByHand.act.posted_need_url') : undefined)
            }
            anchor="mark-posted"
          />
        </Stack>
      </Field>
      <ActAnswer act={record.act} label={t('phonePostByHand.act.posted')} />
      <Text size="tiny" tone="faint" align="center">
        {t('phonePostByHand.state.optional')}
      </Text>
    </Stack>
  );
}
