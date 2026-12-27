/** Connectors: `/connectors`. Chapter 18b section 5.7. */
import { ActButton, ListReading } from '@superseo/screens/answer';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { Empty, MainAside, PageHead, Stack, Text } from '@superseo/ui';
import { useEffect } from 'react';
import { ProviderApps, Theirs } from './parts/apps.tsx';
import { DatedChanges, KeyAges } from './parts/beside.tsx';
import { CheckNote, useCheck } from './parts/check.tsx';
import type { Connector, DatedChange } from './parts/connector.ts';
import { OneConnector } from './parts/one.tsx';

const { useReadPages, useParams } = screenHooks('AdminConnectors');

/** How many answer of those that hold a key and are on, and what is near. */
function useTitle(connectors: readonly Connector[] | null, changes: readonly DatedChange[]): string {
  const { t } = useWords();
  if (connectors === null) return t('screen.AdminConnectors');
  const held = connectors.filter(({ key, is_enabled }) => key.is_set && is_enabled);
  const answering = held.filter(({ state }) => state === 'answering').length;
  const near = changes.filter(({ is_near }) => is_near).length;
  return [
    held.length === 0
      ? t('adminConnectors.title.none')
      : answering === held.length
        ? t('adminConnectors.title.all', { count: answering })
        : t('adminConnectors.title.some', { answering, all: held.length }),
    ...(near === 0 ? [] : [t('adminConnectors.title.near', { count: near })]),
  ].join(' ');
}

function AdminConnectors() {
  const { t } = useWords();
  const [params, setParams] = useParams();
  // The platform has no event for its own apps, so an act of the page is what reads them again.
  const list = useReadPages('connector.list', { limit: 200 }, { events: [] });
  const check = useCheck(list);

  const { hasMore, isReadingMore, more } = list;
  // The figures are about all of them, and there are as many as providers.
  useEffect(() => {
    if (hasMore && !isReadingMore) more();
  }, [hasMore, isReadingMore, more]);

  const isKnown = list.state === 'ready';
  const beside = list.beside;
  const changes = beside?.dated_changes ?? [];
  const title = useTitle(isKnown ? list.items : null, changes);
  const canCheck = list.items.some(({ key, is_enabled }) => key.is_set && is_enabled);

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={t('adminConnectors.eyebrow')}
        title={title}
        sub={t('adminConnectors.sub')}
        actions={
          <>
            <Text size="small" tone="faint">
              {t('adminConnectors.release')}
            </Text>
            {canCheck ? (
              <ActButton
                act={check.act}
                input={{}}
                label={t('adminConnectors.check_all')}
                icon="refresh"
                anchor="check-all"
                elsewhere
              />
            ) : null}
          </>
        }
      />
      {/* The drawer says it for the one that is open. */}
      {params.connector === null ? <CheckNote check={check} label={t('adminConnectors.check_all')} /> : null}
      <ListReading read={list} empty={<Empty icon="plug">{t('adminConnectors.apps.none')}</Empty>}>
        {(connectors) => (
          <Stack>
            <DatedChanges changes={changes} />
            <MainAside aside={<KeyAges connectors={connectors} />}>
              <Stack>
                <ProviderApps connectors={connectors} selected={params.connector} />
                <Theirs providers={beside?.without_credential ?? []} />
              </Stack>
            </MainAside>
          </Stack>
        )}
      </ListReading>
      {params.connector === null ? null : (
        <OneConnector
          key={params.connector}
          id={params.connector}
          check={check}
          onClose={() => setParams({ connector: null })}
        />
      )}
    </Stack>
  );
}

export default defineScreen('AdminConnectors', {
  Component: AdminConnectors,
  title: (t) => t('screen.AdminConnectors'),
});
