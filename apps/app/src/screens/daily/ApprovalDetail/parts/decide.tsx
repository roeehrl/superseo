/** The yes, the way back, and what stands in their place once it is decided. */
import { stateWord } from '@superseo/i18n';
import { ActAnswer, ActButton } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { RouteMark, useLeftWords, WentOutByItself } from '@superseo/screens/records';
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
import { Overridden } from './checks.tsx';
import { type Request, refresh, stateColour } from './request.ts';

const { useAct, useForm, useGo } = screenHooks('ApprovalDetail');

/** The yes. It is asked for once on the page, and pressed at the head of it or at its end. */
export function useYes(request: Request) {
  const { t } = useWords();
  const act = useAct('approval.give', { refresh: [...refresh] });
  return {
    act,
    input: { approval_id: request.id, fingerprint: request.payload_hash },
    label: t(request.proposed_standing === null ? 'approvalDetail.approve' : 'approvalDetail.approve_only'),
    done: t('approvalDetail.approved'),
    /** The approver rule leaves this person out. */
    why: request.may_approve?.allowed === false ? (request.may_approve.why ?? undefined) : undefined,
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
  const { t } = useWords();
  const person = usePerson();
  const leftWords = useLeftWords();
  const { left_until: left } = request;
  return (
    <Card title={t('approvalDetail.decide.title')} level={2} edge="magenta" anchor="decide">
      <Stack>
        <Overridden request={request} />
        <Text tone="dim">
          {t('approvalDetail.decide.about', { name: person.person.name, fingerprint: request.fingerprint })}
        </Text>
        {left === null ? null : (
          <Text size="small" tone="dim">
            {leftWords({ by: left.by, until: left.until, is_on: true })}
          </Text>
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

const mayAskAgain: readonly Request['state'][] = ['sent_back', 'expired', 'cancelled', 'void'];

/** What happened, by whom and when, where the buttons were. */
export function Ended({ request }: { request: Request & { state: Exclude<Request['state'], 'pending'> } }) {
  const { t, locale, format } = useWords();
  const go = useGo();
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
  const wentUnder = standing !== null && decided === null;
  const note = decision_note ?? decided?.note ?? null;
  return (
    <Card title={t(about[state])} level={2} anchor="ended">
      <Stack>
        <Row wrap gap={8}>
          <Chip state={stateColour[state]}>{stateWord(locale, 'approvals', state)}</Chip>
          {request.route === null ? null : <RouteMark route={request.route} />}
        </Row>
        {wentUnder && standing !== null ? (
          <WentOutByItself standing={{ id: standing.id, name: standing.sentence }} anchor="went-out" />
        ) : null}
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
            {t('approvalDetail.ended.replaced')}
          </Link>
        )}
        {state === 'approved' ? <Stop request={request} /> : null}
        {mayAskAgain.includes(state) && standing === null ? <AskAgain request={request} /> : null}
      </Stack>
    </Card>
  );
}

/** The answer to the yes stands under the head, where both buttons have it in sight. */
export function YesAnswer({ yes }: { yes: Yes }) {
  return <ActAnswer act={yes.act} label={yes.label} done={yes.done} />;
}
