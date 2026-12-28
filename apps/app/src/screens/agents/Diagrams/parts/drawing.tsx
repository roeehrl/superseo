/** Product plan diagram stage and chosen node details. Chapter 18b section 2.6. */
import { Reading } from '@superseo/screens/answer';
import type { OutsideTexts, Read } from '@superseo/screens/data';
import { type DataOf, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { MissingNumber, Outside } from '@superseo/screens/records';
import {
  Button,
  Card,
  Empty,
  Facts,
  Link,
  List,
  ListRow,
  Note,
  RouteChip,
  Row,
  Segments,
  Stack,
  Tag,
  Text,
  TierTag,
  useTheme,
} from '@superseo/ui';
import {
  CommunityMap,
  type CommunitySpot,
  type DiagramLink,
  type DiagramNode,
  type KeywordBubble,
  KeywordMap,
  LinkMap,
  Relationships,
} from '@superseo/ui/diagrams';
import { useState } from 'react';
import {
  clusterToneOf,
  type DiagramData,
  type DiagramKind,
  type DiagramNodeRow,
  diagramKinds,
  diagramWords,
  type ProductRow,
  planStateWords,
  routeWords,
  sourceKindWords,
  takingWords,
  tierWords,
} from './shared.ts';

const { useGo } = screenHooks('Diagrams');

function titleOfNode(
  node: DiagramNodeRow,
  outside: OutsideTexts,
  t: ReturnType<typeof useWords>['t'],
): string {
  if (node.title !== null) return node.title;
  const matched = outside.find((entry) => entry.source === node.id);
  if (matched !== undefined) return matched.text;
  return node.not_connected ? t('diagrams.not_connected') : node.id;
}

function toDiagramNode(
  node: DiagramNodeRow,
  outside: OutsideTexts,
  t: ReturnType<typeof useWords>['t'],
): DiagramNode {
  const notConnectedLabel = t('diagrams.not_connected');
  const details: string[] = [];
  if (node.not_connected) details.push(notConnectedLabel);
  if (node.too_small) details.push(t('diagrams.too_small_note'));
  if (node.detail !== null) {
    const cleanDetail = node.detail.trim();
    const isDuplicateNotConnected =
      node.not_connected && cleanDetail.toLowerCase().startsWith(notConnectedLabel.toLowerCase());
    if (cleanDetail !== '' && !isDuplicateNotConnected) {
      details.push(cleanDetail);
    }
  }
  const title = titleOfNode(node, outside, t);
  const joined = details.join(' · ');
  const detailText =
    joined.length <= 28
      ? joined
      : `${(joined.slice(0, 28).lastIndexOf(' ') > 10 ? joined.slice(0, joined.slice(0, 28).lastIndexOf(' ')) : joined.slice(0, 28)).trim()}…`;
  return {
    id: node.id,
    title,
    ...(detailText !== '' ? { detail: detailText } : {}),
    kind: node.kind,
    ...(node.column !== null ? { column: node.column } : {}),
    ...(node.route !== null ? { route: node.route } : {}),
    ...(node.state !== null ? { state: node.state } : {}),
    ...(node.too_small ? { hollow: true } : {}),
    ...(node.title === null ? { outside: true } : {}),
    ...(node.holds !== null ? { holds: node.holds } : {}),
  };
}

function toDiagramLink(link: DiagramData['links'][number]): DiagramLink {
  return {
    id: link.id,
    from: link.from,
    to: link.to,
    ...(link.label !== null ? { label: link.label } : {}),
    tone: link.tone,
    dashed: link.dashed,
  };
}

function ChosenNodePanel({
  data,
  outside,
  productKey,
  onClear,
}: {
  data: DiagramData;
  outside: OutsideTexts;
  productKey: string;
  onClear: () => void;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const chosen = data.chosen;
  if (chosen === null) return null;

  const node = data.nodes.find((n) => n.id === chosen.node_id);
  const nodeOutside = node?.title === null ? outside.find((entry) => entry.source === node.id) : undefined;
  const connectedLinks = data.links.filter(
    (link) => link.from === chosen.node_id || link.to === chosen.node_id,
  );
  const nodeById = new Map(data.nodes.map((n) => [n.id, n]));

  return (
    <Stack gap={12}>
      <Row wrap gap={8}>
        <Text weight={600}>{t('diagrams.chosen.title')}</Text>
        {node?.route !== null && node?.route !== undefined ? (
          <RouteChip route={node.route}>{t(routeWords[node.route])}</RouteChip>
        ) : null}
        {node?.text_tier !== null && node?.text_tier !== undefined ? (
          <TierTag tier={node.text_tier}>{t(tierWords[node.text_tier])}</TierTag>
        ) : null}
        {node?.not_connected ? <Tag>{t('diagrams.not_connected')}</Tag> : null}
        {node?.too_small ? <Tag>{t('diagrams.too_small_note')}</Tag> : null}
        <Button size="small" kind="ghost" label={t('diagrams.chosen.close')} onPress={onClear} />
      </Row>

      {nodeOutside !== undefined ? (
        <Outside text={nodeOutside} short />
      ) : node?.title !== null && node !== undefined ? (
        <Text weight={600} size="large">
          {node.title}
        </Text>
      ) : null}

      {chosen.what !== null ? (
        <Text size="small" tone="dim">
          {chosen.what}
        </Text>
      ) : null}

      {chosen.numbers.length > 0 ? (
        <Stack gap={8}>
          <Text weight={600} size="small">
            {t('diagrams.chosen.numbers')}
          </Text>
          <Facts
            items={chosen.numbers.map((num, idx) => ({
              key: `${num.name}-${idx}`,
              term: num.name,
              value:
                num.value === null ? (
                  <MissingNumber
                    gone={{
                      gap: node?.not_connected ? 'not_connected' : 'not_reported',
                      why:
                        num.why ??
                        (node?.not_connected ? t('diagrams.not_connected') : t('diagrams.too_small_note')),
                    }}
                  />
                ) : (
                  <Stack gap={4}>
                    <Text size="small" face="mono">
                      {`${format.number(num.value)}${num.unit ? ` ${num.unit}` : ''}`}
                    </Text>
                    <Text size="small" tone="faint">
                      {num.as_of !== null
                        ? t('diagrams.chosen.number_source', {
                            source: num.source,
                            date: format.day(num.as_of),
                          })
                        : t('diagrams.chosen.number_source_plain', { source: num.source })}
                    </Text>
                    {num.metric !== null ? (
                      <Link href={go.to('NumberLineage', { metric: num.metric, product: productKey })}>
                        {t('diagrams.chosen.open_lineage')}
                      </Link>
                    ) : null}
                  </Stack>
                ),
            }))}
          />
        </Stack>
      ) : null}

      {chosen.plan_items.length > 0 ? (
        <Stack gap={4}>
          <Text weight={600} size="small">
            {t('diagrams.chosen.plan_items')}
          </Text>
          <List label={t('diagrams.chosen.plan_items')}>
            {chosen.plan_items.map((item) => (
              <ListRow
                key={item.id}
                title={item.title}
                href={go.to('ProductPlan', { product: productKey, item: item.id })}
                trail={
                  <Tag>
                    {item.state in planStateWords
                      ? t(planStateWords[item.state as keyof typeof planStateWords])
                      : item.state}
                  </Tag>
                }
              />
            ))}
          </List>
        </Stack>
      ) : null}

      {chosen.sources.length > 0 ? (
        <Stack gap={4}>
          <Text weight={600} size="small">
            {t('diagrams.chosen.sources')}
          </Text>
          <List label={t('diagrams.chosen.sources')}>
            {chosen.sources.map((src) => (
              <ListRow
                key={`${src.kind}-${src.id}`}
                title={src.name}
                {...(src.url !== null ? { href: src.url } : {})}
                trail={
                  <Tag>
                    {src.kind in sourceKindWords
                      ? t(sourceKindWords[src.kind as keyof typeof sourceKindWords])
                      : src.kind}
                  </Tag>
                }
              />
            ))}
          </List>
        </Stack>
      ) : null}

      <Stack gap={4}>
        <Text weight={600} size="small">
          {t('diagrams.chosen.links')}
        </Text>
        {connectedLinks.length === 0 ? (
          <Text size="small" tone="faint">
            {t('diagrams.chosen.links.empty')}
          </Text>
        ) : (
          <List label={t('diagrams.chosen.links')}>
            {connectedLinks.map((link) => {
              const isOut = link.from === chosen.node_id;
              const other = nodeById.get(isOut ? link.to : link.from);
              const otherOutside =
                other?.title === null ? outside.find((entry) => entry.source === other.id) : undefined;
              const otherName =
                other !== undefined ? titleOfNode(other, outside, t) : isOut ? link.to : link.from;
              return (
                <ListRow
                  key={link.id}
                  anchor={`link-${link.id}`}
                  title={
                    otherOutside !== undefined
                      ? isOut
                        ? t('diagrams.chosen.link.out', { target: '' }).trim()
                        : t('diagrams.chosen.link.in', { source: '' }).trim()
                      : isOut
                        ? t('diagrams.chosen.link.out', { target: otherName })
                        : t('diagrams.chosen.link.in', { source: otherName })
                  }
                  meta={
                    otherOutside !== undefined || link.label !== null ? (
                      <Stack gap={4}>
                        {otherOutside !== undefined ? <Outside text={otherOutside} short /> : null}
                        {link.label !== null ? (
                          <Text size="small" tone="faint">
                            {link.label}
                          </Text>
                        ) : null}
                      </Stack>
                    ) : undefined
                  }
                />
              );
            })}
          </List>
        )}
      </Stack>

      <Row wrap gap={8}>
        <Button
          size="small"
          kind="ghost"
          label={t('diagrams.chosen.open_plan')}
          href={go.to('ProductPlan', { product: productKey })}
        />
        <Button
          size="small"
          kind="ghost"
          label={t('diagrams.chosen.open_sources')}
          href={go.to('AnswerSources', { product: productKey })}
        />
        <Button
          size="small"
          kind="ghost"
          label={t('diagrams.chosen.open_search')}
          href={go.to('ProductSearch', { product: productKey })}
        />
        <Button
          size="small"
          kind="ghost"
          label={t('diagrams.chosen.open_communities')}
          href={go.to('ProductCommunities', { product: productKey })}
        />
      </Row>
    </Stack>
  );
}

export function DiagramCard({
  product,
  diagramKind,
  chosenNodeId,
  zoom,
  onZoomChange,
  diagramRead,
  onKindChange,
  onNodeSelect,
}: {
  product: ProductRow;
  diagramKind: DiagramKind;
  chosenNodeId: string | null;
  zoom?: number | undefined;
  onZoomChange?: ((next: number) => void) | undefined;
  diagramRead: Read<DataOf<'main', 'product.diagram_get'>>;
  onKindChange: (next: DiagramKind) => void;
  onNodeSelect: (id: string | null) => void;
}) {
  const { t, format } = useWords();
  const { platform } = useEngine();
  const { width } = useTheme();
  const go = useGo();
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const stageWords = {
    nearer: t('diagrams.stage.nearer'),
    further: t('diagrams.stage.further'),
    whole: t('diagrams.stage.whole'),
    save: t('diagrams.stage.save'),
  };

  const handleSave = (picture: string) => {
    const name = `${product.key}-${diagramKind}.svg`;
    setSavedNotice(null);
    setSaveError(null);
    void platform.files.save({ name, contentType: 'image/svg+xml', text: picture }).then(
      () => {
        setSavedNotice(t('diagrams.stage.saved', { name }));
      },
      () => {
        setSaveError(t('diagrams.stage.save_failed', { name }));
      },
    );
  };

  return (
    <Card
      level={2}
      actions={
        <Segments<DiagramKind>
          label={t('diagrams.picker.diagram')}
          value={diagramKind}
          onChange={onKindChange}
          options={diagramKinds.map((kind) => ({ value: kind, label: t(diagramWords[kind]) }))}
          anchor="diagram-picker"
        />
      }
      anchor="diagram-card"
    >
      <Stack gap={16}>
        {savedNotice !== null ? <Note state="fair" title={savedNotice} /> : null}
        {saveError !== null ? <Note state="foul" title={saveError} /> : null}
        <Reading read={diagramRead}>
          {(data) => {
            const outside = diagramRead.outside;
            const stageLabel = t('diagrams.stage.label', {
              diagram: t(diagramWords[diagramKind]),
              product: product.name,
              nodes: data.nodes.length,
              links: data.links.length,
            });
            const sourceFrom =
              data.week !== null
                ? t('diagrams.stage.source_week', { from: format.day(data.week.from) })
                : data.window !== null
                  ? t('diagrams.stage.source_window', {
                      from: format.day(data.window.from),
                      to: format.day(data.window.to),
                    })
                  : t('diagrams.stage.source', { product: product.name });

            const mappedNodes = data.nodes.map((node) => toDiagramNode(node, outside, t));
            const mappedLinks = data.links.map(toDiagramLink);
            const columns = data.columns.map((col) => ({
              id: col.id,
              title: `${col.name} · ${col.nodes}`,
            }));
            const form = width === 'phone' ? 'words' : 'drawing';

            return (
              <Stack gap={16}>
                {!data.has_plan ? (
                  <Note
                    state="watch"
                    title={t('diagrams.no_plan.title')}
                    actions={
                      <Button
                        size="small"
                        label={t('diagrams.no_plan.action')}
                        href={go.to('ProductPlan', { product: product.key })}
                      />
                    }
                  >
                    <Text size="small">{t('diagrams.no_plan.body')}</Text>
                  </Note>
                ) : null}

                {data.missing.length > 0 ? (
                  <Note state="plain" title={t('diagrams.missing.title')}>
                    <Stack gap={4}>
                      {data.missing.map((item, idx) => (
                        <Text key={`${item.part}-${idx}`} size="small">
                          {`${item.part}: ${item.why}`}
                        </Text>
                      ))}
                    </Stack>
                  </Note>
                ) : null}

                {data.nodes.length === 0 ? (
                  <Empty>{t('diagrams.empty.drawing')}</Empty>
                ) : diagramKind === 'keywords' ? (
                  (() => {
                    const kwNodes = data.nodes.filter((n) => n.keyword !== null);
                    const queries: KeywordBubble[] = kwNodes.map((n) => {
                      const kw = n.keyword as NonNullable<DiagramNodeRow['keyword']>;
                      const label = titleOfNode(n, outside, t);
                      const clicksVal = n.too_small ? null : kw.clicks;
                      return {
                        id: n.id,
                        query: label,
                        cluster: kw.cluster,
                        position: kw.position,
                        impressions: kw.impressions,
                        clicks: clicksVal,
                        says: {
                          position: format.number(kw.position, { maximumFractionDigits: 1 }),
                          impressions: format.number(kw.impressions),
                          clicks:
                            clicksVal === null ? t('diagrams.keywords.too_small') : format.number(clicksVal),
                        },
                      };
                    });
                    const clusters = data.clusters.map((cluster, idx) => ({
                      id: cluster.id,
                      label: cluster.name,
                      tone: clusterToneOf(idx),
                    }));
                    const maxPos = Math.max(25, ...queries.map((q) => Math.ceil(q.position / 5) * 5));
                    const maxImp = Math.max(100, ...queries.map((q) => q.impressions));
                    const posTicks = [1, 5, 10, 15, 20, 25, maxPos]
                      .filter((v, i, arr) => v <= maxPos && arr.indexOf(v) === i)
                      .map((at) => ({ at, label: format.number(at) }));
                    const impTicks = [0, Math.round(maxImp / 2), maxImp].map((at) => ({
                      at,
                      label: format.number(at),
                    }));
                    return (
                      <KeywordMap
                        label={stageLabel}
                        queries={queries}
                        clusters={clusters}
                        reach={{ from: 8, to: 20, label: t('diagrams.keywords.reach') }}
                        axes={{
                          position: posTicks,
                          impressions: impTicks,
                          positionLabel: t('diagrams.keywords.axis_position'),
                          impressionsLabel: t('diagrams.keywords.axis_impressions'),
                        }}
                        sentence={(q) =>
                          t('diagrams.keywords.sentence', {
                            query: q.query,
                            position: q.says.position,
                            impressions: q.says.impressions,
                            clicks: q.says.clicks,
                          })
                        }
                        heads={{
                          query: t('diagrams.stage.heads.query'),
                          cluster: t('diagrams.stage.heads.cluster'),
                          position: t('diagrams.stage.heads.position'),
                          impressions: t('diagrams.stage.heads.impressions'),
                          clicks: t('diagrams.stage.heads.clicks'),
                        }}
                        chosen={chosenNodeId}
                        onChoose={onNodeSelect}
                        zoom={zoom}
                        onZoomChange={onZoomChange}
                        words={stageWords}
                        onSave={handleSave}
                        survey={{ from: [{ source: sourceFrom }] }}
                        form={form}
                      />
                    );
                  })()
                ) : diagramKind === 'communities' ? (
                  (() => {
                    const places: CommunitySpot[] = data.nodes
                      .filter((n) => n.community !== null)
                      .map((n) => {
                        const comm = n.community as NonNullable<DiagramNodeRow['community']>;
                        return {
                          id: n.id,
                          name: titleOfNode(n, outside, t),
                          fit: comm.fit,
                          openness: comm.openness,
                          kind: comm.taking,
                          detail: t(takingWords[comm.taking]),
                        };
                      });
                    return (
                      <CommunityMap
                        label={stageLabel}
                        places={places}
                        corners={{
                          topStart: t('diagrams.communities.corner.top_start'),
                          topEnd: t('diagrams.communities.corner.top_end'),
                          bottomStart: t('diagrams.communities.corner.bottom_start'),
                          bottomEnd: t('diagrams.communities.corner.bottom_end'),
                        }}
                        axes={{
                          fit: t('diagrams.communities.axis_fit'),
                          openness: t('diagrams.communities.axis_openness'),
                        }}
                        legend={[
                          { label: t('diagrams.communities.legend.part'), tone: 'ink', mark: 'dot' },
                          { label: t('diagrams.communities.legend.none'), tone: 'quiet', mark: 'ring' },
                          { label: t('diagrams.communities.legend.ours'), tone: 'ours', mark: 'dot' },
                        ]}
                        heads={{
                          place: t('diagrams.stage.heads.place'),
                          what: t('diagrams.stage.heads.place_what'),
                        }}
                        chosen={chosenNodeId}
                        onChoose={onNodeSelect}
                        zoom={zoom}
                        onZoomChange={onZoomChange}
                        words={stageWords}
                        onSave={handleSave}
                        survey={{ from: [{ source: sourceFrom }] }}
                        form={form}
                      />
                    );
                  })()
                ) : diagramKind === 'relationships' ? (
                  <Relationships
                    label={stageLabel}
                    centre={
                      chosenNodeId !== null && data.nodes.some((n) => n.id === chosenNodeId)
                        ? chosenNodeId
                        : (data.nodes[0]?.id ?? product.id)
                    }
                    nodes={mappedNodes}
                    links={mappedLinks}
                    heads={{
                      node: t('diagrams.stage.heads.node'),
                      what: t('diagrams.stage.heads.what'),
                      joined: t('diagrams.stage.heads.joined'),
                    }}
                    chosen={chosenNodeId}
                    onChoose={onNodeSelect}
                    zoom={zoom}
                    onZoomChange={onZoomChange}
                    words={stageWords}
                    onSave={handleSave}
                    survey={{ from: [{ source: sourceFrom }] }}
                    form={form}
                  />
                ) : (
                  <LinkMap
                    label={stageLabel}
                    nodes={mappedNodes}
                    links={mappedLinks}
                    {...(columns.length > 0 ? { columns } : {})}
                    lines={diagramKind === 'strategy' ? 'curved' : 'bent'}
                    grouping={{
                      most: 10,
                      title: (col, count) => t('diagrams.stage.group_more', { count, column: col }),
                    }}
                    heads={{
                      node: t('diagrams.stage.heads.node'),
                      what: t('diagrams.stage.heads.what'),
                      leads: t('diagrams.stage.heads.leads'),
                    }}
                    chosen={chosenNodeId}
                    onChoose={onNodeSelect}
                    zoom={zoom}
                    onZoomChange={onZoomChange}
                    words={stageWords}
                    onSave={handleSave}
                    survey={{ from: [{ source: sourceFrom }] }}
                    form={form}
                  />
                )}

                <ChosenNodePanel
                  data={data}
                  outside={outside}
                  productKey={product.key}
                  onClear={() => onNodeSelect(null)}
                />
              </Stack>
            );
          }}
        </Reading>
      </Stack>
    </Card>
  );
}
