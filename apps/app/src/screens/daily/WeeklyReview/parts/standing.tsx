/** 4. The standing approvals that ask for something: those that end soon, those that stand still, new ones. */
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import type { Act } from '@superseo/screens/data';
import { type DataOf, type InputOf, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import {
  Announce,
  Button,
  Card,
  Chip,
  DateInput,
  Empty,
  Field,
  Link,
  List,
  ListRow,
  Row,
  SectionHead,
  Stack,
  Text,
  Textarea,
} from '@superseo/ui';
import { type ReactNode, useState } from 'react';
import { LeaveUntil, type LeaveWords } from '../../StandingApprovals/parts/leave.tsx';
import { endsBetween, momentOf } from '../../StandingApprovals/parts/terms.tsx';
import { type Standing, slash, useStandingName, type Week, refresh as weekly } from './week.tsx';

const { useRead, useAct, useForm, useGo } = screenHooks('WeeklyReview');

const refresh = [...weekly, 'standing.list'] as const;
type Renew = Act<unknown, InputOf<'main', 'standing.renew'>>;
type Snooze = Act<unknown, InputOf<'main', 'notification.snooze'>>;

const isLeftOut = ({ may_approve }: Standing) => may_approve !== null && !may_approve.allowed;
const notAllowed = (one: Standing) => (isLeftOut(one) ? (one.may_approve?.why ?? undefined) : undefined);

function One({
  one,
  chip,
  children,
  actions,
  isMagenta = false,
}: {
  one: Standing;
  chip: ReactNode;
  children: ReactNode;
  actions: ReactNode;
  isMagenta?: boolean;
}) {
  const nameOf = useStandingName();
  return (
    <Card
      title={nameOf(one)}
      anchor={`standing-${one.id}`}
      edge={one.state === 'paused' ? 'foul' : isMagenta ? 'magenta' : 'line'}
      actions={chip}
      footer={actions}
    >
      <Stack gap={8}>
        <Text>{one.sentence}</Text>
        {children}
      </Stack>
    </Card>
  );
}

/** Who left it until when, or the button to leave it until a day. */
function Left({ one, snooze }: { one: Standing; snooze: Snooze }) {
  const { t } = useWords();
  const title = useStandingName()(one);
  const words: LeaveWords = {
    open: t('weeklyReview.standing.leave'),
    open_of: t('weeklyReview.standing.leave_of', { title }),
    end: t('weeklyReview.standing.leave_end'),
    end_of: t('weeklyReview.standing.leave_end_of', { title }),
    day: t('weeklyReview.standing.leave_day'),
    about: t('weeklyReview.standing.leave_about'),
    needs_day: t('weeklyReview.standing.leave_needs_day'),
    send: t('weeklyReview.standing.leave_do'),
    done: (day) => t('weeklyReview.standing.leave_done', { day }),
    ended: t('weeklyReview.standing.leave_ended'),
    hint: t('weeklyReview.standing.leave_hint'),
  };
  return (
    <LeaveUntil
      id={one.id}
      notice={one.notice}
      leftUntil={one.left_until}
      title={title}
      snooze={snooze}
      words={words}
    />
  );
}

/** Renewing asks again before it does it, with 28 days filled in and up to 90 days allowed. */
function RenewIt({ one, renew, isFirst }: { one: Standing; renew: Renew; isFirst: boolean }) {
  const { t, format } = useWords();
  const { clock } = useEngine();
  const nameOf = useStandingName();
  const between = endsBetween(clock.now().getTime());
  const [endsDay, setEndsDay] = useState(between.usual);
  const ends_at = endsDay === '' ? undefined : momentOf(endsDay);
  const day = ends_at === undefined ? format.day(between.usual) : format.day(ends_at);
  return (
    <Row wrap gap={8} align="end">
      <Field label={t('weeklyReview.standing.renew_until')} hint={t('weeklyReview.standing.renew_hint')}>
        <DateInput
          value={endsDay}
          onChange={setEndsDay}
          min={between.min}
          max={between.max}
          anchor={`renew-until-${one.id}`}
        />
      </Field>
      <ActButton
        act={renew}
        input={{ standing_approval_id: one.id, ...(ends_at === undefined ? {} : { ends_at }) }}
        label={t('weeklyReview.standing.renew', { day })}
        name={t('weeklyReview.standing.renew_name', { day, name: nameOf(one) })}
        size="small"
        kind={isFirst ? 'primary' : 'plain'}
        anchor={`renew-${one.id}`}
        elsewhere
        disabled={isLeftOut(one) || ends_at === undefined}
        reason={notAllowed(one)}
      />
    </Row>
  );
}

function Ending({ one, week, renew, snooze }: { one: Standing; week: Week; renew: Renew; snooze: Snooze }) {
  const { t, format } = useWords();
  const row = week.how_it_did.by_standing.find((each) => each.standing_approval.id === one.id);
  return (
    <One
      one={one}
      isMagenta={one.ends_soon}
      chip={one.ends_soon ? <Chip state="magenta">{t('weeklyReview.standing.needs_you')}</Chip> : null}
      actions={<RenewIt one={one} renew={renew} isFirst={one.ends_soon} />}
    >
      <Text weight={600}>{t('weeklyReview.standing.ends', { day: format.day(one.ends_at) })}</Text>
      <Text>
        {t('weeklyReview.standing.did', {
          out: format.number(one.went_out.count),
          held: format.number(one.held),
        })}
      </Text>
      {row === undefined ? null : (
        <Text>
          {t('weeklyReview.standing.week', {
            out: format.number(row.went_out),
            removed: format.number(row.removed),
            answered: format.number(row.answered),
          })}
        </Text>
      )}
      <Left one={one} snooze={snooze} />
    </One>
  );
}

function Paused({ one, snooze }: { one: Standing; snooze: Snooze }) {
  const { t, format } = useWords();
  const go = useGo();
  const nameOf = useStandingName();
  const { paused } = one;
  if (paused === null) return null;
  const at = format.dateTime(paused.at);
  return (
    <One
      one={one}
      chip={<Chip state="foul">{t('weeklyReview.standing.paused')}</Chip>}
      actions={
        <Button
          label={t('weeklyReview.standing.resume')}
          name={t('weeklyReview.standing.resume_name', { name: nameOf(one) })}
          icon="play"
          size="small"
          anchor={`resume-${one.id}`}
          href={go.to('StandingApprovalDetail', { standing: one.id })}
        />
      }
    >
      <Text weight={600}>
        {paused.trip !== null
          ? t('weeklyReview.standing.tripped', { at, what: paused.says ?? paused.trip })
          : paused.by === null
            ? t('weeklyReview.standing.paused_at', { at })
            : t('weeklyReview.standing.paused_by', { at, name: paused.by.name })}
      </Text>
      {paused.reason === null ? null : <Text>{paused.reason}</Text>}
      <Left one={one} snooze={snooze} />
    </One>
  );
}

function DeclineIt({ one, onDone }: { one: Standing; onDone: () => void }) {
  const { t } = useWords();
  const nameOf = useStandingName();
  const form = useForm('standing.decline', {
    initial: { standing_approval_id: one.id, reason: '' },
    refresh,
    onDone,
  });
  const reason = form.field('reason');
  return (
    <Stack gap={8}>
      <Field
        label={t('weeklyReview.standing.decline_reason')}
        hint={t('weeklyReview.standing.decline_hint')}
        error={reason.error}
      >
        <Textarea
          value={reason.value ?? ''}
          onChange={reason.onChange}
          rows={2}
          maxLength={1000}
          anchor={`decline-reason-${one.id}`}
        />
      </Field>
      <ActButton
        form={form}
        label={t('weeklyReview.standing.decline')}
        name={t('weeklyReview.standing.decline_name', { name: nameOf(one) })}
        size="small"
        anchor={`decline-${one.id}`}
        disabled={isLeftOut(one) || (reason.value ?? '').trim() === ''}
        reason={notAllowed(one)}
      />
    </Stack>
  );
}

function Proposed({ one, onDeclined }: { one: Standing; onDeclined: () => void }) {
  const { t, format } = useWords();
  const go = useGo();
  const nameOf = useStandingName();
  const { proposed } = one;
  const at = format.dateTime(proposed.at);
  return (
    <One
      one={one}
      isMagenta
      chip={<Chip state="magenta">{t('weeklyReview.standing.proposed')}</Chip>}
      actions={
        <Button
          label={t('weeklyReview.standing.give')}
          name={t('weeklyReview.standing.give_name', { name: nameOf(one) })}
          iconEnd="right"
          size="small"
          kind="primary"
          anchor={`give-${one.id}`}
          href={go.to('StandingApprovalDetail', { standing: one.id })}
        />
      }
    >
      <Text tone="dim">
        {proposed.by === null
          ? t('weeklyReview.standing.asked', { at })
          : t('weeklyReview.standing.asks', { at, name: proposed.by.name })}
      </Text>
      <Text>{proposed.reason}</Text>
      <DeclineIt one={one} onDone={onDeclined} />
    </One>
  );
}

function Working({ those }: { those: readonly Standing[] }) {
  const { t, format } = useWords();
  const go = useGo();
  const nameOf = useStandingName();
  const title = t('weeklyReview.standing.working');
  return (
    <Card title={title} body="flush">
      <List label={title}>
        {those.map((one, at) => {
          const { caps, used } = one;
          return (
            <ListRow
              key={one.id}
              title={nameOf(one)}
              anchor={`standing-${one.id}`}
              href={go.to('StandingApprovalDetail', { standing: one.id })}
              last={at === those.length - 1}
              meta={
                <Text size="small" tone="dim">
                  {[
                    ...(caps.per_day === null
                      ? []
                      : [
                          t('weeklyReview.standing.used_day', {
                            used: format.number(used.today),
                            cap: format.number(caps.per_day),
                          }),
                        ]),
                    ...(caps.per_week === null
                      ? []
                      : [
                          t('weeklyReview.standing.used_week', {
                            used: format.number(used.this_week),
                            cap: format.number(caps.per_week),
                          }),
                        ]),
                    t('weeklyReview.standing.ends_short', { day: format.day(one.ends_at) }),
                  ].join(slash)}
                </Text>
              }
            />
          );
        })}
      </List>
    </Card>
  );
}

const rules = {
  any_member: 'weeklyReview.standing.who.any_member',
  admins: 'weeklyReview.standing.who.admins',
  account_owner: 'weeklyReview.standing.who.account_owner',
} as const satisfies Record<DataOf<'main', 'standing.list'>['approver']['rule'], string>;

export function StandingApprovals({ week }: { week: Week }) {
  const { t, format } = useWords();
  const { clock } = useEngine();
  const go = useGo();
  const renew = useAct('standing.renew', { refresh });
  const snooze = useAct('notification.snooze', { refresh });
  const usualEnd = momentOf(endsBetween(clock.now().getTime()).usual);
  const [isDeclined, setDeclined] = useState(false);
  const { working, paused, ending, proposed } = week.standing;
  // The counts and the approver rule as they are now. The week holds what asks for something.
  const all = useRead(
    'standing.list',
    { limit: 1, states: ['active', 'paused', 'proposed'] },
    { events: ['standing.*'] },
  );
  const ends = working
    .filter(({ id }) => ending.includes(id))
    .sort((a, b) => a.ends_at.localeCompare(b.ends_at));
  const goesOn = working.filter(({ id }) => !ending.includes(id));
  const renewedDay = renew.now.state === 'ok' ? format.day(renew.now.data.ends_at) : format.day(usualEnd);
  return (
    <Stack gap={12}>
      <SectionHead
        title={t('weeklyReview.standing.title')}
        index="04"
        actions={<Link href={go.to('StandingApprovals')}>{t('weeklyReview.standing.all')}</Link>}
      />
      <Reading read={all}>
        {({ counts, approver }) => (
          <Text tone="dim">
            {[
              t('weeklyReview.standing.about', {
                working: format.number(counts.active),
                paused: format.number(counts.paused),
                proposed: format.number(counts.proposed),
              }),
              t(rules[approver.rule]),
            ].join(' ')}
          </Text>
        )}
      </Reading>
      <ActAnswer
        act={renew}
        label={t('weeklyReview.standing.renew', { day: renewedDay })}
        done={t('weeklyReview.standing.renewed')}
      />
      <Announce>
        {isDeclined ? <Text weight={600}>{t('weeklyReview.standing.declined')}</Text> : null}
      </Announce>
      {ends.length + paused.length + proposed.length === 0 ? (
        <Card label={t('weeklyReview.standing.title')}>
          <Empty icon="shieldok">{t('weeklyReview.standing.none')}</Empty>
        </Card>
      ) : null}
      {ends.map((one) => (
        <Ending key={one.id} one={one} week={week} renew={renew} snooze={snooze} />
      ))}
      {paused.map((one) => (
        <Paused key={one.id} one={one} snooze={snooze} />
      ))}
      {proposed.map((one) => (
        <Proposed key={one.id} one={one} onDeclined={() => setDeclined(true)} />
      ))}
      {goesOn.length === 0 ? null : <Working those={goesOn} />}
    </Stack>
  );
}
