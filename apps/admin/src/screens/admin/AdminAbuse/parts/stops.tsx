/**
 * The platform's stops: of one mailbox, of all sending of an organization, and the suspension. Each asks why and says
 * first what would wait. Lifting one never resumes a mailbox that also paused itself (23 section 18).
 */
import { ActButton } from '@superseo/screens/answer';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { Card, Chip, Col, Drawer, Field, Input, Note, Text } from '@superseo/ui';
import { useState } from 'react';
import { type Detail, dot, healthReadings, isBlank } from './abuse.ts';
import { ReasonField } from './reason.tsx';

const { useForm } = screenHooks('AdminAbuse');

export interface MailboxToStop {
  readonly org: string;
  readonly org_name: string;
  readonly id: string;
  readonly label: string;
  /** It paused itself too, so lifting the platform's stop lets nothing leave. */
  readonly paused_itself: boolean;
}

function MailboxForm({ mailbox, on, onDone }: { mailbox: MailboxToStop; on: boolean; onDone: () => void }) {
  const { t } = useWords();
  const operation = on ? 'abuse.mailbox_suspend' : 'abuse.mailbox_resume';
  const form = useForm(operation, {
    initial: { org_id: mailbox.org, mailbox_id: mailbox.id },
    refresh: healthReadings,
    onDone,
  });
  const reason = form.field('reason');
  const isEmpty = isBlank(reason.value);
  return (
    <Col gap={12}>
      <Text>{t(on ? 'adminAbuse.mailbox.stop_about' : 'adminAbuse.mailbox.lift_about')}</Text>
      {!on && mailbox.paused_itself ? (
        <Note state="watch" title={t('adminAbuse.mailbox.also_paused')} anchor="also-paused" />
      ) : null}
      <ReasonField
        label={t('adminAbuse.reason.label')}
        hint={t('adminAbuse.reason.hint')}
        field={reason}
        anchor="mailbox-reason"
      />
      <ActButton
        form={form}
        label={t(on ? 'adminAbuse.mailbox.stop' : 'adminAbuse.mailbox.lift')}
        kind={on ? 'danger' : 'ink'}
        anchor="mailbox-act"
        disabled={isEmpty}
        reason={isEmpty ? t('adminAbuse.reason.first') : undefined}
      />
    </Col>
  );
}

