/** What a person answers to a proposal, and what they do about one that was given. Chapter 28 section 2.5. */
import { stateWord } from '@superseo/i18n';
import { ActAnswer, ActButton } from '@superseo/screens/answer';
import { useEveryPage, useWhyNot } from '@superseo/screens/data';
import { screenHooks, useEngine, useHold, useStore, useWords } from '@superseo/screens/define';
import { HeldForYou, WentOutByItself } from '@superseo/screens/records';
import {
  Button,
  Card,
  Cols,
  DateInput,
  Field,
  Icon,
  Input,
  Link,
  Modal,
  Note,
  Row,
  Stack,
  Text,
  Textarea,
} from '@superseo/ui';
import { useState } from 'react';
import { dayOf, endsBetween, momentOf } from '../../StandingApprovals/parts/terms.tsx';
import { ProposeAgain } from './again.tsx';
import { type Detail, isOver, refresh } from './detail.ts';

const { useReadPages, useAct, useForm, useParams, useGo } = screenHooks('StandingApprovalDetail');

/** The approver rule in words, for whom it leaves out (18a section 8.10). */
const notAllowed = ({ may_approve }: Detail): string | undefined =>
  may_approve === null || may_approve.allowed ? undefined : (may_approve.why ?? undefined);
const isLeftOut = ({ may_approve }: Detail): boolean => may_approve !== null && !may_approve.allowed;

/** The one request that the page was opened from. A yes to it leaves the proposal as it is. */
function OnlyThis({ detail, id }: { detail: Detail; id: string }) {
  const { t } = useWords();
  const go = useGo();
  const list = useReadPages(
    'approval.list',
    {
      states: ['pending'],
      limit: 100,
      ...(detail.product_id === null ? {} : { product_id: detail.product_id }),
    },
    { events: ['approval.*'] },
  );
  const allRead = useEveryPage(list);
  const give = useAct('approval.give', { refresh });
  const label = t('standingApprovalDetail.give.only_this');
  const request = list.items.find((one) => one.id === id);
  const rule = request?.may_approve ?? null;
  return (
    <Stack gap={8} anchor="only-this" label={label}>
      {request === undefined ? (
        !allRead || give.now.state !== 'idle' ? null : (
          <Row wrap>
            <Text tone="dim">{t('standingApprovalDetail.give.request_gone')}</Text>
            <Link href={go.to('ApprovalDetail', { approval: id })}>
              {t('standingApprovalDetail.give.request_open')}
            </Link>
          </Row>
        )
      ) : (
        <>
          <Row wrap>
            <Text>{t('standingApprovalDetail.give.request', { title: request.title })}</Text>
            <Link href={go.to('ApprovalDetail', { approval: id })}>
              {t('standingApprovalDetail.give.request_open')}
            </Link>
          </Row>
          <ActButton
            act={give}
            input={{ approval_id: request.id, fingerprint: request.payload_hash }}
            label={label}
            anchor="approve-only"
            elsewhere
            disabled={rule !== null && !rule.allowed}
            reason={rule?.why ?? undefined}
          />
        </>
      )}
      <ActAnswer act={give} label={label} done={t('standingApprovalDetail.give.only_this_done')} />
    </Stack>
  );
}

