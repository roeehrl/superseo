/** The yes, the way back, and what stands in their place once it is decided. */
import { stateWord } from '@superseo/i18n';
import { ActAnswer, ActButton } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { RouteMark, WentOutByItself } from '@superseo/screens/records';
import { usePerson } from '@superseo/screens/session';
import {
  Card,
  Chip,
  Code,
  Col,
  Facts,
  Field,
  jsonParts,
  Link,
  Mono,
  Note,
  Row,
  Stack,
  Text,
  Textarea,
} from '@superseo/ui';
import { LeaveUntil } from '../../StandingApprovals/parts/leave.tsx';
import { readPayload } from './payload.ts';
import { type Request, refresh, stateColour } from './request.ts';

const { useRead, useAct, useForm, useGo } = screenHooks('ApprovalDetail');

/** The yes. It is asked for once on the page, and pressed at the head of it or at its end. */
export function useYes(request: Request, selectedPersonIds?: readonly string[]) {
  const { t } = useWords();
  const act = useAct('approval.give', { refresh: [...refresh] });
  const payload = readPayload(request.operation, request.payload);
  const noneSelected = selectedPersonIds !== undefined && selectedPersonIds.length === 0;
  return {
    act,
    input: {
      approval_id: request.id,
      fingerprint: request.payload_hash,
      ...(selectedPersonIds === undefined ? {} : { selected_person_ids: [...selectedPersonIds] }),
    },
    label: t(request.proposed_standing === null ? 'approvalDetail.approve' : 'approvalDetail.approve_only'),
    done: t('approvalDetail.approved'),
    isToPay: payload.kind === 'plan' && payload.does === 'pay',
    /** The approver rule leaves this person out, or no person is ticked for new_person. */
    why:
      request.may_approve?.allowed === false
        ? (request.may_approve.why ?? undefined)
        : noneSelected
          ? t('approvalDetail.recipients.none_selected')
          : undefined,
  };
}
type Yes = ReturnType<typeof useYes>;

export const noteAnchor = 'send-back-note';

function SendBack({ request }: { request: Request }) {
  const { t } = useWords();
  const form = useForm('approval.send_back', {
    record: request.id,
    initial: { approval_id: request.id, note: '' },
    refresh: [...refresh],
  });
  const note = form.field('note');
  const isReady = (note.value ?? '').trim().length >= 3;
  return (
    <Stack gap={12}>
      <Field
        label={t('approvalDetail.send_back.note')}
        hint={t('approvalDetail.send_back.note_about')}
        error={note.error}
      >
        <Textarea
          value={note.value ?? ''}
          onChange={note.onChange}
          rows={3}
          maxLength={1000}
          anchor={noteAnchor}
        />
      </Field>
      <ActButton
        form={form}
        label={t('approvalDetail.send_back.act')}
        anchor="send-back"
        disabled={!isReady || request.may_approve?.allowed === false}
        reason={
          request.may_approve?.allowed === false
            ? (request.may_approve.why ?? undefined)
            : isReady
              ? undefined
              : t('approvalDetail.send_back.needs_note')
        }
      />
    </Stack>
  );
}

function Withdraw({ request }: { request: Request }) {
  const { t } = useWords();
  const go = useGo();
  const act = useAct('approval.cancel', {
    refresh: [...refresh],
    onDone: () => go('Approvals', {}),
  });
  return (
    <ActButton
      act={act}
      input={{ approval_id: request.id }}
      label={t('approvalDetail.withdraw')}
      kind="ghost"
      anchor="withdraw"
    />
  );
}

/** The question at the end of the page, with what a person has to know last over the buttons. */
export function Decide({ request, yes }: { request: Request; yes: Yes }) {
  const { t, format } = useWords();
  const person = usePerson();
  const snooze = useAct('notification.snooze', { refresh: [...refresh] });
  const { left_until: left, approver } = request;
  return (
    <Card title={t('approvalDetail.decide.title')} level={2} edge="magenta" anchor="decide">
      <Stack>
        <Text tone="dim">
          {t('approvalDetail.decide.about', { name: person.person.name, fingerprint: request.fingerprint })}
        </Text>
        {approver.members.length === 0 ? null : (
          <Text size="small" tone="dim" anchor="may-decide">
            {t('approvalDetail.decide.who', { names: format.list(approver.members.map(({ name }) => name)) })}
          </Text>
        )}
        {request.notice === null && left === null ? null : (
          <LeaveUntil
            id={request.id}
            notice={request.notice}
            leftUntil={left}
            title={request.title}
            snooze={snooze}
            showHint={false}
            words={{
              open: t('approvalDetail.leave.open'),
              open_of: t('approvalDetail.leave.open_of', { title: request.title }),
              end: t('approvalDetail.leave.end'),
              end_of: t('approvalDetail.leave.end_of', { title: request.title }),
              day: t('approvalDetail.leave.day'),
              about: t('approvalDetail.leave.about'),
              needs_day: t('approvalDetail.leave.needs_day'),
              send: t('approvalDetail.leave.do'),
              done: (day) => t('approvalDetail.leave.done', { day }),
              ended: t('approvalDetail.leave.ended'),
              hint: t('approvalDetail.leave.hint'),
            }}
          />
        )}
        <Row wrap gap={12} align="start">
          <ActButton
            act={yes.act}
            input={yes.input}
            label={yes.label}
            kind="primary"
            icon="check"
            anchor="approve"
            reason={yes.why}
            elsewhere
          />
          <Withdraw request={request} />
        </Row>
        <SendBack request={request} />
      </Stack>
    </Card>
  );
}

