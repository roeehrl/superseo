/**
 * The keyword map: a bubble for each search query, by its average position and its impressions, as large as its
 * clicks. The first place is at the start, so what is further on is further from page one.
 */
import { useMemo } from 'react';
import { Legend } from '../charts/Legend.tsx';
import { axis, type Frame, grid, label as small, type Tick, type Tone, tones } from '../charts/layers.ts';
import { linearScale } from '../charts/scale.ts';
import type { Shape, Shapes } from '../charts/shapes.ts';
import { namesOf } from './names.ts';
import { type Choosing, Stage, type StageProps, useChoice } from './Stage.tsx';

export interface KeywordBubble {
  id: string;
  /** The words of the person who searched. They are from outside. */
  query: string;
  cluster: string;
  position: number;
  impressions: number;
  /** Null where the search engine does not say, or the number is too small to give. */
  clicks: number | null;
  /** The numbers as they read, for the table. */
  says: { position: string; impressions: string; clicks: string };
}

export interface KeywordMapProps extends Omit<StageProps, 'legend'>, Choosing {
  queries: readonly KeywordBubble[];
  clusters: readonly { id: string; label: string; tone: Tone }[];
  /** The positions that work can still move: "8 to 20 · within reach". */
  reach?: { from: number; to: number; label: string };
  axes: {
    position: readonly Tick[];
    impressions: readonly Tick[];
    positionLabel: string;
    impressionsLabel: string;
  };
  /** "position 14, 2,900 impressions, 41 clicks" as one sentence for each bubble. */
  sentence(query: KeywordBubble): string;
  heads: { query: string; cluster: string; position: string; impressions: string; clicks: string };
}

const least = 5;
const largest = 26;
const width = 760;
const height = 500;

export function keywordShapes({
  queries,
  clusters,
  reach,
  axes,
  chosen = null,
}: Pick<KeywordMapProps, 'queries' | 'clusters' | 'reach' | 'axes' | 'chosen'>) {
  const worst = Math.max(
    10,
    ...axes.position.map(({ at }) => at),
    ...queries.map(({ position }) => position),
  );
  const most = Math.max(
    1,
    ...axes.impressions.map(({ at }) => at),
    ...queries.map(({ impressions }) => impressions),
  );
  const frame: Frame = {
    left: 56,
    top: 28,
    right: width - 12,
    bottom: height - 44,
    x: linearScale([1, worst], [56, width - 40]),
    y: linearScale([0, most], [height - 44, 40]),
  };
  const clicks = Math.max(1, ...queries.map(({ clicks: count }) => count ?? 0));
  // The area is the number, so the radius is its root.
  const radius = (count: number | null) =>
    count === null ? least : Math.max(least, Math.sqrt(count / clicks) * largest);
  const tone = new Map(clusters.map((cluster) => [cluster.id, tones[cluster.tone]]));
  const bubbles = queries
    .map((query) => ({
      ...query,
      name: query.query,
      x: frame.x.at(query.position),
      y: frame.y.at(query.impressions),
      r: radius(query.clicks),
    }))
    .sort((a, b) => b.r - a.r);
  const names = namesOf(bubbles, frame, { size: 13, face: 'voice' });
  const shapes: Shape[] = [
    ...(reach === undefined
      ? []
      : ([
          {
            kind: 'rect',
            x: frame.x.at(reach.from),
            y: frame.top,
            w: frame.x.at(reach.to) - frame.x.at(reach.from),
            h: frame.bottom - frame.top,
            fill: 'watchWash',
          },
          small(reach.label, (frame.x.at(reach.from) + frame.x.at(reach.to)) / 2, frame.bottom - 8, {
            anchor: 'middle',
            fill: 'watch',
          }),
        ] as Shapes)),
    ...grid(axes.impressions)(frame),
    small(axes.impressionsLabel, 4, 14),
    ...axis(axes.position)(frame),
    small(axes.positionLabel, (frame.left + frame.right) / 2, height - 6, { anchor: 'middle' }),
    ...bubbles.map(({ id, cluster, x, y, r, clicks: count }): Shape => {
      const paint = tone.get(cluster) ?? tones.quiet;
      const on = chosen === null || chosen === id;
      return {
        kind: 'group',
        id: `node-${id}`,
        ...(on ? {} : { opacity: 0.35 }),
        shapes: [
          {
            kind: 'circle',
            x,
            y,
            r,
            fill: count === null ? 'card' : paint.wash,
            stroke: paint.mark,
            width: chosen === id ? 3 : 1.5,
            ...(count === null ? { dash: [2, 2] } : {}),
          },
        ],
      };
    }),
    ...bubbles.flatMap(({ id }): Shapes => {
      const name = names.get(id);
      if (name === undefined) return [];
      return [
        { kind: 'group', ...(chosen === null || chosen === id ? {} : { opacity: 0.35 }), shapes: [name] },
      ];
    }),
  ];
  return { shapes, bubbles, names };
}

export function KeywordMap(props: KeywordMapProps) {
  const { queries, clusters, reach, axes, sentence, heads, chosen: given, onChoose, ...stage } = props;
  const [chosen, choose] = useChoice(given, onChoose);
  const { shapes, bubbles } = useMemo(
    () => keywordShapes({ queries, clusters, axes, chosen, ...(reach ? { reach } : {}) }),
    [queries, clusters, axes, chosen, reach],
  );
  const named = new Map(clusters.map(({ id, label }) => [id, label]));
  return (
    <Stage
      {...stage}
      shapes={shapes}
      width={width}
      height={height}
      legend={<Legend entries={clusters.map(({ label, tone }) => ({ label, tone, mark: 'ring' }))} />}
      targets={bubbles.map((bubble) => ({
        anchor: `node-${bubble.id}`,
        label: sentence(bubble),
        x: bubble.x - bubble.r,
        y: bubble.y - bubble.r,
        w: bubble.r * 2,
        h: bubble.r * 2,
        chosen: bubble.id === chosen,
        onPress: () => choose(bubble.id),
      }))}
      table={{
        columns: [
          { head: heads.query },
          { head: heads.cluster },
          { head: heads.position, numeric: true },
          { head: heads.impressions, numeric: true },
          { head: heads.clicks, numeric: true },
        ],
        rows: queries.map(({ id, query, cluster, says }) => ({
          id,
          cells: [query, named.get(cluster) ?? cluster, says.position, says.impressions, says.clicks],
        })),
        outside: true,
      }}
    />
  );
}
