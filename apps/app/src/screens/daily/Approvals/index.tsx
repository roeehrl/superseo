/** Approvals: `/approvals`. Chapter 18a section 8.2. */
import { ActAnswer, ListReading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { defineScreen, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { WentOutByItself } from '@superseo/screens/records';
import { useProducts } from '@superseo/screens/shell';
import {
  Announce,
  Button,
  Card,
  Empty,
  List,
  ListRow,
  MainAside,
  PageHead,
  ProductDot,
  productColor,
  Row,
  Segments,
  Stack,
  Tabs,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import { byPlace, noonOf } from '../ApprovalDetail/parts/request.ts';
import { BoundTo, IfAllApproved, WhoMayApprove } from './parts/beside.tsx';
import { RequestCard } from './parts/card.tsx';
import { DecidedFigures, DecidedList } from './parts/decided.tsx';
import { type Listed, refresh, type State, type Summary, statesOf } from './parts/request.ts';

const { useReadPages, useAct, useParams, useGo } = screenHooks('Approvals');

const separator = ' · ';
const day = 86_400_000;
const events = ['approval.*', 'draft.version_saved', 'draft.check_done', 'standing.*'] as const;
const lastDecisions = 8;

const tabs = {
  pending: 'approvals.tab.pending',
  approved: 'approvals.tab.approved',
  sent_back: 'approvals.tab.sent_back',
  expired: 'approvals.tab.expired',
} as const satisfies Record<State, string>;
const order = ['pending', 'approved', 'sent_back', 'expired'] as const satisfies readonly State[];

/** What went out by itself since yesterday, of the releases that were made last. */
function SinceYesterday({ product_id }: { product_id: string | undefined }) {
  const { t, format } = useWords();
  const { clock } = useEngine();
  const read = useReadPages(
    'approval.list',
    {
      kinds: ['standing'],
      states: ['used'],
      limit: 20,
      ...(product_id === undefined ? {} : { product_id }),
    },
    { events: ['approval.used'] },
  );
  const from = new Date(clock.now().getTime() - day).toISOString();
  return (
    <Card title={t('approvals.went_out.title')} level={2} anchor="went-out" body="flush">
      <ListReading read={read} empty={<Empty>{t('approvals.went_out.nothing')}</Empty>}>
        {(items) => {
          const fresh = items.filter(({ used_at }) => used_at !== null && used_at >= from);
          if (fresh.length === 0) return <Empty>{t('approvals.went_out.nothing')}</Empty>;
          return (
            <List label={t('approvals.went_out.title')}>
              {fresh.map(({ id, title, used_at, place, standing_approval: standing }, index) => (
                <ListRow
                  key={id}
                  title={title}
                  last={index === fresh.length - 1}
                  meta={[...(place === null ? [] : [place.name]), format.dateTime(used_at ?? from)].join(
                    separator,
                  )}
                >
                  {standing === null ? null : (
                    <WentOutByItself standing={{ id: standing.id, name: standing.sentence }} />
                  )}
                </ListRow>
              ))}
            </List>
          );
        }}
      </ListReading>
    </Card>
  );
}

function useTitle(state: State, summary: Summary | null): string {
  const { t } = useWords();
  if (summary === null) return t('screen.Approvals');
  const count = summary[state === 'pending' ? 'waiting' : state];
  switch (state) {
    case 'pending':
      return count === 0 ? t('approvals.title.none') : t('approvals.title.waiting', { count });
    case 'approved':
      return t('approvals.title.approved', { count });
    case 'sent_back':
      return t('approvals.title.sent_back', { count });
    case 'expired':
      return t('approvals.title.expired', { count });
  }
}

function Approvals() {
  const { t, format } = useWords();
  const { clock } = useEngine();
  const go = useGo();
  const [{ state, product: key }, setParams] = useParams();
  const [sentBack, setSentBack] = useState<string | null>(null);
  const products = useProducts();
  const product = products.state === 'ready' ? products.data.items.find((one) => one.key === key) : undefined;
  // A filter waits for the id of its product. A key that no product has filters nothing.
  const isReady = key === null || products.state === 'ready' || products.state === 'failed';
  const of = product === undefined ? {} : { product_id: product.id };
  const isWaiting = state === 'pending';

  const list = useReadPages(
    'approval.list',
    isReady ? { states: [...statesOf[state]], limit: 10, ...of } : null,
    { events: [...events] },
  );
  const last = useReadPages(
    'approval.list',
    isReady && isWaiting
      ? {
          states: [...statesOf.approved, ...statesOf.sent_back, ...statesOf.expired],
          limit: lastDecisions,
          ...of,
        }
      : null,
    { events: ['approval.*'] },
  );
  const standing = useReadPages(
    'standing.list',
    isReady ? { states: ['proposed'], limit: 100, ...of } : null,
    { events: ['standing.*'] },
  );
  useEveryPage(standing);
  const hasNewer = list.items.some(({ newer_version }) => newer_version !== null);
  const drafts = useReadPages(
    'draft.list',
    hasNewer ? { states: ['waiting_approval'], limit: 100, ...of } : null,
    { events: ['draft.*'] },
  );
  useEveryPage(drafts);

  const give = useAct('approval.give', { refresh: [...refresh] });
  const cancel = useAct('approval.cancel', { refresh: [...refresh] });
  const snooze = useAct('notification.snooze', { refresh: [...refresh] });

  const summary = list.beside?.summary ?? null;
  const approver = list.beside?.approver ?? null;
  const title = useTitle(state, summary);
  const eyebrow = [
    format.date(clock.now()),
    ...(summary === null || summary.first_expires_at === null || !isWaiting
      ? []
      : [t('approvals.eyebrow.first', { at: format.day(summary.first_expires_at) })]),
  ].join(separator);
  const [first] = list.items;
  const places = products.state === 'ready' ? products.data.items : [];
  const counts = standing.beside?.counts ?? null;
  const proposed = standing.items;

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={eyebrow}
        title={title}
        sub={t('approvals.sub')}
        actions={
          <>
            <Button label={t('approvals.phone')} icon="phone" href={go.to('Notifications', {})} />
            {isWaiting && first !== undefined ? (
              <Button
                label={t('approvals.in_order')}
                kind="primary"
                iconEnd="arrow"
                href={go.to('ApprovalDetail', { approval: first.id, walk: 'approvals' })}
                anchor="in-order"
              />
            ) : null}
          </>
        }
      />
      <ActAnswer act={give} label={t('approvals.approve')} done={t('approvals.approved')} />
      <ActAnswer act={cancel} label={t('approvals.withdraw')} done={t('approvals.withdrawn')} />
      <Announce>
        {sentBack === null ? null : <Text>{t('approvals.send_back.done', { title: sentBack })}</Text>}
      </Announce>
      <Stack gap={8}>
        <Tabs
          label={t('screen.Approvals')}
          flat
          current={state}
          items={[
            ...order.map((one) => ({
              key: one,
              label: t(tabs[one]),
              href: go.to('Approvals', { state: one, product: key ?? undefined }),
              anchor: `tab-${one}`,
              count:
                summary === null ? undefined : format.number(summary[one === 'pending' ? 'waiting' : one]),
            })),
            {
              key: 'standing',
              label: t('approvals.tab.standing'),
              href: go.to('StandingApprovals', { product: key ?? undefined }),
              anchor: 'tab-standing',
              count:
                counts === null ? undefined : format.number(counts.active + counts.paused + counts.proposed),
            },
          ]}
        />
        <Row wrap gap={12} justify="spread">
          <Text size="small" tone="faint">
            {summary === null ? '' : t('approvals.window', { day: format.day(noonOf(summary.since)) })}
          </Text>
          {counts === null || counts.proposed === 0 ? null : (
            <Text size="small" tone="magenta" anchor="standing-proposed">
              {t('approvals.tab.proposed', { count: counts.proposed })}
            </Text>
          )}
        </Row>
      </Stack>
      {products.state === 'ready' && products.data.items.length > 1 ? (
        <Row wrap>
          <Segments
            label={t('approvals.filter.product')}
            value={product?.key ?? ''}
            onChange={(next) => setParams({ product: next === '' ? null : next })}
            anchor="products"
            options={[
              { value: '', label: t('approvals.filter.all') },
              ...byPlace(products.data.items).map(({ id, key: value, name, place }) => ({
                value,
                label: name,
                lead: <ProductDot color={productColor(place)} />,
                ...countOf(summary, id, product === undefined, format.number),
              })),
            ]}
          />
        </Row>
      ) : null}
      <MainAside
        aside={
          <Stack>
            <WhoMayApprove approver={approver} />
            <IfAllApproved product_id={product?.id} requests={isWaiting ? list.items : []} />
            <BoundTo />
          </Stack>
        }
      >
        <Stack gap={24}>
          <ListReading
            read={list}
            empty={
              <Stack gap={24}>
                <Empty icon="approve" anchor="nothing">
                  {product === undefined
                    ? t(empty[state])
                    : t('approvals.empty.product', { product: product.name })}
                </Empty>
                {isWaiting ? <SinceYesterday product_id={product?.id} /> : null}
              </Stack>
            }
          >
            {(items) =>
              isWaiting ? (
                <Stack gap={24}>
                  {items.map((request: Listed) => (
                    <RequestCard
                      key={request.id}
                      product={places.find(({ id }) => id === request.product_id)}
                      request={request}
                      proposed={proposed}
                      draft={drafts.items.find(({ id }) => id === request.draft_id)}
                      give={give}
                      withdraw={cancel}
                      snooze={snooze}
                      onSentBack={(one) => setSentBack(one.title)}
                    />
                  ))}
                </Stack>
              ) : (
                <Card label={t(tabs[state])} body="flush">
                  <DecidedList requests={items} label={t(tabs[state])} stop={cancel} />
                </Card>
              )
            }
          </ListReading>
          {isWaiting && last.state !== 'idle' ? (
            <Card
              title={t('approvals.last.title')}
              level={2}
              body="flush"
              anchor="last-decisions"
              actions={
                <Button
                  label={t('approvals.last.record')}
                  size="small"
                  kind="ghost"
                  iconEnd="right"
                  anchor="full-record"
                  {...go.way('AccessLog', {})}
                />
              }
            >
              {summary === null ? null : <DecidedFigures summary={summary} />}
              <ListReading read={last} empty={<Empty>{t('approvals.last.nothing')}</Empty>}>
                {(items) => <DecidedList requests={items} label={t('approvals.last.title')} stop={cancel} />}
              </ListReading>
            </Card>
          ) : null}
        </Stack>
      </MainAside>
    </Stack>
  );
}

const empty = {
  pending: 'approvals.empty.pending',
  approved: 'approvals.empty.approved',
  sent_back: 'approvals.empty.sent_back',
  expired: 'approvals.empty.expired',
} as const satisfies Record<State, string>;

/** How many wait for this product. The numbers are those of the reading, so a filter that is on leaves them out. */
function countOf(
  summary: Summary | null,
  id: string,
  isWhole: boolean,
  number: (value: number) => string,
): { count?: string } {
  if (summary === null || !isWhole) return {};
  const waiting = summary.products.find(({ product_id }) => product_id === id)?.waiting ?? 0;
  return waiting === 0 ? {} : { count: number(waiting) };
}

export default defineScreen('Approvals', {
  Component: Approvals,
  title: (t) => t('screen.Approvals'),
});