/** The drawer of the stop on one mailbox. The place that opened it says what came of it. */
export function MailboxStop({
  mailbox,
  on,
  onClose,
  onDone,
}: {
  mailbox: MailboxToStop;
  /** Whether it stops the mailbox, or lifts the stop. */
  on: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useWords();
  const { words } = useEngine();
  return (
    <Drawer
      open
      title={t('adminAbuse.mailbox.of', { label: mailbox.label, name: mailbox.org_name })}
      closeLabel={words('answer.close')}
      onClose={onClose}
      anchor="one-mailbox"
    >
      <MailboxForm key={`${mailbox.id} ${on}`} mailbox={mailbox} on={on} onDone={onDone} />
    </Drawer>
  );
}

const orgStops = {
  'abuse.sending_suspend': 'adminAbuse.sending.stop',
  'abuse.sending_resume': 'adminAbuse.sending.lift',
  'abuse.suspend': 'adminAbuse.suspend.stop',
  'abuse.unsuspend': 'adminAbuse.suspend.lift',
} as const;
type OrgStop = keyof typeof orgStops;

function OrgForm({
  operation,
  detail,
  typesName = false,
  onDone,
}: {
  operation: OrgStop;
  detail: Detail;
  /** The heaviest stop asks for the name, so that it is never pressed on the wrong organization. */
  typesName?: boolean;
  onDone: () => void;
}) {
  const { t } = useWords();
  const [typed, setTyped] = useState('');
  const form = useForm(operation, {
    initial: { org_id: detail.org_id },
    refresh: [...healthReadings, 'abuse.notice_list'],
    onDone,
  });
  const reason = form.field('reason');
  const isUnnamed = typesName && typed.trim() !== detail.org_name;
  const isEmpty = isBlank(reason.value);
  const stops = operation === 'abuse.sending_suspend' || operation === 'abuse.suspend';
  return (
    <Col gap={12}>
      <ReasonField
        label={t('adminAbuse.reason.label')}
        hint={t('adminAbuse.reason.hint')}
        field={reason}
        anchor={`reason-${operation}`}
      />
      {typesName ? (
        <Field label={t('adminAbuse.suspend.type', { name: detail.org_name })}>
          <Input value={typed} onChange={setTyped} maxLength={120} autoComplete="off" anchor="suspend-name" />
        </Field>
      ) : null}
      <ActButton
        form={form}
        label={t(orgStops[operation])}
        kind={stops ? 'danger' : 'ink'}
        anchor={`set-${operation}`}
        disabled={isEmpty || isUnnamed}
        reason={
          isEmpty ? t('adminAbuse.reason.first') : isUnnamed ? t('adminAbuse.suspend.name_first') : undefined
        }
      />
    </Col>
  );
}

function Since({ stop }: { stop: NonNullable<Detail['suspended']> }) {
  const { t, format } = useWords();
  return (
    <Text size="small" tone="dim">
      {[
        stop.by === null
          ? t('adminAbuse.stop.since', { at: format.dateTime(stop.at) })
          : t('adminAbuse.stop.since_by', { at: format.dateTime(stop.at), name: stop.by }),
        stop.reason,
      ].join(dot)}
    </Text>
  );
}

function Told({
  on,
  anchor,
  words,
}: {
  on: boolean | null;
  anchor: string;
  words: readonly [string, string];
}) {
  return on === null ? null : <Note state="fair" title={on ? words[0] : words[1]} told anchor={anchor} />;
}

export function StopSending({ detail }: { detail: Detail }) {
  const { t } = useWords();
  const [told, setTold] = useState<boolean | null>(null);
  const stop = detail.sending_stopped;
  const operation = stop === null ? 'abuse.sending_suspend' : 'abuse.sending_resume';
  return (
    <Card
      title={t('adminAbuse.sending.title', { name: detail.org_name })}
      level={3}
      anchor="sending"
      edge={stop === null ? 'line' : 'foul'}
      actions={
        <Chip state={stop === null ? 'plain' : 'foul'}>
          {t(stop === null ? 'adminAbuse.sending.is_open' : 'adminAbuse.sending.is_stopped')}
        </Chip>
      }
    >
      <Col gap={12}>
        <Told
          on={told}
          anchor="sending-told"
          words={[t('adminAbuse.sending.stopped'), t('adminAbuse.sending.lifted')]}
        />
        {stop === null ? null : <Since stop={stop} />}
        <Text size="small" tone="dim">
          {t(stop === null ? 'adminAbuse.sending.stop_about' : 'adminAbuse.sending.lift_about')}
        </Text>
        <OrgForm
          key={operation}
          operation={operation}
          detail={detail}
          onDone={() => setTold(stop === null)}
        />
      </Col>
    </Card>
  );
}

function Signs({ signs }: { signs: Detail['signs'] }) {
  const { t, format } = useWords();
  const {
    complaint_share: share,
    complaint_share_line,
    provider_notices,
    most_self_pauses,
    self_pauses_line,
  } = signs;
  const rows = [
    {
      key: 'complaints',
      text:
        share === null
          ? t('adminAbuse.signs.no_share')
          : t('adminAbuse.signs.complaints', {
              share: format.percent(share, 2),
              line: format.percent(complaint_share_line, 2),
            }),
      speaks: share !== null && share >= complaint_share_line,
    },
    {
      key: 'notices',
      text: t('adminAbuse.signs.notices', { count: provider_notices }),
      speaks: provider_notices > 0,
    },
    {
      key: 'self_pauses',
      text: t('adminAbuse.signs.self_pauses', {
        most: format.number(most_self_pauses),
        line: format.number(self_pauses_line),
      }),
      speaks: most_self_pauses >= self_pauses_line,
    },
  ];
  return (
    <Col gap={4}>
      <Text weight={600}>{t('adminAbuse.signs.title')}</Text>
      {rows.map(({ key, text, speaks }) => (
        <Text key={key} size="small" tone={speaks ? 'foul' : 'dim'}>
          {speaks ? t('adminAbuse.signs.speaks', { sign: text }) : text}
        </Text>
      ))}
    </Col>
  );
}

export function Suspend({ detail }: { detail: Detail }) {
  const { t } = useWords();
  const [told, setTold] = useState<boolean | null>(null);
  const stop = detail.suspended;
  const operation = stop === null ? 'abuse.suspend' : 'abuse.unsuspend';
  return (
    <Card
      title={t('adminAbuse.suspend.title', { name: detail.org_name })}
      level={3}
      anchor="suspend"
      edge="foul"
      actions={
        <Chip state={stop === null ? 'fair' : 'foul'}>
          {t(stop === null ? 'adminAbuse.suspend.is_active' : 'adminAbuse.suspend.is_suspended')}
        </Chip>
      }
    >
      <Col gap={12}>
        <Told
          on={told}
          anchor="suspend-told"
          words={[t('adminAbuse.suspend.stopped'), t('adminAbuse.suspend.lifted')]}
        />
        {stop === null ? null : <Since stop={stop} />}
        <Text size="small" tone="dim">
          {t(stop === null ? 'adminAbuse.suspend.stop_about' : 'adminAbuse.suspend.lift_about')}
        </Text>
        <Signs signs={detail.signs} />
        <OrgForm
          key={operation}
          operation={operation}
          detail={detail}
          typesName={stop === null}
          onDone={() => setTold(stop === null)}
        />
      </Col>
    </Card>
  );
}