/** What became of the request the page was reached from, kept visible after giving. */
export function AfterGiveRequest({ detail, id }: { detail: Detail; id: string }) {
  const { t, format, locale } = useWords();
  const go = useGo();
  const list = useReadPages(
    'approval.list',
    {
      limit: 100,
      ...(detail.product_id === null ? {} : { product_id: detail.product_id }),
    },
    { events: ['approval.*', 'standing.*'] },
  );
  const allRead = useEveryPage(list);
  const request = list.items.find((one) => one.id === id);
  if (request === undefined && !allRead) return null;
  const open = (
    <Link href={go.to('ApprovalDetail', { approval: id })}>
      {t('standingApprovalDetail.give.request_open')}
    </Link>
  );
  if (request === undefined)
    return (
      <Note title={t('standingApprovalDetail.give.request_gone')} anchor="after-give-request">
        {open}
      </Note>
    );
  const underThis = request.standing_approval?.id === detail.id;
  if (underThis && request.state === 'used')
    return (
      <Note state="sea" title={t('standingApprovalDetail.give.after_left')} anchor="after-give-request">
        <Stack gap={4}>
          <WentOutByItself standing={{ id: detail.id, name: detail.sentence }} />
          {open}
        </Stack>
      </Note>
    );
  if (underThis && request.leaves_at !== null)
    return (
      <Note
        state="sea"
        title={t('standingApprovalDetail.give.after_leaves_later', {
          at: format.dateTime(request.leaves_at),
        })}
        anchor="after-give-request"
      >
        {open}
      </Note>
    );
  if (request.state === 'pending')
    return (
      <Note state="watch" title={t('standingApprovalDetail.give.after_pending')} anchor="after-give-request">
        <Stack gap={4}>
          {request.waits === null ? null : <HeldForYou why={request.waits.says} />}
          {open}
        </Stack>
      </Note>
    );
  return (
    <Note
      title={t('standingApprovalDetail.give.after_other', {
        state: stateWord(locale, 'approvals', request.state),
      })}
      anchor="after-give-request"
    >
      {open}
    </Note>
  );
}

function Decline({ detail }: { detail: Detail }) {
  const { t } = useWords();
  const form = useForm('standing.decline', {
    initial: { standing_approval_id: detail.id, reason: '' },
    refresh,
  });
  const reason = form.field('reason');
  return (
    <Stack gap={8}>
      <Field
        label={t('standingApprovalDetail.give.decline_reason')}
        hint={t('standingApprovalDetail.give.decline_hint')}
        error={reason.error}
      >
        <Textarea
          value={reason.value ?? ''}
          onChange={reason.onChange}
          rows={2}
          maxLength={1000}
          anchor="decline-reason"
        />
      </Field>
      <ActButton
        form={form}
        label={t('standingApprovalDetail.give.decline')}
        done={t('standingApprovalDetail.give.declined')}
        anchor="decline"
        disabled={isLeftOut(detail) || (reason.value ?? '').trim() === ''}
        reason={notAllowed(detail)}
      />
    </Stack>
  );
}

/** The last thing on the page of a proposal, and its one magenta button. */
export function Give({ detail, act }: { detail: Detail; act: ReturnType<typeof useGive> }) {
  const { t, format } = useWords();
  const { session } = useEngine();
  const [{ approval }] = useParams();
  const who = useStore(session);
  const day = format.day(detail.ends_at);
  return (
    <Card
      title={t('standingApprovalDetail.give.title', { day })}
      level={2}
      edge="magenta"
      anchor="give-or-not"
      actions={<Icon name="shieldok" size={24} tone="magenta" />}
    >
      <Stack>
        <Stack gap={4}>
          {who.state !== 'signed_in' ? null : (
            <Text>
              {t('standingApprovalDetail.give.as', {
                name: who.person.person.name,
                hash: detail.fingerprint,
              })}
            </Text>
          )}
          <Text>{t('standingApprovalDetail.give.anyone')}</Text>
          <Text tone="dim">{t('standingApprovalDetail.give.nobody')}</Text>
        </Stack>
        <ActButton
          act={act}
          input={{ standing_approval_id: detail.id, fingerprint: detail.scope_hash }}
          label={t('standingApprovalDetail.give.give', { day })}
          kind="primary"
          size="large"
          icon="check"
          anchor="give"
          elsewhere
          disabled={isLeftOut(detail)}
          reason={notAllowed(detail)}
        />
        {approval === null ? null : <OnlyThis detail={detail} id={approval} />}
        <Decline detail={detail} />
      </Stack>
    </Card>
  );
}
export const useGive = () => useAct('standing.give', { refresh });