/** The act that asks for the newest version again, by what the request was for. */
function AskAgain({ request }: { request: Request }) {
  const { t } = useWords();
  const go = useGo();
  const onDone = ({ approval_id }: { approval_id: string }) =>
    go('ApprovalDetail', { approval: approval_id });
  const item = useAct('approval.request', { refresh: [...refresh], onDone });
  const note = useAct('outreach.note_send', { refresh: [...refresh] });
  const sequence = useAct('outreach.sequence_start', { refresh: [...refresh] });
  const { operation, record, draft_version_id, newer_version } = request;
  const version = newer_version?.id ?? draft_version_id;
  const label = t(newer_version === null ? 'approvalDetail.again.same' : 'approvalDetail.again.newer', {
    version: newer_version?.version ?? 0,
  });
  if (operation === 'approval.request' && version !== null)
    return <ActButton act={item} input={{ draft_version_id: version }} label={label} anchor="ask-again" />;
  if (operation === 'outreach.note_send' && version !== null)
    return <ActButton act={note} input={{ draft_version_id: version }} label={label} anchor="ask-again" />;
  if (operation === 'outreach.sequence_start' && record !== null)
    return (
      <ActButton
        act={sequence}
        input={{ sequence_id: record.id }}
        label={t('approvalDetail.again.same')}
        anchor="ask-again"
      />
    );
  return null;
}

/** It was approved, or it goes by itself, and it has not left yet. */
function Stop({ request }: { request: Request }) {
  const { t } = useWords();
  const act = useAct('approval.cancel', { refresh: [...refresh] });
  return (
    <ActButton
      act={act}
      input={{ approval_id: request.id }}
      label={t('approvalDetail.stop')}
      icon="stop"
      anchor="stop"
      done={t('approvalDetail.stopped')}
    />
  );
}

const channels = {
  app: 'approvalDetail.ended.by_app',
  phone: 'approvalDetail.ended.by_phone',
  approval_page: 'approvalDetail.ended.by_page',
} as const satisfies Record<NonNullable<Request['decided']>['channel'], string>;

function useEnding(request: Request) {
  const { t, format } = useWords();
  const nobody = t('approvalDetail.somebody');
  const { decided, cancelled, expired_at, voided, used_at, leaves_at } = request;
  return [
    ...(decided === null
      ? []
      : [
          {
            key: 'decided',
            term: t(
              request.state === 'sent_back'
                ? 'approvalDetail.ended.sent_back'
                : 'approvalDetail.ended.decided',
            ),
            value: t(channels[decided.channel], {
              name: decided.by?.name ?? nobody,
              at: format.dateTime(decided.at),
            }),
          },
        ]),
    ...(request.state !== 'approved' || leaves_at === null
      ? []
      : [{ key: 'leaves', term: t('approvalDetail.leaves.leaves'), value: format.dateTime(leaves_at) }]),
    ...(used_at === null
      ? []
      : [{ key: 'used', term: t('approvalDetail.ended.used'), value: format.dateTime(used_at) }]),
    ...(cancelled === null
      ? []
      : [
          {
            key: 'cancelled',
            term: t('approvalDetail.ended.cancelled'),
            value: t('approvalDetail.ended.cancelled_by', {
              name: cancelled.by?.name ?? t('approvalDetail.platform'),
              at: format.dateTime(cancelled.at),
            }),
          },
          { key: 'reason', term: t('approvalDetail.ended.reason'), value: cancelled.reason },
        ]),
    ...(expired_at === null
      ? []
      : [{ key: 'expired', term: t('approvalDetail.ended.expired'), value: format.dateTime(expired_at) }]),
    ...(voided === null
      ? []
      : [{ key: 'void', term: t('approvalDetail.ended.void'), value: format.dateTime(voided.at) }]),
  ];
}

const about = {
  approved: 'approvalDetail.ended.about.approved',
  used: 'approvalDetail.ended.about.used',
  sent_back: 'approvalDetail.ended.about.sent_back',
  expired: 'approvalDetail.ended.about.expired',
  cancelled: 'approvalDetail.ended.about.cancelled',
  void: 'approvalDetail.ended.about.void',
} as const satisfies Record<Exclude<Request['state'], 'pending'>, string>;

