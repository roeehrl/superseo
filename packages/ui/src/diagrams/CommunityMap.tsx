/**
 * The community map: each place by how well it fits the product and by how open it is to somebody who takes part.
 * What the platform does there is a filled point, a ring, or our own mark. The corners say what they mean.
 */
import { useMemo } from 'react';
import { Legend, type LegendEntry } from '../charts/Legend.tsx';
import { label as small } from '../charts/layers.ts';
import { linearScale } from '../charts/scale.ts';
import { line, type Shape, type Shapes } from '../charts/shapes.ts';
import { namesOf } from './names.ts';
import { type Choosing, Stage, type StageProps, useChoice } from './Stage.tsx';

export interface CommunitySpot {
  id: string;
  name: string;
  /** From 0 to 1, by the rule of the engine. Null where nobody has looked: the place is in the table only. */
  fit: number | null;
  openness: number | null;
  /** `part`: we take part. `none`: we do not. `ours`: our own place. */
  kind: 'part' | 'none' | 'ours';
  detail: string;
}

export interface CommunityMapProps extends Omit<StageProps, 'legend'>, Choosing {
  places: readonly CommunitySpot[];
  /** The names of the corners, and of the two sides. */
  corners: { topStart: string; topEnd: string; bottomStart: string; bottomEnd: string };
  axes: { fit: string; openness: string };
  legend: readonly LegendEntry[];
  heads: { place: string; what: string };
}

const width = 720;
const height = 460;
const frame = { left: 28, top: 8, right: width - 8, bottom: height - 28 };

export function communityShapes({
  places,
  corners,
  axes,
  chosen = null,
}: Pick<CommunityMapProps, 'places' | 'corners' | 'axes' | 'chosen'>) {
  const x = linearScale([0, 1], [frame.left + 24, frame.right - 24]);
  const y = linearScale([0, 1], [frame.bottom - 34, frame.top + 34]);
  const [cx, cy] = [(frame.left + frame.right) / 2, (frame.top + frame.bottom) / 2];
  const spots = places.flatMap((place) =>
    place.fit === null || place.openness === null
      ? []
      : [{ ...place, x: x.at(place.openness), y: y.at(place.fit), r: place.kind === 'ours' ? 9 : 6 }],
  );
  const names = namesOf(spots, frame, { size: 12, strong: true }, 170);
  const corner = (text: string, end: boolean, bottom: boolean) =>
    small(text, end ? frame.right - 10 : frame.left + 10, bottom ? frame.bottom - 10 : frame.top + 18, {
      anchor: end ? 'end' : 'start',
    });
  const shapes: Shape[] = [
    { kind: 'rect', x: cx, y: frame.top, w: frame.right - cx, h: cy - frame.top, fill: 'land' },
    {
      kind: 'rect',
      x: frame.left,
      y: frame.top,
      w: frame.right - frame.left,
      h: frame.bottom - frame.top,
      stroke: 'line2',
      width: 1,
    },
    line(
      [
        [cx, frame.top],
        [cx, frame.bottom],
      ],
      { stroke: 'line2', width: 1 },
    ),
    line(
      [
        [frame.left, cy],
        [frame.right, cy],
      ],
      { stroke: 'line2', width: 1 },
    ),
    corner(corners.topStart, false, false),
    corner(corners.topEnd, true, false),
    corner(corners.bottomStart, false, true),
    corner(corners.bottomEnd, true, true),
    small(axes.openness, frame.right, height - 8, { anchor: 'end' }),
    small(axes.fit, frame.left, height - 8),
    ...spots.map(({ id, kind, x: px, y: py }): Shape => {
      const name = names.get(id);
      const mark: Shapes =
        kind === 'ours'
          ? [
              { kind: 'circle', x: px, y: py, r: 9, fill: 'magentaWash' },
              { kind: 'circle', x: px, y: py, r: 5, fill: 'magenta' },
            ]
          : [
              {
                kind: 'circle',
                x: px,
                y: py,
                r: 5,
                fill: kind === 'part' ? 'ink' : 'card',
                stroke: 'ink',
                width: 1.5,
              },
            ];
      return {
        kind: 'group',
        id: `node-${id}`,
        ...(chosen === null || chosen === id ? {} : { opacity: 0.35 }),
        shapes: [
          ...(chosen === id
            ? [{ kind: 'circle', x: px, y: py, r: 11, stroke: 'ink', width: 2 } as const]
            : []),
          ...mark,
          ...(name === undefined ? [] : [name]),
        ],
      };
    }),
  ];
  return { shapes, spots, names };
}

export function CommunityMap(props: CommunityMapProps) {
  const { places, corners, axes, legend, heads, chosen: given, onChoose, ...stage } = props;
  const [chosen, choose] = useChoice(given, onChoose);
  const { shapes, spots } = useMemo(
    () => communityShapes({ places, corners, axes, chosen }),
    [places, corners, axes, chosen],
  );
  return (
    <Stage
      {...stage}
      shapes={shapes}
      width={width}
      height={height}
      legend={<Legend entries={legend} />}
      targets={spots.map(({ id, name, detail, x, y, r }) => ({
        anchor: `node-${id}`,
        label: `${name}, ${detail}`,
        x: x - r,
        y: y - r,
        w: r * 2,
        h: r * 2,
        chosen: id === chosen,
        onPress: () => choose(id),
      }))}
      table={{
        columns: [{ head: heads.place }, { head: heads.what }],
        rows: places.map(({ id, name, detail }) => ({ id, cells: [name, detail] })),
      }}
    />
  );
}
