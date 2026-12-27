import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import type { Box } from '../anchor/registry.ts';
import { Hidden } from '../text/Hidden.tsx';
import { BareText } from '../text/Text.tsx';
import { useTheme } from '../theme/ThemeProvider.tsx';
import { useProgress } from '../theme/useProgress.ts';
import { web } from '../web.ts';
import {
  arrowOf,
  circleOf,
  type Drawn,
  middleOf,
  noteAside,
  noteBeside,
  noteWidth,
  outlineOf,
  type Point,
  pointRadius,
  strokeOf,
  underlineOf,
} from './shapes.ts';

export type MarkColour = 'agent' | 'blue' | 'green' | 'purple' | 'grey';

interface MarkFields {
  readonly key: string;
  /** None of them is magenta, which means that a person must act. */
  readonly colour?: MarkColour | undefined;
  /** Of the agent, drawn as plain text. */
  readonly text?: string | undefined;
  /** The mark in words, for whoever does not see it: "Step 2, at Send for approval". */
  readonly said: string;
}

/** A mark of the contract (`gui.show`) whose anchors were found: boxes in points of the layer. */
export type ShownMark =
  | (MarkFields & {
      readonly shape: 'pointer' | 'outline' | 'circle' | 'highlight' | 'underline' | 'note';
      readonly box: Box;
    })
  | (MarkFields & { readonly shape: 'step'; readonly box: Box; readonly number: number })
  | (MarkFields & { readonly shape: 'arrow'; readonly from: Box; readonly to: Box })
  | (MarkFields & { readonly shape: 'stroke'; readonly points: readonly Point[] });

export const markShapes = [
  'pointer',
  'outline',
  'circle',
  'highlight',
  'underline',
  'arrow',
  'note',
  'step',
  'stroke',
] as const satisfies readonly ShownMark['shape'][];

export interface MarksProps {
  marks: readonly ShownMark[];
  /** The size of the page that they are drawn over. */
  width: number;
  height: number;
  /** What the list of them is called, for a screen reader: "Shown by Dana's coding agent". */
  label: string;
}

/**
 * Everything an agent draws on a page. Nothing in it can be pressed, focused or typed in, so it can never stand
 * between a person and the page (18b section 4.6). It lies over the page and under every dialog.
 */
export function Marks({ marks, width, height, label }: MarksProps) {
  if (marks.length === 0) return null;
  return (
    <View
      style={[StyleSheet.absoluteFill, { pointerEvents: 'none', overflow: 'hidden', direction: 'ltr' }]}
      {...web({ dir: 'ltr' })}
    >
      <View aria-hidden style={StyleSheet.absoluteFill}>
        {marks.map((mark) => (
          <Mark key={mark.key} mark={mark} width={width} height={height} />
        ))}
      </View>
      <View role="list" aria-label={label}>
        {marks.map(({ key, said, text }) => (
          <View key={key} role="listitem">
            <Hidden>{text === undefined || text === '' ? said : `${said}: ${text}`}</Hidden>
          </View>
        ))}
      </View>
    </View>
  );
}

function useMarkColours(colour: MarkColour = 'agent') {
  const { colors } = useTheme();
  const line = {
    agent: colors.sea,
    blue: colors.markBlue,
    green: colors.markGreen,
    purple: colors.markPurple,
    grey: colors.markGrey,
  }[colour];
  return { line, ink: colour === 'agent' ? colors.onSea : colors.onMark, halo: colors.card };
}

/** Where the words of a mark belong. */
function placeOf(mark: ShownMark): Box {
  if (mark.shape === 'arrow') return mark.to;
  if (mark.shape !== 'stroke') return mark.box;
  const last = mark.points.at(-1) ?? { x: 0, y: 0 };
  return { x: last.x, y: last.y, width: 0, height: 0 };
}

