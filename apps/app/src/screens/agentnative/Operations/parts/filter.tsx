/** The filter of the registry. All of it is in the address. */
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { Button, Card, Col, Input, Row, Segments, Select, Stack, Text, useTheme } from '@superseo/ui';
import { useEffect, useRef, useState } from 'react';
import { areasOf, effects, type Group, releases, releaseWords } from './line.ts';

const { useParams } = screenHooks('Operations');

const any = '';
/** As long as a person rests between two words. */
const rest = 300;

/** What is typed goes into the address once the person rests, and not at each letter. */
function Search() {
  const { t } = useWords();
  const { clock } = useEngine();
  const [{ q }, setParams] = useParams();
  const [text, setText] = useState(q ?? '');
  const set = useRef(setParams);
  set.current = setParams;
  const held = useRef(q);
  // The address changed by something else, such as "Clear the filter" or the way back.
  useEffect(() => {
    if (q === held.current) return;
    held.current = q;
    setText(q ?? '');
  }, [q]);
  useEffect(() => {
    const wanted = text.trim() === '' ? null : text.trim();
    if (wanted === held.current) return;
    const typing = new AbortController();
    clock.wait(rest, typing.signal).then(
      () => {
        held.current = wanted;
        set.current({ q: wanted, operation: null });
      },
      () => {},
    );
    return () => typing.abort();
  }, [text, clock]);
  return (
    <Input
      label={t('operations.filter.search')}
      placeholder={t('operations.filter.search')}
      type="search"
      icon="search"
      value={text}
      maxLength={200}
      onChange={setText}
      anchor="search"
    />
  );
}

export function Filter({
  groups,
  count,
  total,
}: {
  groups: readonly Group[];
  /** How many lines match. Null until that is known. */
  count: number | null;
  total: number;
}) {
  const { t, format } = useWords();
  const [params, setParams] = useParams();
  const isWide = useTheme().width === 'wide';
  const { q, group, effect, release, agents } = params;
  const area = areasOf(groups).find(({ key }) => key === group);
  const isFiltered = [q, group, effect, release, agents].some((one) => one !== null);
  return (
    <Card body="tight" label={t('operations.filter.search')}>
      <Stack gap={12}>
        <Search />
        <Row wrap gap={12}>
          <Segments
            label={t('operations.filter.effect')}
            anchor="effect"
            value={effect ?? any}
            onChange={(value) => setParams({ effect: value === any ? null : value, operation: null })}
            options={[
              { value: any, label: t('operations.filter.any_effect') },
              ...effects.map((value) => ({ value, label: value })),
            ]}
          />
          <Segments
            label={t('operations.filter.release')}
            anchor="release"
            value={release ?? any}
            onChange={(value) => setParams({ release: value === any ? null : value, operation: null })}
            options={[
              { value: any, label: t('operations.filter.any_release') },
              ...releases.map((value) => ({ value, label: t(releaseWords[value]) })),
            ]}
          />
          <Segments
            label={t('operations.filter.agents')}
            anchor="agents"
            value={agents ?? any}
            onChange={(value) => setParams({ agents: value === any ? null : value, operation: null })}
            options={[
              { value: any, label: t('operations.filter.any_agents') },
              { value: 'yes', label: t('operations.filter.agents_yes') },
              { value: 'never', label: t('operations.filter.agents_never') },
            ]}
          />
          {isWide ? null : (
            // Where the menu of the groups is far under the list, the filter has them too.
            <Col gap={4}>
              <Select
                label={t('operations.filter.group')}
                closeLabel={t('operations.one.close')}
                anchor="group"
                value={group ?? any}
                onChange={(value) => setParams({ group: value === any ? null : value, operation: null })}
                options={[
                  { value: any, label: t('operations.filter.any_group') },
                  ...areasOf(groups).flatMap(({ key, name, groups: own }) => [
                    { value: key as string, label: t(name) },
                    ...own.map((one) => ({ value: one.name, label: one.name })),
                  ]),
                ]}
              />
            </Col>
          )}
        </Row>
        {isFiltered ? (
          <Row wrap gap={8}>
            {count === null ? null : (
              <Text size="small" tone="dim" anchor="shown">
                {area === undefined
                  ? t('operations.filter.shown', {
                      shown: format.number(count),
                      total: format.number(total),
                    })
                  : t('operations.filter.shown_in', {
                      shown: format.number(count),
                      total: format.number(total),
                      area: t(area.name),
                    })}
              </Text>
            )}
            <Button
              label={t('operations.filter.clear')}
              size="small"
              kind="ghost"
              icon="x"
              anchor="clear"
              onPress={() =>
                setParams({
                  q: null,
                  group: null,
                  effect: null,
                  release: null,
                  agents: null,
                  operation: null,
                })
              }
            />
          </Row>
        ) : null}
      </Stack>
    </Card>
  );
}
