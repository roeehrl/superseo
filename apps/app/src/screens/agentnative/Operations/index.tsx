/** The operation catalog: `/settings/operations`. Chapter 18b section 4.3. */
import { ListReading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { defineScreen, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { Button, Cols, Empty, MainAside, Note, PageHead, Stack } from '@superseo/ui';
import { useEffect, useState } from 'react';
import { Counts, Parity } from './parts/counts.tsx';
import { Filter } from './parts/filter.tsx';
import { ClosedGroups, GroupMenu } from './parts/groups.tsx';
import { areasOf, countOf, csvOf, isArea, type Line } from './parts/line.ts';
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

/**
 * No event tells of a new build. The stream ends with the server that is replaced, and starts anew with the next one,
 * so then the registry is read again, and also when the person comes back to the page.
 */
function useLookForNewBuild(): void {
  const { cache, live, platform } = useEngine();
  useEffect(() => {
    const look = () => cache.refresh(['mcp.operation_list', 'mcp.operation_get']);
    let was = live.get().state;
    let wasLive = was === 'live';
    const stops = [
      live.subscribe(() => {
        const { state } = live.get();
        if (state === 'live' && was !== 'live') {
          // The first time says nothing new: the page was read while the stream was being opened.
          if (wasLive) look();
          wasLive = true;
        }
        was = state;
      }),
      platform.life.onBack(look),
    ];
    return () => {
      for (const stop of stops) stop();
    };
  }, [cache, live, platform]);
}

function Operations() {
  const { t, format } = useWords();
  const { platform } = useEngine();
  const go = useGo();
  const [{ q, group, effect, release, agents }] = useParams();
  const all = useReadPages('mcp.operation_list', { limit: 200 }, byName);
  const areAll = useEveryPage(all);
  const hasChanged = useChanged(all.items, areAll);

  useLookForNewBuild();

  const groups = all.beside?.groups ?? [];
  const total = all.beside?.total ?? 0;
  /** An area is several groups, and the server takes one: its lines are taken out of all that match the rest. */
  const area = isArea(group) ? group : null;
  const inArea = new Set(
    areasOf(groups).flatMap((one) => (one.key === area ? one.groups.map(({ name }) => name) : [])),
  );
  const filter = {
    ...(q === null ? {} : { words: q }),
    ...(group === null || area !== null ? {} : { group }),
    ...(effect === null ? {} : { effect }),
    ...(release === null ? {} : { release }),
    ...(agents === null ? {} : { agents }),
  };
  const isAsked = Object.keys(filter).length > 0;
  const isFiltered = isAsked || area !== null;
  const found = useReadPages('mcp.operation_list', isAsked ? { limit: 200, ...filter } : null, byName);
  const areFound = useEveryPage(found);

  const shown = isAsked ? found : all;
  const isWhole = isAsked ? areFound : areAll;
  const matching = area === null ? shown.items : shown.items.filter((line) => inArea.has(line.group));
  const count = area === null ? (shown.beside?.total ?? null) : isWhole ? matching.length : null;
  const noMatch = (
    <Empty icon="search" anchor="no-match">
      {t('operations.filter.none')}
    </Empty>
  );
  const save = () =>
    void platform.files.save({
      name: t('operations.save.file'),
      contentType: 'text/csv',
      text: csvOf(matching),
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
            <Button
              label={t('operations.save')}
              icon="download"
              anchor="save"
              disabled={!isWhole || matching.length === 0}
              onPress={save}
            />
            <Button
              label={t('operations.log')}
              icon="history"
              anchor="to-log"
              // Below an admin it shows the calls of their own logins.
              href={go.to('AccessLog')}
            />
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
                <Parity build={all.beside?.build} total={total} />
                <NeverLines lines={lines} />
              </Cols>
            ) : null}
            <MainAside
              side="start"
              width="narrow"
              aside={
                <>
                  <GroupMenu groups={groups} lines={lines} />
                  <NoPlainCall />
                </>
              }
            >
              <Filter groups={groups} total={total} count={isFiltered ? count : total} />
              {isFiltered ? (
                <ListReading read={shown} empty={noMatch}>
                  {() =>
                    matching.length > 0 ? (
                      <LinesByGroup lines={matching} groups={groups} />
                    ) : isWhole ? (
                      noMatch
                    ) : null
                  }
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
