/** The marks that a record carries in every list: a route, who did it, how it left, when it is decided. */
import { designPhrases, routeWord, textTierWord, urgencyWord } from '@superseo/i18n';
import {
  AgentBadge,
  Avatar,
  Chip,
  Col,
  Link,
  RouteChip,
  Row,
  Text,
  TierTag,
  UrgencyChip,
} from '@superseo/ui';
import { ActButton } from '../answer/act.tsx';
import { type Act, useActOperation } from '../data/use-act.ts';
import { useEngine } from '../define/engine.ts';
import type { AnyOperation, DataOf, InputOf } from '../define/types.ts';
import { useFrameWords } from '../shell/words.ts';
import { useRecordAddress } from './link.tsx';

type PostingRoute = Parameters<typeof routeWord>[1];
type TextTier = Parameters<typeof textTierWord>[1];
type Marked = { readonly anchor?: string | undefined };

/** How something is posted there. An admin may have let the platform post as the person on a by-hand site. */
export function RouteMark({ route, postsAsYou = false }: { route: PostingRoute; postsAsYou?: boolean }) {
  const { locale } = useFrameWords();
  // With that switch on, the place is posted to through the person's own browser session.
  const word = routeWord(locale, postsAsYou ? 'browser' : route);
  return (
    <RouteChip route={route} {...(postsAsYou ? { postsAsYou: designPhrases(locale).postsAsYou } : {})}>
      {word}
    </RouteChip>
  );
}

export function TierMark({ tier }: { tier: TextTier }) {
  const { locale } = useFrameWords();
  return <TierTag tier={tier}>{textTierWord(locale, tier)}</TierTag>;
}

export type Urgency = Parameters<typeof urgencyWord>[1];
export interface Left {
  readonly by: { readonly name: string } | null;
  readonly until: string;
  readonly is_on: boolean;
}

/** The chip with its word, greyed for a row that someone left. */
export function UrgencyMark({ urgency, left }: { urgency: Urgency; left?: Left | null | undefined }) {
  const { locale } = useFrameWords();
  const said = useLeftWords();
  return (
    <UrgencyChip urgency={urgency} left={left?.is_on === true ? said(left) : undefined}>
      {urgencyWord(locale, urgency)}
    </UrgencyChip>
  );
}

/** "Left by Dana Reyes until Thu 14 Jan", on every screen that shows the thing. */
export function useLeftWords(): (given: Left) => string {
  const { words } = useEngine();
  const { t } = useFrameWords();
  return ({ by, until }) =>
    t('shell.bell.left', { who: by?.name ?? t('records.somebody'), date: words.format.day(until) });
}

export interface Actor {
  readonly id: string | null;
  readonly name: string;
  /** The coding agent that the person acted through. */
  readonly via: string | null;
}

/** Who did something: a person, a person through their coding agent, or an agent of the platform. */
export function ActorName({ actor, isAgent = false }: { actor: Actor; isAgent?: boolean }) {
  const { t } = useFrameWords();
  const { name, via } = actor;
  return (
    <Row gap={6}>
      {isAgent ? <AgentBadge name={name} size="small" beside /> : <Avatar name={name} size="small" beside />}
      <Text>{via === null ? name : t('records.via', { name, via })}</Text>
    </Row>
  );
}

/** "Went out by itself", and under which standing approval. Its approval has no person as decider. */
export function WentOutByItself({ standing, anchor }: { standing: { id: string; name: string } } & Marked) {
  const { locale } = useFrameWords();
  const address = useRecordAddress()('standing_approvals', standing.id);
  return (
    <Row wrap gap={8}>
      <Chip state="sea" {...(anchor === undefined ? {} : { anchor })}>
        {designPhrases(locale).wentOutByItself}
      </Chip>
      {address === null ? <Text>{standing.name}</Text> : <Link href={address}>{standing.name}</Link>}
    </Row>
  );
}

/** It was inside the scope of a standing approval, and became a request instead. */
export function HeldForYou({ why, anchor }: { why: string } & Marked) {
  const { locale } = useFrameWords();
  return (
    <Col gap={4}>
      <Row>
        <Chip state="magenta" {...(anchor === undefined ? {} : { anchor })}>
          {designPhrases(locale).heldForYou}
        </Chip>
      </Row>
      <Text size="small" tone="dim">
        {why}
      </Text>
    </Col>
  );
}

export interface WaitingDecision {
  /** What the platform does if nobody answers, in words: "Accepted". Null: it never decides this itself. */
  readonly would: string | null;
  readonly answer_by: string | null;
}

/** "Accepted on Sat 9 Jan at 09:00 if nobody answers", or "Waits for you". */
export function DecisionWaits({ would, answer_by }: WaitingDecision) {
  const { words } = useEngine();
  const { t } = useFrameWords();
  return (
    <Text size="small" tone="dim">
      {would === null || answer_by === null
        ? t('records.waits_for_you')
        : t('records.decided_if_nobody', { would, at: words.format.dateTime(answer_by) })}
    </Text>
  );
}

export interface DecidedWithoutYouProps {
  readonly planItem?: boolean;
  readonly decision: { readonly id: string; readonly at: string; readonly can_undo: boolean };
  /** What was decided, where a list has more than one: its button is "Undo", and is called "Undo <name>". */
  readonly name?: string | undefined;
  /** What the page reads beside `decision.list` that an Undo changes, such as `weekly.get`. */
  readonly refresh?: readonly AnyOperation<'main'>[] | undefined;
  /**
   * The act of the page, for a list that a row leaves once it is undone. The page draws `<ActAnswer act={undo} />` in a
   * place that stays, and names what it reads again at its own `useAct`.
   */
  readonly undo?: Act<DataOf<'main', 'decision.undo'>, InputOf<'main', 'decision.undo'>> | undefined;
}

/** What was decided by default, when, and Undo for as long as it can be undone. */
export function DecidedWithoutYou({
  decision,
  planItem,
  name,
  refresh = [],
  undo: given,
}: DecidedWithoutYouProps) {
  const { words } = useEngine();
  const { t, locale } = useFrameWords();
  const own = useActOperation('decision.undo', { refresh: ['decision.list', ...refresh] });
  const input = { decision_id: decision.id };
  const undo = given ?? own;
  const isUndone = undo.stateOf(input).state === 'ok';
  return (
    <Col gap={4}>
      <Row wrap gap={8}>
        <Chip anchor={`decision-${decision.id}`}>
          {planItem ? t('records.plan_accepted') : designPhrases(locale).decidedWithoutYou}
        </Chip>
        <Text size="small" tone="dim">
          {words.format.dateTime(decision.at)}
        </Text>
        {decision.can_undo && !isUndone ? (
          <ActButton
            act={undo}
            input={input}
            label={words('answer.undo')}
            {...(name === undefined ? {} : { name: t('records.undo_name', { name }) })}
            {...(given === undefined ? {} : { elsewhere: true })}
            kind="ghost"
            size="small"
          />
        ) : null}
      </Row>
      {planItem && !isUndone ? (
        <Text size="small" tone="dim">
          {t('records.plan_default_reason')}
        </Text>
      ) : null}
      {isUndone && given === undefined ? <Text>{words('answer.undone')}</Text> : null}
    </Col>
  );
}
