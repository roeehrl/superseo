/** Every standing approval: `/standing`. Chapter 18a section 8.10, chapter 28 section 2. */
import { ActAnswer, ListReading, Reading } from '@superseo/screens/answer';
import { useWhyNot } from '@superseo/screens/data';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { RunsAloneUntil, runwayEvents } from '@superseo/screens/records';
import { useProducts } from '@superseo/screens/shell';
import {
  Announce,
  Button,
  Card,
  Cols,
  Empty,
  Link,
  MainAside,
  Note,
  PageHead,
  Row,
  Segments,
  Stack,
  Tabs,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import { type CardActs, StandingCard } from './parts/card.tsx';
import { type Asked, AskFor, Propose } from './parts/dialogs.tsx';
import { Kinds, Never, Trips, When, WhoMayGive } from './parts/fixed.tsx';
import { WentOut } from './parts/out.tsx';
import { refresh, type Standing } from './parts/standing.ts';

const { useRead, useReadPages, useAct, useParams, useGo } = screenHooks('StandingApprovals');

const tabs = ['active', 'proposed', 'paused', 'ended'] as const;
type Tab = (typeof tabs)[number];
const tabWords = {
  active: 'standingApprovals.tab.active',
  proposed: 'standingApprovals.tab.proposed',
  paused: 'standingApprovals.tab.paused',
  ended: 'standingApprovals.tab.ended',
} as const satisfies Record<Tab, string>;
const emptyWords = {
  active: 'standingApprovals.empty.active',
  proposed: 'standingApprovals.empty.proposed',
  paused: 'standingApprovals.empty.paused',
  ended: 'standingApprovals.empty.ended',
  declined: 'standingApprovals.empty.declined',
} as const satisfies Record<Tab | 'declined', string>;

const approvalTabs = ['pending', 'approved', 'sent_back', 'expired'] as const;
const approvalTabWords = {
  pending: 'standingApprovals.approvals_tabs.pending',
  approved: 'standingApprovals.approvals_tabs.approved',
  sent_back: 'standingApprovals.approvals_tabs.sent_back',
  expired: 'standingApprovals.approvals_tabs.expired',
} as const satisfies Record<(typeof approvalTabs)[number], string>;

const events = ['standing.*', 'approval.*', 'placement.*', 'pause.*', 'notice.*'] as const;

function StandingApprovals() {
  const { t, format } = useWords();
  const go = useGo();
  const [{ state, product }, setParams] = useParams();
  const tab: Tab = state === 'declined' ? 'ended' : state;
  const horizon = useRead('queue.runway_get', {}, { events: runwayEvents });
  // Resolve the product filter from `product.list`, never from the horizon, so a failed horizon leaves the list working.
  const placed = useProducts();
  const products = placed.state === 'ready' ? placed.data.items : [];
  const placeOf = (id: string | null) => products.find((one) => one.id === id)?.place;
  const chosen = product === null ? undefined : products.find(({ key }) => key === product);
  const isUnknown = product !== null && placed.state === 'ready' && chosen === undefined;
  const productFailed = product !== null && (placed.state === 'refused' || placed.state === 'failed');
  // The list waits for the id of the product in the address, and never shows the others first.
  const waits = product !== null && chosen === undefined && !isUnknown;
  const ofProduct = chosen === undefined ? {} : { product_id: chosen.id };
  const states = state === 'ended' ? (['ended', 'declined'] as const) : ([state] as const);
  const list = useReadPages('standing.list', waits ? null : { ...ofProduct, states: [...states] }, {
    events: [...events],
  });
  const counts = list.beside?.counts;
  const pause = useAct('standing.pause', { refresh });
  const resume = useAct('standing.resume', { refresh });
  const snooze = useAct('notification.snooze', { refresh });
  const [asked, setAsked] = useState<{ what: Asked; one: Standing } | null>(null);
  const [isProposing, setProposing] = useState(false);
  const [told, setTold] = useState<string | null>(null);
  const whyNotPropose = useWhyNot('standing.propose');
  const acts: CardActs = {
    pause,
    resume,
    snooze,
    ask: (what, one) => {
      setTold(null);
      setAsked({ what, one });
    },
  };
  const zone = horizon.state === 'ready' ? horizon.data.time_zone : 'UTC';
  const title =
    counts === undefined
      ? t('screen.StandingApprovals')
      : counts.active + counts.paused + counts.proposed === 0
        ? t('standingApprovals.title.nothing')
        : [
            counts.active === 0
              ? t('standingApprovals.title.none_working')
              : t('standingApprovals.title.working', { count: counts.active }),
            ...(counts.paused === 0 ? [] : [t('standingApprovals.title.paused', { count: counts.paused })]),
            ...(counts.proposed === 0
              ? []
              : [t('standingApprovals.title.proposed', { count: counts.proposed })]),
          ].join(' ');
  const countOf = (one: Tab) =>
    counts === undefined ? undefined : one === 'ended' ? counts.ended + counts.declined : counts[one];
  const proposed = counts?.proposed ?? 0;
  return (
    <Stack gap={24}>
      <PageHead
        title={title}
        sub={t('standingApprovals.sub')}
        actions={
          <>
            <Button label={t('standingApprovals.weekly')} icon="compass" {...go.way('WeeklyReview')} />
            <Button
              label={t('standingApprovals.propose.open')}
              icon="plus"
              anchor="propose"
              disabled={whyNotPropose !== null}
              reason={whyNotPropose ?? undefined}
              onPress={() => setProposing(true)}
            />
          </>
        }
      />
      <Stack gap={12}>
        <Row wrap gap={8} align="center">
          <Tabs
            label={t('standingApprovals.approvals_tabs.label')}
            flat
            current="standing"
            items={[
              ...approvalTabs.map((one) => ({
                key: one,
                label: t(approvalTabWords[one]),
                href: go.to('Approvals', { state: one, product: product ?? undefined }),
                anchor: `approvals-tab-${one}`,
              })),
              {
                key: 'standing',
                label: t('standingApprovals.approvals_tabs.standing'),
                href: go.to('StandingApprovals', { state, product: product ?? undefined }),
                anchor: 'approvals-tab-standing',
                count: counts === undefined ? undefined : format.number(counts.active),
              },
            ]}
          />
          {counts === undefined || counts.proposed === 0 ? null : (
            <Text size="small" tone="magenta" anchor="standing-proposed">
              {t('standingApprovals.approvals_tabs.proposed', { count: counts.proposed })}
            </Text>
          )}
        </Row>
        <Row wrap justify="spread">
          <Segments
            label={t('standingApprovals.tabs.label')}
            value={tab}
            onChange={(next) => setParams({ state: next })}
            options={tabs.map((one) => {
              const count = countOf(one);
              return {
                value: one,
                label: t(tabWords[one]),
                count: count === undefined ? undefined : format.number(count),
                anchor: `tab-${one}`,
              };
            })}
          />
          {products.length < 2 && product === null ? null : (
            <Segments
              label={t('standingApprovals.filter.product')}
              value={chosen?.key ?? ''}
              onChange={(key) => setParams({ product: key === '' ? null : key })}
              anchor="filter-product"
              options={[
                { value: '', label: t('standingApprovals.filter.all_products') },
                ...products.map(({ key, name }) => ({ value: key, label: name })),
              ]}
            />
          )}
        </Row>
        {tab !== 'ended' ? null : (
          <Segments
            label={t('standingApprovals.filter.ended')}
            value={state === 'declined' ? 'declined' : 'ended'}
            onChange={(next) => setParams({ state: next })}
            options={[
              { value: 'ended', label: t('standingApprovals.filter.ended_all') },
              {
                value: 'declined',
                label: t('standingApprovals.filter.declined'),
                count: counts === undefined ? undefined : format.number(counts.declined),
                anchor: 'tab-declined',
              },
            ]}
          />
        )}
        {isUnknown ? (
          <Note
            state="watch"
            title={t('standingApprovals.filter.unknown_product', { key: product })}
            actions={
              <Button
                label={t('standingApprovals.filter.clear')}
                size="small"
                onPress={() => setParams({ product: null })}
              />
            }
          />
        ) : null}
        <Announce>{told === null ? null : <Text weight={600}>{told}</Text>}</Announce>
        <ActAnswer
          act={pause}
          label={t('standingApprovals.act.pause')}
          done={t('standingApprovals.act.paused')}
        />
        <ActAnswer
          act={resume}
          label={t('standingApprovals.act.resume')}
          done={t('standingApprovals.act.resumed')}
        />
      </Stack>
      <Card title={t('standingApprovals.horizon.title')} level={2} anchor="horizon">
        <Stack>
          <Text tone="dim">{t('standingApprovals.horizon.about')}</Text>
          <Reading read={horizon}>{(data) => <RunsAloneUntil data={data} board />}</Reading>
        </Stack>
      </Card>
      <MainAside
        aside={
          <Stack>
            <Trips items={list.items} />
            <WhoMayGive members={list.beside?.approver.members ?? []} />
          </Stack>
        }
      >
        <Stack gap={20}>
          {productFailed ? (
            <Reading read={placed}>{() => null}</Reading>
          ) : (
            <ListReading
              read={list}
              empty={
                <Card label={t(tabWords[tab])}>
                  <Empty
                    icon="shieldok"
                    action={
                      chosen !== undefined ? (
                        <Button
                          label={t('standingApprovals.filter.clear')}
                          onPress={() => setParams({ product: null })}
                        />
                      ) : state === 'active' && proposed > 0 ? (
                        <Button
                          label={t('standingApprovals.empty.see_proposed')}
                          href={go.to('StandingApprovals', { state: 'proposed' })}
                        />
                      ) : undefined
                    }
                  >
                    {chosen !== undefined
                      ? t('standingApprovals.empty.filtered')
                      : state === 'active' && proposed > 0
                        ? t('standingApprovals.empty.active_proposed', { count: proposed })
                        : t(emptyWords[state])}
                  </Empty>
                </Card>
              }
            >
              {(items) => (
                <Stack gap={20}>
                  {items.map((one) => (
                    <StandingCard
                      key={one.id}
                      one={one}
                      place={placeOf(one.product_id)}
                      zone={zone}
                      acts={acts}
                    />
                  ))}
                </Stack>
              )}
            </ListReading>
          )}
          {productFailed ? null : <WentOut productId={chosen?.id} />}
        </Stack>
      </MainAside>
      <Cols min={280}>
        <Kinds />
        <Never />
        <When />
      </Cols>
      <Row>
        <Link href={go.to('Approvals')}>{t('standingApprovals.requests')}</Link>
      </Row>
      {asked === null ? null : (
        <AskFor what={asked.what} one={asked.one} onClose={() => setAsked(null)} onTold={setTold} />
      )}
      {isProposing ? <Propose product={chosen?.id} onClose={() => setProposing(false)} /> : null}
    </Stack>
  );
}

export default defineScreen('StandingApprovals', {
  Component: StandingApprovals,
  title: (t) => t('screen.StandingApprovals'),
});
