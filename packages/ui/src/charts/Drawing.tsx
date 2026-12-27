/** Draws a list of shapes, on the web and on a phone alike. */
import { type ReactNode, useCallback, useState } from 'react';
import { type LayoutChangeEvent, View, type ViewStyle } from 'react-native';
import Svg, { Circle, G, Path, Rect, Text as SvgText, TSpan } from 'react-native-svg';
import { useAnchor } from '../anchor/index.ts';
import { BarePress, type PressProps } from '../press/Press.tsx';
import { useDirection, useTheme } from '../theme/index.ts';
import { radius, touchTarget } from '../tokens/index.ts';
import { web } from '../web.ts';
import { type Painter, usePainter } from './paint.ts';
import { grown } from './reach.ts';
import { type Look, mirror, pathData, type Shape, type Shapes } from './shapes.ts';

function lookOf(look: Look, paint: Painter['paint']) {
  return {
    fill: look.fill === undefined ? 'none' : paint(look.fill),
    ...(look.stroke === undefined ? {} : { stroke: paint(look.stroke), strokeWidth: look.width ?? 1 }),
    ...(look.dash === undefined ? {} : { strokeDasharray: look.dash.join(' ') }),
    ...(look.round ? { strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const } : {}),
    ...(look.opacity === undefined ? {} : { opacity: look.opacity }),
  };
}

function Words({ shape, painter }: { shape: Extract<Shape, { kind: 'text' }>; painter: Painter }) {
  const { paint, font } = painter;
  const { x, y, size, face = 'text', strong = false, anchor = 'start', spacing } = shape;
  const runs = typeof shape.text === 'string' ? shape.text : undefined;
  const content =
    runs ??
    (shape.text as Exclude<typeof shape.text, string>).map((run, index) => (
      <TSpan
        key={index}
        {...font(run.face ?? face, run.strong ?? strong)}
        fontSize={run.size ?? size}
        fill={paint(run.fill ?? shape.fill ?? 'ink')}
        {...(run.before === undefined ? {} : { dx: run.before })}
      >
        {run.text}
      </TSpan>
    ));
  const common = {
    x,
    y,
    ...font(face, strong),
    fontSize: size,
    textAnchor: anchor,
    ...(spacing === undefined ? {} : { letterSpacing: spacing }),
  };
  return (
    <>
      {shape.halo === undefined ? null : (
        // A phone cannot put the outline of a letter behind its fill, so the outline is a text of its own.
        <SvgText
          {...common}
          fill={paint(shape.halo)}
          stroke={paint(shape.halo)}
          strokeWidth={4}
          strokeLinejoin="round"
        >
          {typeof shape.text === 'string' ? shape.text : shape.text.map(({ text }) => text).join('')}
        </SvgText>
      )}
      <SvgText {...common} fill={paint(shape.fill ?? 'ink')}>
        {content}
      </SvgText>
    </>
  );
}

function Piece({ shape, painter }: { shape: Shape; painter: Painter }) {
  switch (shape.kind) {
    case 'path':
      return shape.steps.length === 0 ? null : (
        <Path d={pathData(shape.steps)} {...lookOf(shape, painter.paint)} />
      );
    case 'rect':
      return (
        <Rect
          x={shape.x}
          y={shape.y}
          width={Math.max(shape.w, 0)}
          height={Math.max(shape.h, 0)}
          {...(shape.r === undefined ? {} : { rx: shape.r })}
          {...lookOf(shape, painter.paint)}
        />
      );
    case 'circle':
      return <Circle cx={shape.x} cy={shape.y} r={shape.r} {...lookOf(shape, painter.paint)} />;
    case 'text':
      return <Words shape={shape} painter={painter} />;
    case 'group':
      return (
        <G {...(shape.opacity === undefined ? {} : { opacity: shape.opacity })}>
          <Pieces shapes={shape.shapes} painter={painter} />
        </G>
      );
  }
}

function Pieces({ shapes, painter }: { shapes: Shapes; painter: Painter }) {
  return shapes.map((shape, index) => <Piece key={index} shape={shape} painter={painter} />);
}

export interface DrawingProps {
  shapes: Shapes;
  width: number;
  height: number;
  /** What the drawing shows, in a sentence. Without it the drawing is for the eye alone. */
  label?: string | undefined;
  /** The size it is shown at, where that is not the size it was worked out for. */
  zoom?: number;
  /** A compass is the same in every language, and is not mirrored. */
  mirrored?: boolean;
}

