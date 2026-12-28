/** A flow with places of its own, by the rules of mockups/kit/DIAGRAMS.md. For a flow from data, see `LinkMap`. */
import { useMemo } from 'react';
import type { Shape } from '../charts/shapes.ts';
import { Heading, Text } from '../text/Text.tsx';
import { type Flow, flowShapes } from './flow.ts';
import { type KindEntry, KindLegend } from './KindLegend.tsx';
import { linkPaints } from './model.ts';
import { type Choosing, Stage, type StageProps } from './Stage.tsx';

export interface FlowDiagramProps extends Omit<StageProps, 'legend'>, Choosing {
  flow: Flow;
  /** What it says, over it, and one line under that. */
  title?: string;
  sub?: string;
  /** The kinds of card that it uses, with what each means. */
  kinds?: readonly KindEntry[];
  heads: { step: string; what: string; next: string };
  /** What a press on a card opens. */
  onOpen?: ((id: string) => void) | undefined;
}

export function FlowDiagram({
  flow,
  title,
  sub,
  kinds,
  heads,
  chosen,
  onChoose,
  onOpen,
  ...stage
}: FlowDiagramProps) {
  const shapes = useMemo((): Shape[] => {
    const drawn = [...flowShapes(flow)];
    const card = flow.cards.find(({ id }) => id === chosen);
    if (card === undefined) return drawn;
    return [
      ...drawn,
      {
        kind: 'rect',
        x: card.x - 3,
        y: card.y - 3,
        w: card.w + 6,
        h: card.h + 6,
        r: 9,
        stroke: linkPaints.plain,
        width: 2,
      },
    ];
  }, [flow, chosen]);
  const press = onOpen ?? onChoose;
  const names = new Map(flow.cards.map(({ id, title: name }) => [id, name]));
  return (
    <>
      {title === undefined ? null : <Heading level={2}>{title}</Heading>}
      {sub === undefined ? null : <Text tone="dim">{sub}</Text>}
      <Stage
        {...stage}
        shapes={shapes}
        width={flow.width}
        height={flow.height}
        legend={kinds === undefined ? undefined : <KindLegend kinds={kinds} />}
        targets={flow.cards.map(({ id, title: name, text, x, y, w, h }) => ({
          anchor: `node-${id}`,
          label: text === undefined ? name : `${name}, ${text}`,
          x,
          y,
          w,
          h,
          chosen: chosen === undefined ? undefined : id === chosen,
          onPress: press === undefined ? undefined : () => press(id),
        }))}
        table={{
          columns: [{ head: heads.step }, { head: heads.what }, { head: heads.next }],
          rows: flow.cards.map(({ id, title: name, text }) => ({
            id,
            cells: [
              name,
              text ?? '',
              flow.edges
                .filter(({ from }) => from === id)
                .map(({ to, label }) => [label, names.get(to)].filter(Boolean).join(': '))
                .join(', '),
            ],
          })),
        }}
      />
    </>
  );
}