function EndIt({ detail, onClose }: { detail: Detail; onClose: () => void }) {
  const { t } = useWords();
  const { words } = useEngine();
  useHold('dialog', true);
  const [reason, setReason] = useState('');
  const end = useAct('standing.end', { refresh, onDone: onClose });
  const said = reason.trim();
  return (
    <Modal
      open
      strict
      size="small"
      title={t('standingApprovalDetail.work.end_title')}
      closeLabel={words('answer.close')}
      onClose={onClose}
      anchor="end-dialog"
      footer={
        <ActButton
          act={end}
          input={{ standing_approval_id: detail.id, ...(said === '' ? {} : { reason: said }) }}
          label={t('standingApprovalDetail.work.end')}
          kind="danger"
          anchor="end-yes"
          elsewhere
        />
      }
    >
      <Stack>
        <Text>{t('standingApprovalDetail.work.end_about')}</Text>
        <Field label={t('standingApprovalDetail.work.end_reason')}>
          <Input value={reason} onChange={setReason} maxLength={1000} anchor="end-reason" />
        </Field>
        <ActAnswer act={end} label={t('standingApprovalDetail.work.end')} />
      </Stack>
    </Modal>
  );
}

function Renew({ detail }: { detail: Detail }) {
  const { t, format } = useWords();
  const { clock } = useEngine();
  const between = endsBetween(clock.now().getTime());
  const form = useForm('standing.renew', {
    initial: { standing_approval_id: detail.id, ends_at: momentOf(between.usual) },
    refresh,
  });
  const ends = form.field('ends_at');
  const { now } = form.act;
  return (
    <Stack gap={8}>
      <Field
        label={t('standingApprovalDetail.work.renew_title')}
        hint={t('standingApprovalDetail.work.renew_hint')}
        error={ends.error}
      >
        <DateInput
          value={ends.value === undefined ? '' : dayOf(ends.value)}
          onChange={(day) => ends.onChange(day === '' ? undefined : momentOf(day))}
          min={between.min}
          max={between.max}
          anchor="renew-until"
        />
      </Field>
      <ActButton
        form={form}
        label={
          ends.value === undefined
            ? t('standingApprovalDetail.work.renew')
            : t('standingApprovalDetail.work.renew_until', { day: format.day(ends.value) })
        }
        done={
          now.state === 'ok'
            ? t('standingApprovalDetail.work.renewed', { day: format.day(now.data.ends_at) })
            : undefined
        }
        kind={detail.ends_soon ? 'primary' : 'plain'}
        anchor="renew"
        disabled={isLeftOut(detail) || ends.value === undefined}
        reason={notAllowed(detail)}
      />
    </Stack>
  );
}

/** Pausing, resuming, renewing and ending one that was given. */
export function Work({ detail }: { detail: Detail }) {
  const { t } = useWords();
  const input = { standing_approval_id: detail.id };
  const pause = useAct('standing.pause', { refresh });
  const resume = useAct('standing.resume', { refresh });
  const whyNotEnd = useWhyNot('standing.end');
  const [isEnding, setEnding] = useState(false);
  const isPaused = detail.state === 'paused';
  return (
    <Card title={t('standingApprovalDetail.work.title')} level={2} anchor="work">
      <Cols min={280} gap={24}>
        <Stack>
          <Row wrap>
            {isPaused ? (
              <ActButton
                act={resume}
                input={input}
                label={t('standingApprovalDetail.work.resume')}
                icon="play"
                kind="primary"
                anchor="resume"
                elsewhere
                disabled={isLeftOut(detail)}
                reason={notAllowed(detail)}
              />
            ) : (
              <ActButton
                act={pause}
                input={input}
                label={t('standingApprovalDetail.work.pause')}
                icon="pause"
                anchor="pause"
                elsewhere
              />
            )}
            <Button
              label={t('standingApprovalDetail.work.end')}
              icon="stop"
              kind="danger"
              anchor="end"
              disabled={whyNotEnd !== null}
              reason={whyNotEnd ?? undefined}
              onPress={() => setEnding(true)}
            />
          </Row>
          <ActAnswer
            act={pause}
            label={t('standingApprovalDetail.work.pause')}
            done={isPaused ? t('standingApprovalDetail.work.paused') : undefined}
          />
          <ActAnswer
            act={resume}
            label={t('standingApprovalDetail.work.resume')}
            done={isPaused ? undefined : t('standingApprovalDetail.work.resumed')}
          />
          <ProposeAgain detail={detail} />
        </Stack>
        <Renew detail={detail} />
      </Cols>
      {isEnding && !isOver(detail) ? <EndIt detail={detail} onClose={() => setEnding(false)} /> : null}
    </Card>
  );
}