/** In a language that is written from right to left the drawing is mirrored, and its words are not. */
export function Drawing({ shapes, width, height, label, zoom = 1, mirrored = true }: DrawingProps) {
  const painter = usePainter();
  const direction = useDirection();
  const drawn = mirrored && direction === 'rtl' ? mirror(shapes, width) : shapes;
  const picture = (
    <Svg
      width={width * zoom}
      height={height * zoom}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden
      pointerEvents="none"
    >
      <Pieces shapes={drawn} painter={painter} />
    </Svg>
  );
  return (
    <View
      {...(label === undefined
        ? { 'aria-hidden': true }
        : { role: 'img', 'aria-label': label, accessible: true })}
      // The words are placed by their start in the drawing's own terms, whatever the page's direction.
      {...web({ dir: 'ltr' })}
      style={{ width: width * zoom, height: height * zoom }}
    >
      {picture}
    </View>
  );
}

/** The width a drawing has. Until the page has said it, the drawing is worked out for `first`. */
export function useWidth(first: number): [number, (event: LayoutChangeEvent) => void] {
  const [width, setWidth] = useState(first);
  const onLayout = useCallback((event: LayoutChangeEvent) => {
    const measured = Math.floor(event.nativeEvent.layout.width);
    if (measured > 0) setWidth(measured);
  }, []);
  return [width, onLayout];
}

/** A place in a drawing that can be pointed at, and pressed where it does something. */
export interface Target extends Pick<PressProps, 'onPress' | 'href' | 'call'> {
  /** The test id, by which an agent's mark finds it (18a section 6). */
  anchor: string;
  /** What it is, in words. */
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  chosen?: boolean | undefined;
}

const isPressed = ({ onPress, href }: Target) => onPress !== undefined || href !== undefined;

/**
 * What can be chosen or pointed at in a drawing. What can be chosen is a real button over the drawing, so that
 * Tab reaches it and a screen reader names it, on every platform. The rest is a place for an agent's mark.
 */
export function Targets({
  targets,
  size,
  zoom = 1,
}: {
  targets: readonly Target[];
  /** Of the drawing under them, before it is brought nearer. */
  size: { readonly width: number; readonly height: number };
  zoom?: number;
}) {
  const { width } = useTheme();
  const shown = ({ x, y, w, h }: Target) => ({ x: x * zoom, y: y * zoom, w: w * zoom, h: h * zoom });
  const pressed = targets.filter(isPressed);
  const boxes = grown(pressed.map(shown), width === 'phone' ? touchTarget : forPointer, {
    w: size.width * zoom,
    h: size.height * zoom,
  });
  return targets.map((target) => {
    const box = boxes[pressed.indexOf(target)] ?? shown(target);
    const place: ViewStyle = {
      position: 'absolute',
      start: box.x,
      top: box.y,
      width: box.w,
      height: box.h,
      borderRadius: radius.control,
    };
    return isPressed(target) ? (
      <Choice key={target.anchor} target={target} place={place} />
    ) : (
      <Spot key={target.anchor} target={target} place={place} />
    );
  });
}

/** The least that a pointer needs. On a phone it is the 44 points of a finger, also in a drawing. */
const forPointer = 24;

function Choice({
  target: { anchor, label, chosen, onPress, href, call },
  place,
}: {
  target: Target;
  place: ViewStyle;
}) {
  return (
    <BarePress
      {...{ anchor, label, onPress, href, call }}
      // The mark is for the check of the gallery: two of them may meet where their things are near.
      more={{ 'aria-pressed': chosen, dataSet: { target: '' } }}
      style={() => place}
    >
      {() => null}
    </BarePress>
  );
}

function Spot({ target: { anchor, label }, place }: { target: Target; place: ViewStyle }) {
  const { ref, testID } = useAnchor({ anchor, label, kind: 'part' });
  return <View ref={ref} testID={testID} aria-hidden style={[place, { pointerEvents: 'none' }]} />;
}

/** Shown to a screen reader and to nobody else. */
export function ForReaders({ children }: { children: ReactNode }) {
  return (
    <View style={{ position: 'absolute', width: 1, height: 1, margin: -1, overflow: 'hidden' }}>
      {children}
    </View>
  );
}

export interface FramedProps {
  anchor: string | undefined;
  /** What an agent's mark points at, in words. */
  label: string;
  gap?: number;
  onLayout?: (event: LayoutChangeEvent) => void;
  children: ReactNode;
}

/** The box around a drawing with its words, which can be pointed at. */
export function Framed({ anchor, label, gap = 12, onLayout, children }: FramedProps) {
  const { ref, testID } = useAnchor({ anchor, label, kind: 'part' });
  return (
    <View ref={ref} testID={testID} style={{ gap }} {...(onLayout ? { onLayout } : {})}>
      {children}
    </View>
  );
}
