/** The operation catalog: `/settings/operations`. Chapter 18b section 4.3. */
import { ListReading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { defineScreen, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { Button, Cols, Empty, MainAside, Note, PageHead, Stack } from '@superseo/ui';
import { useState } from 'react';
import { Counts, TheRule } from './parts/counts.tsx';
import { Filter } from './parts/filter.tsx';
import { ClosedGroups, GroupMenu } from './parts/groups.tsx';
import { countOf, csvOf, type Line } from './parts/line.ts';
import { LinesByGroup } from './parts/lines.tsx';
import { NeverLines, NoPlainCall } from './parts/never.tsx';
import { OneOperation } from './parts/one.tsx';

const { useReadPages, useParams, useGo } = screenHooks('Operations');

const byName = { events: [], idOf: ({ name }: { name: string }) => name };

/**
 * Whether a later reading of the whole registry had other lines than the first one here. The registry is part of a
 * build, so that is a new build, and the lines on the page are its own by then.
 */
function useChanged(lines: readonly Line[], areAll: boolean): boolean {
  const now = areAll ? JSON.stringify(lines) : null;
  const [first, setFirst] = useState<string | null>(null);
  if (first === null && now !== null) setFirst(now);
  return first !== null && now !== null && now !== first;
}

function Operations() {
  const { t, format } = useWords();
  const { platform } = useEngine();
  const go = useGo();
  const [{ q, group, effect, release, agents }] = useParams();
  const all = useReadPages('mcp.operation_list', { limit: 200 }, byName);
  const areAll = useEveryPage(all);
  const hasChanged = useChanged(all.items, areAll);

  const filter = {
    ...(q === null ? {} : { words: q }),
    ...(group === null ? {} : { group }),
    ...(effect === null ? {} : { effect }),
    ...(release === null ? {} : { release }),
    ...(agents === null ? {} : { agents }),
  };
  const isFiltered = Object.keys(filter).length > 0;
  const found = useReadPages('mcp.operation_list', isFiltered ? { limit: 200, ...filter } : null, byName);
  useEveryPage(found);

  const shown = isFiltered ? found : all;
  const groups = all.beside?.groups ?? [];
  const total = all.beside?.total ?? 0;
  const save = () =>
    void platform.files.save({
      name: t('operations.save.file'),
      contentType: 'text/csv',
      link: `data:text/csv;charset=utf-8,${encodeURIComponent(csvOf(shown.items))}`,
    });

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={t('operations.eyebrow')}
        title={
          areAll
            ? t('operations.title', {
                total: format.number(total),
                open: format.number(countOf(all.items, (line) => line.agents === 'yes')),
              })
            : t('screen.Operations')
        }
        sub={t('operations.sub')}
        actions={
          <>
            {/* A phone app downloads a file from an address, and this one is made in the page. */}
            {platform.origin === null ? null : (
              <Button
                label={t('operations.save')}
                icon="download"
                anchor="save"
                disabled={shown.state !== 'ready' || shown.hasMore || shown.items.length === 0}
                onPress={save}
              />
            )}
            <Button label={t('operations.log')} icon="history" anchor="to-log" {...go.way('AccessLog')} />
          </>
        }
      />
      {hasChanged ? <Note state="watch" title={t('operations.changed')} told anchor="changed" /> : null}
      <ListReading read={all} empty={<Empty>{t('operations.groups.none')}</Empty>}>
        {(lines) => (
          <Stack gap={24}>
            {areAll ? (
              <Cols min={280}>
                <Counts lines={lines} />
                <TheRule />
                <NeverLines lines={lines} />
              </Cols>
            ) : null}
            <MainAside
              width="narrow"
              aside={
                <>
                  <GroupMenu groups={groups} lines={lines} />
                  <NoPlainCall />
                </>
              }
            >
              <Filter
                groups={groups}
                total={total}
                count={isFiltered ? (found.beside?.total ?? null) : total}
              />
              {isFiltered ? (
                <ListReading
                  read={found}
                  empty={
                    <Empty icon="search" anchor="no-match">
                      {t('operations.filter.none')}
                    </Empty>
                  }
                >
                  {(matching) => <LinesByGroup lines={matching} groups={groups} />}
                </ListReading>
              ) : (
                <ClosedGroups groups={groups} />
              )}
            </MainAside>
          </Stack>
        )}
      </ListReading>
      <OneOperation />
    </Stack>
  );
}

export default defineScreen('Operations', {
  Component: Operations,
  title: (t) => t('screen.Operations'),
});