function Mark({ mark, width, height }: { mark: ShownMark; width: number; height: number }) {
  const { motion, shadow } = useTheme();
  const part = useProgress(motion.draw);
  const colours = useMarkColours(mark.colour);
  const { line, halo } = colours;
  const place = placeOf(mark);
  const words = mark.text === undefined || mark.text === '' ? null : mark.text;
  const drawing = drawingOf(mark, part, line, halo);
  // Words that hang on a number or a circle keep clear of it.
  const clear = mark.shape === 'step' || mark.shape === 'circle' ? 8 : 0;
  const page = { width, height };
  const beside =
    mark.shape === 'pointer'
      ? noteAside(middleOf(place), page)
      : noteBeside({ ...place, y: place.y - clear, height: place.height + 2 * clear }, page);
  // Beside a pointer there may be less room than its words would like.
  const room = beside.right === undefined ? width - (beside.x ?? 0) - 8 : width - beside.right - 8;
  return (
    <>
      {drawing === null ? null : (
        <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
          {drawing}
        </Svg>
      )}
      {mark.shape === 'step' ? (
        <StepNumber at={place} number={mark.number} colours={colours} shown={part} />
      ) : null}
      {words === null ? null : (
        <View
          style={{
            position: 'absolute',
            ...(beside.right === undefined ? { start: beside.x } : { end: beside.right }),
            ...(beside.top === undefined ? { bottom: beside.bottom } : { top: beside.top }),
            maxWidth: Math.min(noteWidth, room),
            paddingVertical: 6,
            paddingHorizontal: 12,
            borderRadius: 6,
            backgroundColor: line,
            borderWidth: 1,
            borderColor: halo,
            boxShadow: shadow.note,
            opacity: part,
          }}
        >
          <BareText size="control" style={{ color: colours.ink }} more={{ dir: 'auto' }}>
            {words}
          </BareText>
        </View>
      )}
    </>
  );
}

interface Colours {
  readonly line: string;
  readonly ink: string;
  readonly halo: string;
}

function StepNumber({
  at,
  number,
  colours,
  shown,
}: {
  at: Box;
  number: number;
  colours: Colours;
  shown: number;
}) {
  return (
    <View
      style={{
        position: 'absolute',
        // On the corner of the thing, and never off the page.
        start: Math.max(2, at.x - 12),
        top: Math.max(2, at.y - 12),
        minWidth: 24,
        height: 24,
        paddingHorizontal: 4,
        borderRadius: 12,
        borderWidth: 1.5,
        borderColor: colours.halo,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colours.line,
        opacity: shown,
      }}
    >
      <BareText size="tiny" face="mono" weight={500} style={{ color: colours.ink }}>
        {String(number)}
      </BareText>
    </View>
  );
}

function drawingOf(mark: ShownMark, part: number, line: string, halo: string): ReactNode {
  switch (mark.shape) {
    case 'outline':
      return <Strip drawn={outlineOf(mark.box)} part={part} line={line} halo={halo} />;
    case 'circle':
      return <Strip drawn={circleOf(mark.box)} part={part} line={line} halo={halo} />;
    case 'underline':
      return <Strip drawn={underlineOf(mark.box)} part={part} line={line} halo={halo} wide={3} />;
    case 'stroke':
      return <Strip drawn={strokeOf(mark.points)} part={part} line={line} halo={halo} wide={3} />;
    case 'arrow': {
      const { head, ...drawn } = arrowOf(mark.from, mark.to);
      return (
        <>
          <Strip drawn={drawn} part={part} line={line} halo={halo} />
          {part < 1 ? null : <Strip drawn={{ path: head, length: 22 }} part={1} line={line} halo={halo} />}
        </>
      );
    }
    case 'highlight': {
      const { x, y, width, height } = mark.box;
      return (
        <Rect
          x={x - 3}
          y={y - 1}
          width={(width + 6) * part}
          height={height + 2}
          rx={3}
          fill={line}
          fillOpacity={0.2}
        />
      );
    }
    case 'pointer': {
      const { x, y } = middleOf(mark.box);
      // The stroke lies half on the point, and the ring is seen whole outside it.
      return (
        <Circle cx={x} cy={y} r={pointRadius + 1} fill={line} stroke={halo} strokeWidth={2} opacity={part} />
      );
    }
    case 'note':
    case 'step':
      return null;
  }
}

/** A line with a paler one round it, so that it is seen on every ground. It is drawn from its beginning. */
function Strip({
  drawn,
  part,
  line,
  halo,
  wide = 2,
}: {
  drawn: Drawn;
  part: number;
  line: string;
  halo: string;
  wide?: number;
}) {
  const long = drawn.length + 1;
  const dash = part < 1 ? { strokeDasharray: `${long} ${long}`, strokeDashoffset: long * (1 - part) } : {};
  const shared = {
    d: drawn.path,
    fill: 'none',
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    ...dash,
  } as const;
  return (
    <>
      <Path {...shared} stroke={halo} strokeWidth={wide + 3} strokeOpacity={0.8} />
      <Path {...shared} stroke={line} strokeWidth={wide} />
    </>
  );
}
