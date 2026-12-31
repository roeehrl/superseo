/** The plan of one product: `/p/:product/plan` and `/p/:product/plan/:item`. Chapter 18a section 9.3. */
import { stateWord } from '@superseo/i18n';
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { openCompanion } from '@superseo/screens/companion';
import { useEveryPage } from '@superseo/screens/data';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { RecordLink } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import {
  Button,
  Empty,
  Grow,
  type Kpi,
  Kpis,
  MainAside,
  Note,
  PageHead,
  Row,
  Segments,
  Stack,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import { OfProduct, separator } from '../ProductOverview/parts/shared.tsx';
import { InDispute, LeftOut, RestsOn, Versions } from './parts/beside.tsx';
import { Propose } from './parts/form.tsx';
import { Gates } from './parts/gates.tsx';
import { type Grouping, Items } from './parts/items.tsx';
import { type Item, type ItemState, type Plan, refresh, states } from './parts/plan.ts';
import { DecisionRecord } from './parts/record.tsx';

const { useRead, useReadPages, useAct, useParams, useGo } = screenHooks('ProductPlan');

const stateAbout = {
  proposed: 'productPlan.about.proposed',
  accepted: 'productPlan.about.accepted',
  running: 'productPlan.about.running',
  done: 'productPlan.about.done',
  disputed: 'productPlan.about.disputed',
} as const satisfies Record<(typeof states)[number], string>;

const noPlanWords = {
  planning: 'productPlan.none.planning',
  not_learned: 'productPlan.none.not_learned',
  profile_waits: 'productPlan.none.profile_waits',
  not_started: 'productPlan.none.not_started',
  archived: 'productPlan.none.archived',
} as const satisfies Record<NonNullable<Plan['no_plan']>, string>;

const groupings = ['surface', 'state', 'gate'] as const;
const groupingWords = {
  surface: 'productPlan.by.surface',
  state: 'productPlan.by.state',
  gate: 'productPlan.by.gate',
} as const satisfies Record<Grouping, string>;

const versionOf = (text: string | null): number | null =>
  text !== null && /^[1-9]\d{0,5}$/.test(text) ? Number(text) : null;

/** The one that is open: that of the address, or else the first that a person could decide now. */
function openItem(items: readonly Item[], asked: string | null): string | null {
  if (asked !== null) return asked;
  const order: readonly ItemState[] = ['proposed', 'disputed', 'running', 'accepted', 'done'];
  for (const state of order) {
    const found = items.find((one) => one.state === state);
    if (found !== undefined) return found.id;
  }
  return null;
}

function Figures({ plan }: { plan: Plan }) {
  const { t, format, locale } = useWords();
  const { by_state } = plan.counts;
  const first = plan.items
    .filter(({ state, default_action }) => state === 'proposed' && default_action === 'accept')
    .flatMap(({ answer_by }) => answer_by ?? [])
    .toSorted()[0];
  return (
    <Kpis
      items={states.map(
        (state): Kpi => ({
          key: state,
          label: stateWord(locale, 'plan_items', state),
          value: format.number(by_state[state]),
          source:
            state === 'proposed' && first !== undefined
              ? t('productPlan.about.proposed_until', { at: format.dateTime(first) })
              : t(stateAbout[state]),
          anchor: `count-${state}`,
        }),
      )}
    />
  );
}

/** Why there is no plan, and what a person can do about it. */
function NoPlan({ plan, product }: { plan: Plan; product: Product }) {
  const { t } = useWords();
  const go = useGo();
  const { no_plan: why, planner_run: run } = plan;
  return (
    <Stack gap={12}>
      <Empty
        icon="map"
        anchor="no-plan"
        action={
          why === 'profile_waits' ? (
            <Button
              label={t('productPlan.none.to_profile')}
              href={go.to('ProductProfile', { product: product.key })}
            />
          ) : run === null ? undefined : (
            <RecordLink kind="runs" id={run.id}>
              {t('productPlan.none.to_run')}
            </RecordLink>
          )
        }
      >
        {t(why === null ? 'productPlan.none.not_started' : noPlanWords[why])}
      </Empty>
      {run?.state_reason == null ? null : (
        <Note state="watch" title={t('productPlan.none.ended')}>
          <Text>{run.state_reason}</Text>
        </Note>
      )}
    </Stack>
  );
}

function OneProduct({ product }: { product: Product }) {
  const { t, format, locale } = useWords();
  const go = useGo();
  const [params, setParams] = useParams();
  const [isProposing, setProposing] = useState(false);
  const [isListed, setListed] = useState(false);
  const version = versionOf(params.version);
  const of = { product_id: product.id };
  const read = useRead('plan.get', of, {
    events: ['plan_item.*', 'decision.*', 'product.*', 'run.done', 'run.failed', 'pause.*'],
  });
  const defaulted = useReadPages(
    'decision.list',
    { ...of, state: 'decided_by_default', limit: 100 },
    { events: ['decision.*'] },
  );
  const hasDefaulted = useEveryPage(defaulted);
  const replan = useAct('plan.replan', { refresh: [...refresh] });
  const { whyNot: proposeWhyNot } = useAct('plan.item_propose');

  const plan = read.state === 'ready' ? read.data : null;
  const counts = plan?.counts.by_state;
  const title =
    counts === undefined
      ? t('productPlan.title.loading', { product: product.name })
      : plan?.plan === null
        ? t('productPlan.title.none')
        : counts.running === 0
          ? t('productPlan.title.still', { count: counts.proposed })
          : t('productPlan.title.going', { count: counts.running, done: format.number(counts.done) });
  const grouping = params.group ?? 'surface';
  const isWaiting = replan.now.state === 'ok';
  const byDefault = defaulted.items.filter(({ record_kind }) => record_kind === 'plan_item');

  return (
    <Stack gap={16}>
      <PageHead
        eyebrow={
          plan?.plan == null
            ? undefined
            : [
                t('productPlan.version', { version: format.number(plan.plan.version) }),
                t('productPlan.made', {
                  name: plan.plan.made.by?.name ?? t('productPlan.planner'),
                  at: format.dateTime(plan.plan.made.at),
                }),
              ].join(separator)
        }
        title={title}
        sub={t('productPlan.sub')}
        actions={
          <>
            <Button
              label={t('productPlan.versions')}
              icon="history"
              anchor="open-versions"
              disabled={plan?.plan == null}
              onPress={() => setListed(true)}
            />
            <Button
              label={t('productPlan.map')}
              icon="diagram"
              href={go.to('Diagrams', { product: product.key, diagram: 'strategy' })}
              anchor="open-map"
            />
            <Button
              label={t('productPlan.discuss')}
              icon="chat"
              anchor="discuss"
              onPress={() =>
                openCompanion({
                  productId: product.id,
                  anchor: { kind: 'product', id: product.id, name: product.name },
                })
              }
            />
            <Button
              label={t('productPlan.form.propose')}
              icon="plus"
              anchor="open-propose"
              disabled={proposeWhyNot !== null}
              reason={proposeWhyNot ?? undefined}
              call={{ operation: 'plan.item_propose', input: of }}
              onPress={() => setProposing(true)}
            />
            <ActButton
              act={replan}
              input={of}
              label={t('productPlan.act.again_all')}
              icon="refresh"
              anchor="replan"
              elsewhere
            />
          </>
        }
      />
      <ActAnswer act={replan} label={t('productPlan.act.again_all')} />
      {!isWaiting || replan.now.state !== 'ok' ? null : (
        <Note
          state="sea"
          icon="bot"
          told
          anchor="planner-run"
          title={t(replan.now.data.was_running ? 'productPlan.planner_was' : 'productPlan.planner_began')}
        >
          <RecordLink kind="runs" id={replan.now.data.run_id}>
            {t('productPlan.none.to_run')}
          </RecordLink>
        </Note>
      )}
      <Reading read={read}>
        {(data) => {
          const { items, earlier_items: earlier } = data;
          if (data.plan === null && items.length === 0) return <NoPlan plan={data} product={product} />;
          const all = params.state === 'withdrawn' ? earlier : items;
          const shown = params.state === null ? all : all.filter(({ state }) => state === params.state);
          const open = openItem(shown.length > 0 ? shown : items, params.item);
          return (
            <Stack gap={16}>
              {data.is_paused ? (
                <Note state="watch" icon="pause" title={t('productPlan.paused')} anchor="plan-paused" />
              ) : null}
              <Figures plan={data} />
              <Gates plan={data} />
              <Row wrap gap={12}>
                <Segments<ItemState | 'all'>
                  label={t('productPlan.filter')}
                  value={params.state ?? 'all'}
                  onChange={(next) => setParams({ state: next === 'all' ? null : next })}
                  options={[
                    { value: 'all', label: t('ui.filter_all'), count: format.number(items.length) },
                    ...([...states, 'withdrawn'] as const)
                      .filter((state) => state !== 'withdrawn' || earlier.length > 0)
                      .map((state) => ({
                        value: state,
                        label: stateWord(locale, 'plan_items', state),
                        count: format.number(
                          state === 'withdrawn' ? earlier.length : data.counts.by_state[state],
                        ),
                      })),
                  ]}
                  anchor="state-filter"
                />
                <Grow />
                <Segments
                  label={t('productPlan.grouped')}
                  value={grouping}
                  onChange={(next) => setParams({ group: next })}
                  options={groupings.map((value) => ({ value, label: t(groupingWords[value]) }))}
                  anchor="grouping"
                />
              </Row>
              <Text size="small" tone="dim" anchor="without-you">
                {[
                  ...(hasDefaulted ? [t('productPlan.without_you', { count: byDefault.length })] : []),
                  t('productPlan.by_hand_about'),
                  t('productPlan.takes', {
                    weekly: format.number(data.totals.weekly_minutes),
                    once: format.number(data.totals.once_minutes),
                    by_hand: format.number(data.totals.by_hand_minutes),
                    cost: format.money(data.totals.cost_cents * 10_000),
                  }),
                ].join(' ')}
              </Text>
              <MainAside
                width="wide"
                aside={
                  <Stack>
                    {open === null ? null : (
                      <DecisionRecord key={open} id={open} product={product} decisions={defaulted.items} />
                    )}
                    <InDispute plan={data} product={product} />
                    <RestsOn plan={data} />
                    <LeftOut plan={data} product={product} />
                  </Stack>
                }
              >
                {shown.length === 0 ? (
                  <Empty
                    icon="filter"
                    action={
                      <Button
                        label={t('ui.filters_clear')}
                        size="small"
                        onPress={() => setParams({ state: null })}
                      />
                    }
                  >
                    {t('productPlan.no_match')}
                  </Empty>
                ) : (
                  <Stack gap={12}>
                    {params.state === 'withdrawn' && earlier.length === 50 ? (
                      <Text size="small" tone="dim" anchor="earlier-cap-note">
                        {t('productPlan.earlier.cap_note')}
                      </Text>
                    ) : null}
                    <Items
                      items={shown}
                      grouping={grouping}
                      product={product}
                      open={open}
                      decisions={defaulted.items}
                    />
                  </Stack>
                )}
              </MainAside>
            </Stack>
          );
        }}
      </Reading>
      {plan !== null && (isListed || version !== null) ? (
        <Versions
          product={product}
          plan={plan}
          open={version}
          onOpen={(next) => setParams({ version: String(next) })}
          onClose={() => {
            setListed(false);
            if (version !== null) setParams({ version: null });
          }}
        />
      ) : null}
      {isProposing ? (
        <Propose
          product={product}
          onClose={() => setProposing(false)}
          thenOpen={(item) => {
            setProposing(false);
            setParams({ item, state: null });
          }}
        />
      ) : null}
    </Stack>
  );
}

function ProductPlan() {
  const { t } = useWords();
  const [{ product }] = useParams();
  const go = useGo();
  return (
    <OfProduct
      address={product}
      title={t('screen.ProductPlan')}
      gone={{
        says: t('productPlan.gone', { product }),
        action: t('productPlan.all_products'),
        href: go.to('Products', {}),
      }}
    >
      {(one) => <OneProduct key={one.id} product={one} />}
    </OfProduct>
  );
}

export default defineScreen('ProductPlan', {
  Component: ProductPlan,
  title: (t) => t('screen.ProductPlan'),
});
