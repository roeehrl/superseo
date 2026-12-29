/** Connections: `/connections`. Chapter 18b section 3.1. */
import { ActAnswer, ActButton, ListReading, Reading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { runwayEvents } from '@superseo/screens/records';
import {
  Button,
  Col,
  Empty,
  MainAside,
  PageHead,
  Row,
  Segments,
  Stack,
  useAnchorRegistry,
} from '@superseo/ui';
import { ReadBudgets } from './parts/budget.tsx';
import { Catalog, catalogAnchor } from './parts/catalog.tsx';
import { CheckNote, useCheck } from './parts/check.tsx';
import { type Connection, type ConnectionKind, isNeedy, kinds, nameOf } from './parts/connection.ts';
import { Figures } from './parts/figures.tsx';
import { DatedChanges, HowKept } from './parts/fixed.tsx';
import { firstLapse, Lapses } from './parts/lapse.tsx';
import { NeedsYou } from './parts/needs.tsx';
import { OneConnection, useRemoval } from './parts/one.tsx';
import { KindTable, kindWords } from './parts/table.tsx';

const { useRead, useReadPages, useParams } = screenHooks('Connections');

/** How many are healthy, what a person has to do, and which access ends first and when. */
function useTitle(all: readonly Connection[] | null): string {
  const { t, format } = useWords();
  const health = useHealthTitle(all);
  const lapse = firstLapse(all ?? []);
  // One that renews itself ends for nobody.
  if (lapse === null || lapse.renews) return health;
  const last = t('connections.title.lapses', {
    name: nameOf(lapse.connection),
    day: format.day(lapse.at),
  });
  return `${health} ${last}`;
}

function useHealthTitle(all: readonly Connection[] | null): string {
  const { t } = useWords();
  if (all === null) return t('screen.Connections');
  if (all.length === 0) return t('connections.title.none');
  const healthy = all.filter(({ state }) => state === 'healthy').length;
  const [first, ...more] = all.filter(isNeedy);
  if (first !== undefined)
    return t('connections.title.needs', {
      healthy,
      all: all.length,
      count: 1 + more.length,
      name: first.provider_name,
    });
  return healthy === all.length
    ? t('connections.title.healthy', { count: healthy })
    : t('connections.title.off', { healthy, all: all.length });
}

function Connections() {
  const { t, format } = useWords();
  const anchors = useAnchorRegistry();
  const [params, setParams] = useParams();

  const list = useReadPages('connection.list', { limit: 200 }, { events: ['connection.*'] });
  const runway = useRead('queue.runway_get', {}, { events: runwayEvents });
  const catalog = useRead('connection.catalog', {}, { events: ['connection.*'] });
  const mailboxes = useReadPages('outreach.mailbox_list', { limit: 50 }, { events: ['mailbox.*'] });
  const check = useCheck(list);
  const removal = useRemoval();

  const all = list.items;
  const isKnown = useEveryPage(list);
  const title = useTitle(isKnown ? all : null);
  const providers = catalog.state === 'ready' ? catalog.data.providers : [];
  const providerOf = (key: string) => providers.find(({ provider }) => provider === key);

  // The one in the address, or else the one that lost its access before one that still works in part.
  const needy = all.filter(isNeedy);
  const urgent = needy.find(({ state }) => state === 'lost') ?? needy[0];
  const isOpen = params.connection !== null;

  const checks = all.flatMap(({ last_checked_at }) => last_checked_at ?? []).sort();
  const lastCheck = checks.at(-1);
  const until = runway.state === 'ready' ? runway.data.runs_alone_until : null;
  const eyebrow = [
    lastCheck === undefined
      ? t('connections.eyebrow.never')
      : t('connections.eyebrow.checked', { at: format.dateTime(lastCheck) }),
    ...(until === null ? [] : [t('connections.eyebrow.until', { day: format.day(until) })]),
  ].join(' · ');

  const products = new Map(
    runway.state === 'ready' ? runway.data.products.map(({ product_id, name }) => [product_id, name]) : [],
  );

  const kind = params.kind;
  const shown = kinds.filter((one) => kind === null || one === kind);
  const canCheck = all.some(({ state }) => state === 'healthy' || state === 'degraded' || state === 'lost');

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={isKnown && all.length > 0 ? eyebrow : undefined}
        title={title}
        sub={t('connections.sub')}
        actions={
          <>
            {canCheck ? (
              <ActButton
                act={check.act}
                input={{}}
                label={t('connections.check_all')}
                icon="refresh"
                anchor="check-all"
                elsewhere
              />
            ) : null}
            <Button
              label={t('connections.add')}
              kind="ink"
              icon="plus"
              onPress={() => anchors?.byTestId(catalogAnchor)?.focus()}
            />
          </>
        }
      />
      {isOpen ? null : <CheckNote check={check} label={t('connections.check_all')} />}
      <ActAnswer act={removal.act} label={t('connections.one.remove')} done={removal.done} />
      <ListReading read={list} empty={null}>
        {(items) => (
          <Stack gap={24}>
            <Figures connections={items} />
            {/* The drawer has the same form, and there is one repair at a time. */}
            {urgent === undefined || isOpen ? null : (
              <NeedsYou connection={urgent} provider={providerOf(urgent.provider)} />
            )}
          </Stack>
        )}
      </ListReading>
      {isKnown && all.length > 0 ? (
        <Row wrap>
          <Segments<ConnectionKind | 'all'>
            label={t('connections.column.provider')}
            value={kind ?? 'all'}
            onChange={(next) => setParams({ kind: next === 'all' ? null : next })}
            options={[
              { value: 'all', label: t('connections.kind.all'), count: format.number(all.length) },
              ...kinds.map((one) => ({
                value: one,
                label: t(kindWords[one].name),
                count: format.number(all.filter((connection) => connection.kind === one).length),
              })),
            ]}
          />
        </Row>
      ) : null}
      {isKnown && all.length > 0
        ? shown.map((one, index) => (
            <Col key={one} gap={12}>
              <KindTable
                kind={one}
                index={index + 1}
                connections={all.filter((connection) => connection.kind === one)}
                mailboxes={one === 'mail' ? mailboxes : null}
                products={products}
                removal={removal}
              />
              <ReadBudgets connections={all.filter((connection) => connection.kind === one)} />
            </Col>
          ))
        : null}
      <Reading read={catalog}>
        {(data) => (
          <Catalog
            providers={data.providers.filter(
              (one) => one.connections.length === 0 && (kind === null || one.kind === kind),
            )}
            empty={<Empty icon="plug">{t('connections.catalog.none')}</Empty>}
          />
        )}
      </Reading>
      <MainAside
        width="wide"
        aside={
          <Stack>
            <Lapses connections={all} runway={runway} />
            <DatedChanges providers={providers} />
          </Stack>
        }
      >
        <HowKept />
      </MainAside>
      {params.connection === null ? null : (
        <OneConnection
          key={params.connection}
          id={params.connection}
          providerOf={providerOf}
          check={check}
          removal={removal}
          onClose={() => setParams({ connection: null })}
        />
      )}
    </Stack>
  );
}

export default defineScreen('Connections', {
  Component: Connections,
  title: (t) => t('screen.Connections'),
});
