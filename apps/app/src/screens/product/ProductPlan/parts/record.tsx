/**
 * The decision record of one item: what is done and why, the evidence with its class and date, what else was
 * considered, what it waits for, and how it will be known. Under it stand the decisions that a member can take.
 */
import { stateWord } from '@superseo/i18n';
import { ActAnswer, ActButton, isHidden, LevelPlaceholder, Reading } from '@superseo/screens/answer';
import { openCompanion } from '@superseo/screens/companion';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { RecordLink, RouteMark, TierMark, useRecordAddress } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import {
  Button,
  Card,
  Chip,
  Dot,
  Eyebrow,
  Facts,
  Heading,
  Link,
  List,
  ListRow,
  Note,
  Panel,
  Row,
  Rule,
  Stack,
  Tag,
  Text,
} from '@superseo/ui';
import { type ReactNode, useState } from 'react';
import { Asking, separator, useTold, WordsInput } from '../../ProductOverview/parts/shared.tsx';
import { Revise } from './form.tsx';
import { Waits } from './items.tsx';
import {
  confidenceWords,
  type Decision,
  type FullItem,
  gateWords,
  looks,
  refresh,
  surfaceWords,
  useItemWords,
} from './plan.ts';

const { useRead, useAct, useForm, useGo } = screenHooks('ProductPlan');

type Asked = 'dispute' | 'withdraw' | 'close' | 'revise';

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Stack gap={6}>
      <Eyebrow>{title}</Eyebrow>
      {children}
    </Stack>
  );
}