/**
 * The released item that took the place of a request: a standing approval that covers it was given or resumed while
 * it waited, and it passed. Null: nothing took its place, or another request did.
 */
function useReleasedInstead(request: Request) {
  const id = request.cancelled?.replaced_by_id ?? null;
  const read = useRead('approval.get', id === null ? null : { approval_id: id }, { events: ['approval.*'] });
  return read.state === 'ready' && read.data.kind === 'standing' ? read.data : null;
}

const mayAskAgain: readonly Request['state'][] = ['sent_back', 'expired', 'cancelled', 'void'];

/** What happened, by whom and when, where the buttons were. */
export function Ended({ request }: { request: Request & { state: Exclude<Request['state'], 'pending'> } }) {
  const { t, locale, format } = useWords();
  const go = useGo();
  const instead = useReleasedInstead(request);
  const facts = useEnding(request);
  const {
    state,
    standing_approval: standing,
    decided,
    decision_note,
    voided,
    refused,
    placement,
    cancelled,
  } = request;
  const under = instead?.standing_approval ?? (decided === null ? standing : null);
  const note = decision_note ?? decided?.note ?? null;
  return (
    <Card
      title={t(
        instead === null
          ? about[state]
          : instead.state === 'used'
            ? 'approvalDetail.ended.about.released'
            : 'approvalDetail.ended.about.releases',
      )}
      level={2}
      anchor="ended"
    >
      <Stack>
        <Row wrap gap={8}>
          <Chip state={stateColour[state]}>{stateWord(locale, 'approvals', state)}</Chip>
          {request.route === null ? null : <RouteMark route={request.route} />}
        </Row>
        {under === null ? null : (
          <WentOutByItself standing={{ id: under.id, name: under.sentence }} anchor="went-out" />
        )}
        {facts.length === 0 ? null : <Facts items={facts} />}
        {note === null ? null : (
          <Col gap={4}>
            <Text size="small" tone="faint">
              {t('approvalDetail.ended.note')}
            </Text>
            <Text>{note}</Text>
          </Col>
        )}
        {placement === null ? null : (
          <Col gap={2} anchor="placement">
            <Mono size="small">{placement.url}</Mono>
            <Text size="small" tone="dim">
              {t('approvalDetail.ended.posted', { at: format.dateTime(placement.posted_at) })}
            </Text>
            {placement.removed !== null ? (
              <Text size="small" tone="watch">
                {placement.removed.reason === null
                  ? t('approvalDetail.ended.removed', { at: format.dateTime(placement.removed.at) })
                  : t('approvalDetail.ended.removed_why', {
                      at: format.dateTime(placement.removed.at),
                      reason: placement.removed.reason,
                    })}
              </Text>
            ) : (
              <Text size="small" tone="dim">
                {placement.seen_live_at === null
                  ? t('approvalDetail.ended.not_seen')
                  : t('approvalDetail.ended.seen', { at: format.dateTime(placement.seen_live_at) })}
              </Text>
            )}
          </Col>
        )}
        {refused === null ? null : (
          <Note
            state="foul"
            title={t('approvalDetail.ended.refused', { at: format.dateTime(refused.at) })}
            anchor="refused"
          >
            {refused.reason === null ? null : <Text size="small">{refused.reason}</Text>}
          </Note>
        )}
        {voided === null || voided.detail === null ? null : (
          <Code label={t('approvalDetail.ended.differed')} anchor="differed">
            {jsonParts(voided.detail)}
          </Code>
        )}
        {cancelled === null || cancelled.replaced_by_id === null ? null : (
          <Link href={go.to('ApprovalDetail', { approval: cancelled.replaced_by_id })}>
            {t(instead === null ? 'approvalDetail.ended.replaced' : 'approvalDetail.ended.released')}
          </Link>
        )}
        {state === 'approved' ? <Stop request={request} /> : null}
        {mayAskAgain.includes(state) && standing === null && cancelled?.replaced_by_id == null ? (
          <AskAgain request={request} />
        ) : null}
      </Stack>
    </Card>
  );
}

/** The answer to the yes stands under the head, where both buttons have it in sight. */
export function YesAnswer({ yes }: { yes: Yes }) {
  const { t } = useWords();
  const go = useGo();
  return (
    <Stack gap={8}>
      <ActAnswer act={yes.act} label={yes.label} done={yes.done} />
      {yes.act.now.state === 'ok' && yes.isToPay ? (
        <Link href={go.to('Settings', { section: 'billing' })} anchor="pay-in-settings">
          {t('approvalDetail.plan.pay_in_settings')}
        </Link>
      ) : null}
    </Stack>
  );
}
