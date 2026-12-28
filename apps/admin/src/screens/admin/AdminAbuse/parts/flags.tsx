/** The flags: which rule fired, when, for whom, and what is held because of it. Counts and labels, never a message. */
import { stateWord } from '@superseo/i18n';
import { ActButton } from '@superseo/screens/answer';
import { useWhyNot } from '@superseo/screens/data';
import { screenHooks, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Chip,
  Col,
  Empty,
  Facts,
  Field,
  Input,
  Link,
  List,
  ListRow,
  Note,
  Row,
  Stack,
  Text,
} from '@superseo/ui';
import { useEffect, useState } from 'react';
import { type Detail, dot, type Flag, flagWords, healthReadings, isBlank, type Mailbox } from './abuse.ts';
import { MailboxStop } from './stops.tsx';

const { useForm, useGo, useParams } = screenHooks('AdminAbuse');

const countWords = {
  hard_bounces_day: 'adminAbuse.count.hard_bounces_day',
  hard_bounces_days: 'adminAbuse.count.hard_bounces_days',
  hard_bounce_rate: 'adminAbuse.count.hard_bounce_rate',
  policy_blocks_day: 'adminAbuse.count.policy_blocks_day',
  complaints_days: 'adminAbuse.count.complaints_days',
  google_spam_rate: 'adminAbuse.count.google_spam_rate',
  sent_today: 'adminAbuse.count.sent_today',
  mailboxes: 'adminAbuse.count.mailboxes',
  mailboxes_stopped: 'adminAbuse.count.mailboxes_stopped',
} as const;
const isCounted = (key: string): key is keyof typeof countWords => Object.hasOwn(countWords, key);

/** What a day's sending is held against has a name of its own. Every other level has the name of its count. */
const levelKeyOf = (key: string): string => (key === 'sent_today' ? 'cap_today' : key);

/** Each count with the level it passed. The rule that fired is the one with a level. */
function usePassed(): (flag: Flag) => string[] {
  const { t, format } = useWords();
  return ({ counts, level_passed }) =>
    Object.entries(counts).map(([key, value]) => {
      const level = level_passed[levelKeyOf(key)];
      // The contract leaves the names open, so one that has no words here is shown as it is named.
      const name = isCounted(key) ? t(countWords[key]) : key;
      const said = (figure: number) =>
        key === 'hard_bounce_rate' || key === 'google_spam_rate'
          ? format.percent(figure / 100, 2)
          : format.number(figure, { maximumFractionDigits: 2 });
      return level === undefined
        ? t('adminAbuse.flag.count', { name, value: said(value) })
        : t('adminAbuse.flag.passed', { name, value: said(value), level: said(level) });
    });
}

function CloseForm({ flag, onDone }: { flag: Flag; onDone: () => void }) {
  const { t } = useWords();
  const form = useForm('abuse.flag_resolve', {
    initial: { org_id: flag.org_id, flag_id: flag.id },
    refresh: healthReadings,
    onDone,
  });
  const note = form.field('note');
  const isEmpty = isBlank(note.value);
  return (
    <Col gap={12}>
      <Field label={t('adminAbuse.flag.note')} hint={t('adminAbuse.flag.note_hint')} error={note.error}>
        <Input
          value={note.value ?? ''}
          onChange={note.onChange}
          maxLength={1000}
          anchor={`flag-note-${flag.id}`}
        />
      </Field>
      <ActButton
        form={form}
        label={t('adminAbuse.flag.close')}
        name={t('adminAbuse.flag.close_one', { name: t(flagWords[flag.kind]) })}
        anchor={`flag-close-${flag.id}`}
        disabled={isEmpty}
        reason={isEmpty ? t('adminAbuse.flag.note_first') : undefined}
      />
    </Col>
  );
}