/** A knowledge item behind the plan, with the day it was last found to be true, by the level of the organization. */
export function Rests({
  id,
  title,
  note,
  last,
  isOff,
  isStale,
}: {
  id: string;
  title: string;
  /** How many items rest on it. */
  note?: string | undefined;
  last: boolean;
  /** It is retired, or the organization does not use it. */
  isOff: string | null;
  /** Stale flag from `plan.get` before `knowledge.get` resolves. */
  isStale?: boolean | undefined;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const read = useRead('knowledge.get', { knowledge_item_id: id }, { events: ['knowledge.*'] });
  const known = read.state === 'ready' ? read.data : null;
  const at = known?.last_verified_at ?? null;
  const verified = isHidden(at) ? null : at;
  const stale = known?.stale === true || isStale === true;
  return (
    <ListRow
      title={title}
      top
      last={last}
      href={go.to('Knowledge', { item: id })}
      lead={<Dot state={isOff !== null || stale ? 'watch' : 'fair'} />}
      meta={
        <Text size="small" tone={isOff !== null || stale ? 'watch' : 'dim'}>
          {[
            ...(isOff === null ? [] : [isOff]),
            ...(verified === null ? [] : [t('productPlan.rests.verified', { day: format.date(verified) })]),
            ...(stale ? [t('productPlan.rests.stale')] : []),
          ].join(separator)}
        </Text>
      }
      trail={note === undefined ? undefined : <Tag>{note}</Tag>}
    >
      {isHidden(at) ? <LevelPlaceholder hidden={at} /> : null}
    </ListRow>
  );
}

export function useIsOff(): (one: { is_retired: boolean; is_vetoed: boolean }) => string | null {
  const { t } = useWords();
  return ({ is_retired, is_vetoed }) =>
    is_retired ? t('productPlan.rests.retired') : is_vetoed ? t('productPlan.rests.vetoed') : null;
}

function Evidence({ item }: { item: FullItem }) {
  const { t, format } = useWords();
  const { platform } = useEngine();
  const addressOf = useRecordAddress();
  if (item.evidence.length === 0)
    return (
      <Text size="small" tone="dim">
        {t('productPlan.record.no_evidence')}
      </Text>
    );
  return (
    <Stack gap={8}>
      {item.evidence.map(({ what, class: kind, date, url, record }, at) => {
        const address = record === null ? null : addressOf(record.kind, record.id);
        return (
          <Panel key={`${what}-${at}`} look="well" gap={4} anchor={`evidence-${at + 1}`} label={what}>
            <Text size="small">{what}</Text>
            <Row wrap gap={8}>
              <Text size="tiny" tone="faint">
                {[kind, ...(date === null ? [] : [format.date(date)])].join(separator)}
              </Text>
              {address === null ? null : (
                <Link size="small" href={address}>
                  {t('productPlan.record.open_evidence')}
                </Link>
              )}
              {url === null ? null : (
                <Button
                  label={t('productPlan.record.open_page')}
                  name={t('productPlan.record.open_page_name', { what })}
                  size="small"
                  kind="ghost"
                  iconEnd="open"
                  onPress={() => void platform.outside.open(url)}
                />
              )}
            </Row>
          </Panel>
        );
      })}
    </Stack>
  );
}

const factWords = {
  open: 'productPlan.fact.open',
  answered: 'productPlan.fact.answered',
  proposed: 'productPlan.fact.proposed',
  confirmed: 'productPlan.fact.confirmed',
  rejected: 'productPlan.fact.rejected',
  retired: 'productPlan.fact.retired',
} as const satisfies Record<FullItem['facts_needed'][number]['state'], string>;

function WhatItWaitsFor({ item, product }: { item: FullItem; product: Product }) {
  const { t, format } = useWords();
  const go = useGo();
  const { gates, facts_needed: facts, after } = item;
  if (gates.length === 0 && facts.length === 0 && after.length === 0)
    return (
      <Text size="small" tone="dim">
        {t('productPlan.gate.none')}
      </Text>
    );
  return (
    <Panel>
      {gates.map(({ says, state, opens_on, needs }) => (
        <Row key={says} gap={8} align="start">
          <Dot
            state={state === 'open' ? 'fair' : state === 'blocked_on' ? 'magenta' : 'plain'}
            ring={state === 'blocked_until' || state === 'unknown'}
          />
          <Stack gap={2}>
            <Text size="small" weight={600}>
              {says}
            </Text>
            <Text size="small" tone="dim">
              {[
                t(gateWords[state]),
                ...(opens_on === null ? [] : [format.day(opens_on)]),
                ...(needs === null || needs === '' ? [] : [needs]),
              ].join(separator)}
            </Text>
          </Stack>
        </Row>
      ))}
      {facts.map(({ question, state }) => (
        <Row key={question} gap={8} align="start">
          <Dot state={state === 'confirmed' || state === 'answered' ? 'fair' : 'magenta'} />
          <Stack gap={2}>
            <Text size="small">{question}</Text>
            <Text size="small" tone="dim">
              {t(factWords[state])}
            </Text>
          </Stack>
        </Row>
      ))}
      {facts.length === 0 ? null : (
        <Link size="small" href={go.to('ProductProfile', { product: product.key })} anchor="to-facts">
          {t('productPlan.fact.sheet')}
        </Link>
      )}
      {after.map(({ title, item_id }) => (
        <Text key={title} size="small" tone="dim">
          {item_id === null ? (
            t('productPlan.record.after', { title })
          ) : (
            <Link size="small" href={go.to('ProductPlan', { product: product.key, item: item_id })}>
              {t('productPlan.record.after', { title })}
            </Link>
          )}
        </Text>
      ))}
    </Panel>
  );
}

/** A decision that needs words: why, or what the proof showed. */
function Say({
  item,
  what,
  onClose,
  onDone,
}: {
  item: FullItem;
  what: Exclude<Asked, 'revise'>;
  onClose: () => void;
  onDone: (says: string) => void;
}) {
  const { t } = useWords();
  const dispute = useForm('plan.item_dispute', {
    initial: { item_id: item.id, reason: '' },
    refresh: [...refresh, 'chat.thread_list'],
    onDone: () => onDone(t('productPlan.act.disputed')),
  });
  const withdraw = useForm('plan.item_withdraw', {
    initial: { item_id: item.id, reason: '' },
    refresh,
    onDone: () => onDone(t('productPlan.act.withdrawn')),
  });
  const close = useForm('plan.item_close', {
    initial: { item_id: item.id, proof: '' },
    refresh,
    onDone: () => onDone(t('productPlan.act.closed')),
  });
  const { title, about, label, form, field, act } =
    what === 'dispute'
      ? {
          title: t('productPlan.act.dispute_title'),
          about: t('productPlan.act.dispute_about'),
          label: t('productPlan.act.why_wrong'),
          form: dispute,
          field: dispute.field('reason'),
          act: t('productPlan.act.dispute'),
        }
      : what === 'withdraw'
        ? {
            title: t('productPlan.act.withdraw_title'),
            about: t('productPlan.act.withdraw_about'),
            label: t('productPlan.act.why'),
            form: withdraw,
            field: withdraw.field('reason'),
            act: t('productPlan.act.withdraw'),
          }
        : {
            title: t('productPlan.act.close_title'),
            about: t('productPlan.act.close_about'),
            label: t('productPlan.act.proof'),
            form: close,
            field: close.field('proof'),
            act: t('productPlan.act.close'),
          };
  return (
    <Asking
      title={title}
      about={about}
      onClose={onClose}
      anchor={`${what}-item`}
      footer={<ActButton form={form} label={act} kind="ink" anchor={`${what}-item-act`} />}
    >
      <WordsInput field={field} label={label} rows={3} maxLength={4000} anchor="field-words" />
    </Asking>
  );
}

function Decide({ item, tell }: { item: FullItem; tell: (says: string) => void }) {
  const { t } = useWords();
  const [asked, setAsked] = useState<Asked | null>(null);
  const accept = useAct('plan.item_accept', { refresh, onDone: () => tell(t('productPlan.act.accepted')) });
  const again = useAct('plan.replan', { refresh, onDone: () => tell(t('productPlan.act.planned')) });
  const { whyNot: disputeWhyNot } = useAct('plan.item_dispute');
  const { whyNot: withdrawWhyNot } = useAct('plan.item_withdraw');
  const { whyNot: closeWhyNot } = useAct('plan.item_close');
  const { whyNot: reviseWhyNot } = useAct('plan.item_revise');
  const whyNotOf = {
    dispute: disputeWhyNot,
    withdraw: withdrawWhyNot,
    close: closeWhyNot,
    revise: reviseWhyNot,
  } as const;
  const { state, id } = item;
  const isOpen = state === 'proposed' || state === 'accepted' || state === 'running' || state === 'disputed';
  const button = (what: Asked, operation: string, label: string, icon?: 'chat' | 'edit' | 'check') => (
    <Button
      label={label}
      size="small"
      anchor={what}
      disabled={whyNotOf[what] !== null}
      reason={whyNotOf[what] ?? undefined}
      {...(icon === undefined ? {} : { icon })}
      call={{ operation, input: { item_id: id } }}
      onPress={() => setAsked(what)}
    />
  );
  return (
    <Stack gap={8}>
      {isOpen ? (
        <Row wrap gap={8}>
          {state === 'proposed' || state === 'disputed' ? (
            <ActButton
              act={accept}
              input={{ item_id: id }}
              label={t('productPlan.act.accept')}
              kind="primary"
              icon="check"
              size="small"
              anchor="accept"
              elsewhere
            />
          ) : null}
          {state === 'running'
            ? button('close', 'plan.item_close', t('productPlan.act.close'), 'check')
            : null}
          {state === 'disputed'
            ? null
            : button('dispute', 'plan.item_dispute', t('productPlan.act.dispute'), 'chat')}
          {button('revise', 'plan.item_revise', t('productPlan.act.revise'), 'edit')}
          <Button
            label={t('productPlan.ask_item')}
            size="small"
            kind="ghost"
            icon="spark"
            anchor="ask-item"
            onPress={() =>
              openCompanion({
                productId: item.product_id,
                anchor: { kind: 'plan_item', id: item.id, name: item.title },
                ...(item.thread_id === null ? {} : { threadId: item.thread_id }),
              })
            }
          />
          {state === 'proposed' || state === 'disputed' ? (
            <ActButton
              act={again}
              input={{ product_id: item.product_id, item_id: id }}
              label={t('productPlan.act.again')}
              size="small"
              kind="ghost"
              anchor="plan-item-again"
              elsewhere
            />
          ) : null}
          {button('withdraw', 'plan.item_withdraw', t('productPlan.act.withdraw'))}
        </Row>
      ) : null}
      <ActAnswer act={accept} label={t('productPlan.act.accept')} />
      <ActAnswer act={again} label={t('productPlan.act.again')} />
      {state === 'proposed' || state === 'accepted' || state === 'running' ? (
        <Text size="small" tone="dim">
          {t('productPlan.act.dispute_opens')}
        </Text>
      ) : null}
      {item.thread_id === null ? null : (
        <Row>
          <Button
            label={t('productPlan.dispute.chat')}
            icon="chat"
            size="small"
            anchor="open-thread"
            onPress={() =>
              openCompanion({
                productId: item.product_id,
                threadId: item.thread_id,
                anchor: { kind: 'plan_item', id: item.id, name: item.title },
              })
            }
          />
        </Row>
      )}
      {asked === null || asked === 'revise' ? null : (
        <Say
          item={item}
          what={asked}
          onClose={() => setAsked(null)}
          onDone={(says) => {
            setAsked(null);
            tell(says);
          }}
        />
      )}
      {asked === 'revise' ? (
        <Revise
          item={item}
          onClose={() => setAsked(null)}
          onDone={() => {
            setAsked(null);
            tell(t('productPlan.act.revised'));
          }}
        />
      ) : null}
    </Stack>
  );
}

function Body({
  item,
  product,
  decisions,
}: {
  item: FullItem;
  product: Product;
  decisions: readonly Decision[];
}) {
  const { t, format, locale } = useWords();
  const { lead } = useItemWords();
  const isOff = useIsOff();
  const { proposed } = item;
  return (
    <Stack gap={16}>
      <Heading level={3} size="heading">
        {item.title}
      </Heading>
      <Row wrap gap={6}>
        <Tag>{t(surfaceWords[item.surface])}</Tag>
        {item.playbook_key !== null && item.playbook_row_version !== null ? (
          <Tag look="plain">
            {t('productPlan.record.playbook', {
              key: item.playbook_key,
              version: item.playbook_row_version,
            })}
          </Tag>
        ) : null}
        {item.route === null ? null : <RouteMark route={item.route} />}
        {item.text_tier === null ? null : <TierMark tier={item.text_tier} />}
      </Row>
      <Row wrap gap={8}>
        <Text size="small" tone="dim">
          {[
            t(proposed.is_persons ? 'productPlan.record.persons' : 'productPlan.record.proposed_by', {
              name: proposed.by?.name ?? t('productPlan.planner'),
              at: format.dateTime(proposed.at),
            }),
            t('productPlan.record.sure', { how: t(confidenceWords[item.confidence]) }),
          ].join(separator)}
        </Text>
        {proposed.run_id === null ? null : (
          <RecordLink kind="runs" id={proposed.run_id}>
            {t('productPlan.record.work')}
          </RecordLink>
        )}
      </Row>
      <Waits item={item} decisions={decisions} />
      <Part title={t('productPlan.record.what')}>
        <Text>{item.detail}</Text>
      </Part>
      <Part title={t('productPlan.record.why')}>
        <Text>{item.reasoning}</Text>
        <Evidence item={item} />
      </Part>
      {item.rejected_alternatives.length === 0 ? null : (
        <Part title={t('productPlan.record.considered')}>
          {item.rejected_alternatives.map(({ what, why }) => (
            <Row key={what} gap={8} align="start">
              <Dot state="foul" />
              <Stack gap={2}>
                <Text size="small" weight={600}>
                  {what}
                </Text>
                <Text size="small" tone="dim">
                  {why}
                </Text>
              </Stack>
            </Row>
          ))}
        </Part>
      )}
      <Part title={t('productPlan.record.gate')}>
        <WhatItWaitsFor item={item} product={product} />
      </Part>
      <Facts
        termWidth={104}
        items={[
          { key: 'lead', term: t('productPlan.lead'), value: lead(item.lead_time_days) },
          ...(item.expected_effect === null
            ? []
            : [{ key: 'effect', term: t('productPlan.form.effect'), value: item.expected_effect }]),
          ...(item.risk === null
            ? []
            : [{ key: 'risk', term: t('productPlan.form.risk'), value: item.risk }]),
          {
            key: 'effort',
            term: t('productPlan.record.effort'),
            value:
              item.effort_minutes === 0
                ? t('productPlan.nothing_for_you')
                : t(item.is_weekly ? 'productPlan.minutes_weekly' : 'productPlan.minutes', {
                    count: item.effort_minutes,
                  }),
          },
          {
            key: 'cost',
            term: t('productPlan.record.cost'),
            value:
              item.cost_cents === null
                ? t('productPlan.record.no_cost')
                : t(
                    item.is_within_budget ? 'productPlan.record.in_budget' : 'productPlan.record.over_budget',
                    {
                      cost: format.money(item.cost_cents * 10_000),
                    },
                  ),
          },
          ...(item.needs_new_connection
            ? [
                {
                  key: 'connection',
                  term: t('productPlan.record.needs'),
                  value: t('productPlan.record.new_connection'),
                },
              ]
            : []),
        ]}
      />
      {item.knowledge.length === 0 && item.lessons.length === 0 ? null : (
        <Part title={t('productPlan.record.relies')}>
          <List label={t('productPlan.record.relies')}>
            {item.knowledge.map((one, at) => (
              <Rests
                key={one.id}
                id={one.id}
                title={one.title}
                isOff={isOff(one)}
                isStale={one.is_stale}
                last={at === item.knowledge.length - 1 && item.lessons.length === 0}
              />
            ))}
            {item.lessons.map(({ id, statement, state }, at) => (
              <ListRow
                key={id}
                title={statement}
                last={at === item.lessons.length - 1}
                meta={
                  <Text size="small" tone="dim">
                    {t('productPlan.record.lesson', { state: stateWord(locale, 'org_lessons', state) })}
                  </Text>
                }
              />
            ))}
          </List>
        </Part>
      )}
      <Part title={t('productPlan.record.know')}>
        {item.mechanism === '' ? null : <Text size="small">{item.mechanism}</Text>}
        <Text size="small">
          {item.how_we_will_know === '' ? t('productPlan.record.not_said') : item.how_we_will_know}
        </Text>
      </Part>
      {item.task_list.length === 0 ? null : (
        <Part title={t('productPlan.record.tasks', { count: item.tasks.total })}>
          <List label={t('productPlan.record.tasks', { count: item.tasks.total })}>
            {item.task_list.map((task, at) => (
              <ListRow
                key={task.id}
                title={task.title}
                last={at === item.task_list.length - 1}
                meta={
                  <Text size="small" tone="dim">
                    {[stateWord(locale, 'tasks', task.state), format.day(task.due_date)].join(separator)}
                  </Text>
                }
              />
            ))}
          </List>
        </Part>
      )}
      {item.proof === null ? null : (
        <Note
          state="fair"
          icon="check"
          anchor="proof"
          title={
            item.done_at === null
              ? t('productPlan.record.proof')
              : t('productPlan.record.done', { day: format.date(item.done_at) })
          }
        >
          <Text>{item.proof}</Text>
        </Note>
      )}
      {item.dispute_reason === null ? null : (
        <Note state="watch" title={t('productPlan.record.disputed')} anchor="dispute-reason">
          <Text>{item.dispute_reason}</Text>
        </Note>
      )}
      {item.withdrawn_reason === null ? null : (
        <Note title={t('productPlan.record.withdrawn')} anchor="withdrawn-reason">
          <Text>{item.withdrawn_reason}</Text>
        </Note>
      )}
      <Rule />
    </Stack>
  );
}

export function DecisionRecord({
  id,
  product,
  decisions,
}: {
  id: string;
  product: Product;
  decisions: readonly Decision[];
}) {
  const { t, locale } = useWords();
  const [told, tell] = useTold();
  const read = useRead(
    'plan.item_get',
    { item_id: id },
    { events: ['plan_item.*', 'decision.*', 'task.*', 'knowledge.*'] },
  );
  const item = read.state === 'ready' ? read.data : null;
  return (
    <Card
      title={t('productPlan.record.title')}
      level={2}
      anchor="record"
      edge={item?.state === 'proposed' ? 'magenta' : 'line'}
      actions={
        item === null ? undefined : (
          <Chip state={looks[item.state]}>{stateWord(locale, 'plan_items', item.state)}</Chip>
        )
      }
    >
      <Stack gap={12}>
        <Reading read={read}>
          {(found) => (
            <Stack gap={12}>
              <Body item={found} product={product} decisions={decisions} />
              <Decide item={found} tell={tell} />
            </Stack>
          )}
        </Reading>
        {told}
      </Stack>
    </Card>
  );
}
