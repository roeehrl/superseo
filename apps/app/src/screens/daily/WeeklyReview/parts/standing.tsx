/** 4. The standing approvals that ask for something: those that end soon, those that stand still, new ones. */
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import type { Act } from '@superseo/screens/data';
import { type DataOf, type InputOf, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { useLeftWords } from '@superseo/screens/records';
import {
  Announce,
  Button,
  Card,
  Chip,
  Empty,
  Field,
  Link,
  List,
  ListRow,
  SectionHead,
  Stack,
  Text,
  Textarea,
} from '@superseo/ui';
import { type ReactNode, useState } from 'react';
import { endsBetween, momentOf } from '../../StandingApprovals/parts/terms.tsx';
import { type Standing, slash, useStandingName, type Week, refresh as weekly } from './week.tsx';

const { useRead, useAct, useForm, useGo } = screenHooks('WeeklyReview');

const refresh = [...weekly, 'standing.list'] as const;
type Renew = Act<unknown, InputOf<'main', 'standing.renew'>>;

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

/** Who left it until when, or where a person can leave it. */
function LeftUntil({ one }: { one: Standing }) {
  const { t } = useWords();
  const said = useLeftWords();
  return one.left_until === null ? (
    <Text size="small" tone="dim">
      {t('weeklyReview.standing.leave_hint')}
    </Text>
  ) : (
    <Text weight={600} anchor={`left-until-${one.id}`}>
      {said({ ...one.left_until, is_on: true })}
    </Text>
  );
}

/** The usual new end, 28 days from now. */
function useUsualEnd(): string {
  const { clock } = useEngine();
  return momentOf(endsBetween(clock.now().getTime()).usual);
}

/** Renewing asks again before it does it, and says until when. */
function RenewIt({ one, renew, isFirst }: { one: Standing; renew: Renew; isFirst: boolean }) {
  const { t, format } = useWords();
  const nameOf = useStandingName();
  const ends_at = useUsualEnd();
  const day = format.day(ends_at);
  return (
    <ActButton
      act={renew}
      input={{ standing_approval_id: one.id, ends_at }}
      label={t('weeklyReview.standing.renew', { day })}
      name={t('weeklyReview.standing.renew_name', { day, name: nameOf(one) })}
      size="small"
      kind={isFirst ? 'primary' : 'plain'}
      anchor={`renew-${one.id}`}
      elsewhere
      disabled={isLeftOut(one)}
      reason={notAllowed(one)}
    />
  );
}

function Ending({ one, week, renew }: { one: Standing; week: Week; renew: Renew }) {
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
      <LeftUntil one={one} />
    </One>
  );
}

function Paused({ one }: { one: Standing }) {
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
      <LeftUntil one={one} />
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
  const go = useGo();
  const renew = useAct('standing.renew', { refresh });
  const usualEnd = useUsualEnd();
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
        label={t('weeklyReview.standing.renew', { day: format.day(usualEnd) })}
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
        <Ending key={one.id} one={one} week={week} renew={renew} />
      ))}
      {paused.map((one) => (
        <Paused key={one.id} one={one} />
      ))}
      {proposed.map((one) => (
        <Proposed key={one.id} one={one} onDeclined={() => setDeclined(true)} />
      ))}
      {goesOn.length === 0 ? null : <Working those={goesOn} />}
    </Stack>
  );
}