function OpenFlag({
  flag,
  knownMailbox,
  onClosed,
  onStopped,
}: {
  flag: Flag;
  knownMailbox: Mailbox | undefined;
  onClosed: () => void;
  onStopped: (label: string, stopped: boolean) => void;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const passed = usePassed();
  const whyStop = useWhyNot('abuse.mailbox_suspend');
  const whyLift = useWhyNot('abuse.mailbox_resume');
  const [isStopping, setStopping] = useState(false);
  const { mailbox, held } = flag;
  const isStopped = knownMailbox !== undefined && knownMailbox.stopped_by_platform !== null;
  const why = isStopped ? whyLift : whyStop;
  return (
    <Card
      title={
        mailbox === null
          ? t('adminAbuse.flag.of_org', { kind: t(flagWords[flag.kind]), name: flag.org_name })
          : t('adminAbuse.flag.of_mailbox', { kind: t(flagWords[flag.kind]), label: mailbox.label })
      }
      level={3}
      edge="magenta"
      anchor={`flag-${flag.id}`}
      note={t('adminAbuse.flag.raised', { at: format.dateTime(flag.raised_at) })}
      actions={
        <Row gap={6}>
          {flag.stopped_by_platform ? <Chip state="foul">{t('adminAbuse.sending.is_stopped')}</Chip> : null}
          <Chip state="magenta">{t('adminAbuse.flag.open')}</Chip>
        </Row>
      }
    >
      <Stack>
        <Facts
          items={[
            {
              key: 'org',
              term: t('adminAbuse.org'),
              value: <Link href={go.to('AdminCustomers', { org: flag.org_id })}>{flag.org_name}</Link>,
            },
            {
              key: 'mailbox',
              term: t('adminAbuse.mailbox.mailbox'),
              value:
                mailbox === null
                  ? t('adminAbuse.flag.whole')
                  : [mailbox.label, mailbox.id.slice(0, 8)].join(dot),
            },
            { key: 'rule', term: t('adminAbuse.flag.rule'), value: passed(flag).join(dot) },
            {
              key: 'held',
              term: t('adminAbuse.flag.held'),
              value:
                held.messages === 0
                  ? t('adminAbuse.flag.nothing_held')
                  : t('adminAbuse.flag.held_mail', {
                      messages: format.number(held.messages),
                      sequences: format.number(held.sequences),
                    }),
            },
          ]}
        />
        {flag.kind === 'mailboxes_paused' || mailbox !== null ? (
          <Text size="small" tone="dim">
            {t('adminAbuse.flag.customer')}
          </Text>
        ) : null}
        <CloseForm flag={flag} onDone={onClosed} />
        <Row wrap gap={12}>
          {mailbox === null ? null : (
            <Button
              label={t(isStopped ? 'adminAbuse.mailbox.lift' : 'adminAbuse.mailbox.stop')}
              name={t(isStopped ? 'adminAbuse.mailbox.lift_one' : 'adminAbuse.mailbox.stop_one', {
                label: mailbox.label,
              })}
              size="small"
              disabled={why !== null}
              reason={why ?? undefined}
              anchor={`flag-stop-${flag.id}`}
              onPress={() => setStopping(true)}
            />
          )}
          <Button
            label={t('adminAbuse.see_as', { name: flag.org_name })}
            size="small"
            icon="eye"
            anchor={`see-as-${flag.id}`}
            {...go.way('AdminSupport')}
          />
          <Link href={go.to('AdminRecords', { part: 'audit', org: flag.org_id })} size="small">
            {t('adminAbuse.audit')}
          </Link>
        </Row>
      </Stack>
      {isStopping && mailbox !== null ? (
        <MailboxStop
          mailbox={{
            org: flag.org_id,
            org_name: flag.org_name,
            id: mailbox.id,
            label: mailbox.label,
            paused_itself: knownMailbox?.state === 'paused_itself',
          }}
          on={!isStopped}
          onClose={() => setStopping(false)}
          onDone={() => {
            setStopping(false);
            onStopped(mailbox.label, !isStopped);
          }}
        />
      ) : null}
    </Card>
  );
}

export function Flags({
  flags,
  chosen,
  detail,
}: {
  flags: readonly Flag[];
  chosen: string | null;
  detail: Detail | null;
}) {
  const { t } = useWords();
  const [params, setParams] = useParams();
  // A flag that closes was what opened its organization: the page stays there without it. The address changes only
  // once the form of the flag is no longer an edit that would be lost.
  const [staysAt, setStaysAt] = useState<{ readonly org: string; readonly flag: string | null } | null>(null);
  const isClosed = staysAt !== null && flags.every(({ org_id }) => org_id !== staysAt.org);
  useEffect(() => {
    if (staysAt === null) return;
    if ((params.org !== null && params.org !== staysAt.org) || params.flag !== staysAt.flag) {
      setStaysAt(null);
      return;
    }
    if (!isClosed) return;
    setParams({ org: staysAt.org });
    setStaysAt(null);
  }, [isClosed, staysAt, params.org, params.flag, setParams]);
  // The one that the address names is the first.
  const inOrder = [...flags.filter(({ id }) => id === chosen), ...flags.filter(({ id }) => id !== chosen)];
  const [told, setTold] = useState<string | null>(null);
  const mailboxOf = (flag: Flag): Mailbox | undefined =>
    detail !== null && detail.org_id === flag.org_id && flag.mailbox !== null
      ? detail.mailbox_list.find(({ id }) => id === flag.mailbox?.id)
      : undefined;
  return (
    <Stack>
      {told === null ? null : <Note state="fair" title={told} told anchor="flag-told" />}
      {flags.length === 0 ? (
        <Card title={t('adminAbuse.flag.title')} level={2} anchor="flags">
          <Empty icon="check" anchor="no-flag">
            {t('adminAbuse.flag.none')}
          </Empty>
        </Card>
      ) : (
        <Card
          title={t('adminAbuse.flag.title')}
          level={2}
          anchor="flags"
          note={t('adminAbuse.flag.count_open', { count: flags.length })}
        >
          <Stack>
            {inOrder.map((flag) => (
              <OpenFlag
                key={flag.id}
                flag={flag}
                knownMailbox={mailboxOf(flag)}
                onClosed={() => {
                  setTold(t('adminAbuse.flag.closed'));
                  setStaysAt({ org: flag.org_id, flag: params.flag });
                }}
                onStopped={(label, stopped) =>
                  setTold(t(stopped ? 'adminAbuse.mailbox.stopped' : 'adminAbuse.mailbox.lifted', { label }))
                }
              />
            ))}
          </Stack>
        </Card>
      )}
    </Stack>
  );
}

/** Those that were closed, with the note that closed them. */
export function ClosedFlags({ flags, chosen }: { flags: readonly Flag[]; chosen: string | null }) {
  const { t, format, locale } = useWords();
  const passed = usePassed();
  const closed = flags.filter(({ state }) => state === 'resolved');
  return (
    <Card title={t('adminAbuse.flag.closed_title')} level={2} body="flush" anchor="closed-flags">
      {closed.length === 0 ? (
        <Empty icon="history">{t('adminAbuse.flag.none_closed')}</Empty>
      ) : (
        <List label={t('adminAbuse.flag.closed_title')}>
          {closed.map((flag, place) => (
            <ListRow
              key={flag.id}
              title={
                flag.mailbox === null
                  ? t(flagWords[flag.kind])
                  : t('adminAbuse.flag.of_mailbox', {
                      kind: t(flagWords[flag.kind]),
                      label: flag.mailbox.label,
                    })
              }
              last={place === closed.length - 1}
              anchor={`flag-${flag.id}`}
              lead={
                <Chip state={flag.id === chosen ? 'magenta' : 'plain'}>
                  {stateWord(locale, 'abuse_flags', flag.state)}
                </Chip>
              }
              meta={
                <Text size="small" tone="dim">
                  {[
                    t('adminAbuse.flag.raised', { at: format.dateTime(flag.raised_at) }),
                    ...passed(flag),
                    ...(flag.resolved_at === null
                      ? []
                      : [
                          flag.resolved_by === null
                            ? t('adminAbuse.flag.closed_at', { at: format.dateTime(flag.resolved_at) })
                            : t('adminAbuse.flag.closed_by', {
                                at: format.dateTime(flag.resolved_at),
                                name: flag.resolved_by,
                              }),
                        ]),
                  ].join(dot)}
                </Text>
              }
            >
              {flag.note === null ? null : <Text size="small">{flag.note}</Text>}
            </ListRow>
          ))}
        </List>
      )}
    </Card>
  );
}
