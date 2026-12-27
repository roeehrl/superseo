/** One standing approval in the list: what it lets out, what it used of its room, and what a person can do. */

import { ActButton } from '@superseo/screens/answer';
import type { Act } from '@superseo/screens/data';
import { useWhyNot } from '@superseo/screens/data';
import { type InputOf, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { ActorName, RouteMark, TierMark } from '@superseo/screens/records';
import {
  Button,
  Card,
  Chip,
  Col,
  Facts,
  Link,
  Note,
  ProductDot,
  Progress,
  productColor,
  Row,
  Stack,
  Text,
} from '@superseo/ui';
import type { Asked } from './dialogs.tsx';
import { LeaveUntil, type LeaveWords } from './leave.tsx';
import { isLeftOut, notAllowed, plain, type Standing, useNameOf } from './standing.ts';
import { daysUntil } from './terms.tsx';

const { useGo } = screenHooks('StandingApprovals');

const cents = 10_000;

function Room({ one }: { one: Standing }) {
  const { t, format } = useWords();
  const name = useNameOf()(one);
  const { caps, used } = one;
  const works = one.state === 'active' || one.state === 'paused';
  const lines = [
    ...(caps.per_day === null
      ? []
      : [
          {
            key: 'day',
            cap: caps.per_day,
            used: used.today,
            says: works
              ? t('standingApprovals.card.cap_day', {
                  used: format.number(used.today),
                  cap: format.number(caps.per_day),
                })
              : t('standingApprovals.card.cap_day_would', { cap: format.number(caps.per_day) }),
          },
        ]),
    ...(caps.per_week === null
      ? []
      : [
          {
            key: 'week',
            cap: caps.per_week,
            used: used.this_week,
            says: works
              ? t('standingApprovals.card.cap_week', {
                  used: format.number(used.this_week),
                  cap: format.number(caps.per_week),
                })
              : t('standingApprovals.card.cap_week_would', { cap: format.number(caps.per_week) }),
          },
        ]),
  ];
  if (lines.length === 0) return <Text>{t('standingApprovals.card.no_caps')}</Text>;
  return (
    <Col gap={6}>
      {lines.map((line) => (
        <Col key={line.key} gap={4}>
          <Text>{line.says}</Text>
          {works ? (
            <Progress
              label={t('standingApprovals.card.caps_of', { name })}
              share={line.cap === 0 ? 1 : Math.min(1, line.used / line.cap)}
              value={line.says}
            />
          ) : null}
        </Col>
      ))}
    </Col>
  );
}

function Budget({ one }: { one: Standing }) {
  const { t, format } = useWords();
  const name = useNameOf()(one);
  const budget = format.money(one.budget_cents * cents);
  if (one.state === 'proposed' || one.state === 'declined')
    return <Text>{t('standingApprovals.card.budget_would', { budget })}</Text>;
  const says = t('standingApprovals.card.spent', { spent: format.money(one.spent_cents * cents), budget });
  return (
    <Col gap={4}>
      <Text>{says}</Text>
      <Progress
        label={t('standingApprovals.card.budget_of', { name })}
        share={one.budget_cents === 0 ? 1 : Math.min(1, one.spent_cents / one.budget_cents)}
        value={says}
      />
    </Col>
  );
}

/** Why it stands still, or how it ended. */
function Why({ one, snooze }: { one: Standing; snooze: CardActs['snooze'] }) {
  const { t, format } = useWords();
  const go = useGo();
  const title = useNameOf()(one);
  const { paused, ended } = one;
  const leaveWords: LeaveWords = {
    open: t('standingApprovals.leave.open'),
    open_of: t('standingApprovals.leave.open_of', { title }),
    end: t('standingApprovals.leave.end'),
    end_of: t('standingApprovals.leave.end_of', { title }),
    day: t('standingApprovals.leave.day'),
    about: t('standingApprovals.leave.about'),
    needs_day: t('standingApprovals.leave.needs_day'),
    send: t('standingApprovals.leave.do'),
    done: (day) => t('standingApprovals.leave.done', { day }),
    ended: t('standingApprovals.leave.ended'),
    hint: t('standingApprovals.card.leave_hint'),
  };
  const left = (
    <LeaveUntil
      id={one.id}
      notice={one.notice}
      leftUntil={one.left_until}
      title={title}
      snooze={snooze}
      words={leaveWords}
    />
  );
  if (one.state === 'paused' && paused !== null) {
    const at = format.dateTime(paused.at);
    const cause = (() => {
      const record = paused.record;
      if (record?.kind === 'placement')
        return {
          label: t('standingApprovals.card.cause.placement'),
          href: go.to('Placements', { placement: record.id }),
        };
      if (record?.kind === 'mailbox')
        return {
          label: t('standingApprovals.card.cause.mailbox'),
          href: go.to('Mailboxes', { mailbox: record.id }),
        };
      if (record?.kind === 'account')
        return {
          label: t('standingApprovals.card.cause.account'),
          href: go.to('Accounts', { account: record.id }),
        };
      const venue =
        record?.kind === 'venue' ? record.id : paused.trip === 'rule_changed' ? one.venue_id : null;
      return venue === null
        ? null
        : { label: t('standingApprovals.card.cause.venue'), href: go.to('VenueDetail', { venue }) };
    })();
    return (
      <Note
        state={paused.trip === null ? 'watch' : 'foul'}
        icon="pause"
        title={
          paused.trip !== null
            ? t('standingApprovals.card.tripped', { at })
            : paused.by === null
              ? t('standingApprovals.card.paused', { at })
              : t('standingApprovals.card.paused_by', { at, name: paused.by.name })
        }
      >
        <Stack gap={4}>
          {paused.says === null ? null : <Text>{`${paused.says}.`}</Text>}
          {paused.reason === null ? null : <Text>{paused.reason}</Text>}
          {cause === null ? null : <Link href={cause.href}>{cause.label}</Link>}
          <Text>{t('standingApprovals.card.only_person')}</Text>
          {left}
        </Stack>
      </Note>
    );
  }
  if (one.ends_soon)
    return (
      <Note state="magenta" title={t('standingApprovals.card.soon', { day: format.day(one.ends_at) })}>
        {left}
      </Note>
    );
  if (one.state === 'declined' && one.declined_at !== null) {
    const at = format.dateTime(one.declined_at);
    return (
      <Note
        title={
          one.declined_by === null
            ? t('standingApprovals.card.declined', { at })
            : t('standingApprovals.card.declined_by', { at, name: one.declined_by.name })
        }
      >
        {one.decline_reason}
      </Note>
    );
  }
  if (ended === null) return null;
  const at = format.dateTime(ended.at);
  return (
    <Note
      title={
        ended.by === null
          ? t('standingApprovals.card.ended', { at })
          : t('standingApprovals.card.ended_by', { at, name: ended.by.name })
      }
    >
      <Stack gap={4}>
        {ended.reason === null ? null : <Text>{ended.reason}</Text>}
        {ended.replaced_by_id === null ? null : (
          <Link href={go.to('StandingApprovalDetail', { standing: ended.replaced_by_id })}>
            {t('standingApprovals.card.replaced')}
          </Link>
        )}
      </Stack>
    </Note>
  );
}

function useFacts(one: Standing) {
  const { t, format } = useWords();
  const go = useGo();
  const { account, mailbox, given_at, given_by, proposed, went_out } = one;
  const isNew = one.state === 'proposed' || one.state === 'declined';
  const kinds = one.scope.text_kinds ?? [];
  return [
    ...(account === null
      ? []
      : [
          {
            key: 'account',
            term: t('standingApprovals.card.account'),
            value: <Link href={go.to('Accounts', { account: account.id })}>{account.handle}</Link>,
          },
        ]),
    ...(mailbox === null
      ? []
      : [
          {
            key: 'mailbox',
            term: t('standingApprovals.card.mailbox'),
            value: <Link href={go.to('Mailboxes', { mailbox: mailbox.id })}>{mailbox.address}</Link>,
          },
        ]),
    ...(kinds.length === 0
      ? []
      : [
          {
            key: 'text_kinds',
            term: t('standingApprovals.card.text_kinds'),
            value: format.list(kinds.map(plain)),
          },
        ]),
    { key: 'caps', term: t('standingApprovals.card.caps'), value: <Room one={one} /> },
    { key: 'budget', term: t('standingApprovals.card.budget'), value: <Budget one={one} /> },
    ...(isNew
      ? [
          {
            key: 'proposed',
            term: t('standingApprovals.card.proposed_by'),
            value: (
              <Col gap={4}>
                {proposed.by === null ? null : (
                  <ActorName
                    actor={proposed.by}
                    isAgent={proposed.kind === 'platform_agent' || proposed.kind === 'job'}
                  />
                )}
                <Text size="small" tone="dim">
                  {proposed.by === null
                    ? t('standingApprovals.card.proposed_unknown', { at: format.dateTime(proposed.at) })
                    : format.dateTime(proposed.at)}
                </Text>
              </Col>
            ),
          },
          { key: 'why', term: t('standingApprovals.card.why'), value: proposed.reason },
        ]
      : [
          ...(given_at === null
            ? []
            : [
                {
                  key: 'given',
                  term: t('standingApprovals.card.given_by'),
                  value:
                    given_by === null
                      ? t('standingApprovals.card.given_unknown', { day: format.day(given_at) })
                      : t('standingApprovals.card.given', { name: given_by.name, day: format.day(given_at) }),
                },
              ]),
          {
            key: 'went_out',
            term: t('standingApprovals.card.went_out'),
            value:
              went_out.last_at === null
                ? t('standingApprovals.card.went_out_none')
                : t('standingApprovals.card.went_out_last', {
                    count: went_out.count,
                    at: format.dateTime(went_out.last_at),
                  }),
          },
          {
            key: 'held',
            term: t('standingApprovals.card.held'),
            value:
              one.held === 0
                ? t('standingApprovals.card.held_none')
                : t('standingApprovals.card.held_items', { count: one.held }),
          },
        ]),
  ];
}

export interface CardActs {
  readonly pause: Act<unknown, InputOf<'main', 'standing.pause'>>;
  readonly resume: Act<unknown, InputOf<'main', 'standing.resume'>>;
  readonly snooze: Act<unknown, InputOf<'main', 'notification.snooze'>>;
  readonly ask: (what: Asked, one: Standing) => void;
}

function Controls({ one, acts }: { one: Standing; acts: CardActs }) {
  const { t } = useWords();
  const go = useGo();
  const name = useNameOf()(one);
  const whyNot = {
    tighten: useWhyNot('standing.tighten'),
    decline: useWhyNot('standing.decline'),
    renew: useWhyNot('standing.renew'),
    end: useWhyNot('standing.end'),
  };
  const input = { standing_approval_id: one.id };
  const of = (act: string) => t('standingApprovals.act.of', { act, name });
  const asks = (what: Asked, label: string, more: { kind?: 'primary' | 'ghost' } = {}) => {
    const why = whyNot[what] ?? (what === 'decline' || what === 'renew' ? notAllowed(one) : undefined);
    return (
      <Button
        {...more}
        label={label}
        name={of(label)}
        size="small"
        anchor={`${what}-${one.id}`}
        disabled={why !== undefined || ((what === 'decline' || what === 'renew') && isLeftOut(one))}
        reason={why ?? undefined}
        onPress={() => acts.ask(what, one)}
      />
    );
  };
  const isGiven = one.state === 'active' || one.state === 'paused';
  const open = go.to('StandingApprovalDetail', { standing: one.id });
  return (
    <Row wrap>
      {one.state === 'proposed' ? (
        <Button
          label={t('standingApprovals.act.read')}
          name={t('standingApprovals.act.read_name', { name })}
          size="small"
          kind="primary"
          iconEnd="right"
          href={open}
          anchor={`open-${one.id}`}
        />
      ) : (
        <Button
          label={t('standingApprovals.act.open')}
          name={t('standingApprovals.act.open_name', { name })}
          size="small"
          href={open}
          anchor={`open-${one.id}`}
        />
      )}
      {one.state === 'proposed' ? asks('decline', t('standingApprovals.act.decline')) : null}
      {one.state === 'paused' ? (
        <ActButton
          act={acts.resume}
          input={input}
          label={t('standingApprovals.act.resume')}
          name={of(t('standingApprovals.act.resume'))}
          icon="play"
          size="small"
          anchor={`resume-${one.id}`}
          elsewhere
          disabled={isLeftOut(one)}
          reason={notAllowed(one)}
        />
      ) : null}
      {isGiven
        ? asks('renew', t('standingApprovals.act.renew'), one.ends_soon ? { kind: 'primary' } : {})
        : null}
      {isGiven || one.state === 'proposed' ? asks('tighten', t('standingApprovals.act.tighten')) : null}
      {one.state === 'active' ? (
        <ActButton
          act={acts.pause}
          input={input}
          label={t('standingApprovals.act.pause')}
          name={of(t('standingApprovals.act.pause'))}
          icon="pause"
          size="small"
          anchor={`pause-${one.id}`}
          elsewhere
        />
      ) : null}
      {isGiven ? asks('end', t('standingApprovals.act.end'), { kind: 'ghost' }) : null}
    </Row>
  );
}

export function StandingCard({
  one,
  place,
  zone = 'UTC',
  acts,
}: {
  one: Standing;
  /** The place of its product among all products, for its colour. */
  place: number | undefined;
  zone?: string;
  acts: CardActs;
}) {
  const { t, format } = useWords();
  const { clock } = useEngine();
  const go = useGo();
  const nameOf = useNameOf();
  const facts = useFacts(one);
  const isOver = one.state === 'ended' || one.state === 'declined';
  const needsYou = one.ends_soon || one.state === 'proposed';
  const { caps, used } = one;
  const isFull =
    one.state === 'active' &&
    ((caps.per_day !== null && used.today >= caps.per_day) ||
      (caps.per_week !== null && used.this_week >= caps.per_week));
  return (
    <Card
      title={nameOf(one)}
      level={2}
      anchor={`standing-${one.id}`}
      edge={one.state === 'paused' ? 'foul' : needsYou ? 'magenta' : one.state === 'active' ? 'sea' : 'line'}
      actions={
        needsYou ? (
          <Chip state="magenta">
            {t(one.ends_soon ? 'standingApprovals.card.needs_you' : 'standingApprovals.card.waits_for_you')}
          </Chip>
        ) : null
      }
      footer={<Controls one={one} acts={acts} />}
    >
      <Stack gap={12}>
        <Row wrap gap={8}>
          {one.product === null ? null : (
            <Row gap={6}>
              {place === undefined ? null : <ProductDot color={productColor(place)} />}
              <Text>{one.product.name}</Text>
            </Row>
          )}
          {one.place === null ? null : (
            <Link href={go.to('VenueDetail', { venue: one.place.id })}>{one.place.name}</Link>
          )}
          <RouteMark route={one.route} postsAsYou={one.kind === 'browser_post'} />
          {one.text_tier === null ? null : <TierMark tier={one.text_tier} />}
          {isOver ? null : (
            <Text tone="dim">
              {[
                t(
                  one.state === 'proposed'
                    ? 'standingApprovals.card.would_end'
                    : 'standingApprovals.card.ends',
                  {
                    day: format.day(one.ends_at),
                  },
                ),
                t('standingApprovals.card.days_left', {
                  count: daysUntil(one.ends_at, clock.now().getTime(), zone),
                }),
              ].join(', ')}
            </Text>
          )}
        </Row>
        <Text size="body">{one.sentence}</Text>
        <Why one={one} snooze={acts.snooze} />
        {one.stopped_by === null ? null : (
          <Text weight={600} tone="foul" anchor={`stopped-by-${one.id}`}>
            {t('standingApprovals.card.stopped_by', { what: one.stopped_by })}
          </Text>
        )}
        {one.no_longer_possible === null ? null : (
          <Text weight={600} tone="foul" anchor={`no-longer-${one.id}`}>
            {t('standingApprovals.card.no_longer', { what: one.no_longer_possible })}
          </Text>
        )}
        {isFull ? <Text weight={600}>{t('standingApprovals.card.full')}</Text> : null}
        <Facts items={facts} termWidth={120} />
      </Stack>
    </Card>
  );
}
