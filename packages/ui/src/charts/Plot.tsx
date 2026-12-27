/** The frame that layers are drawn in. `Chart` is made of it, and so is a drawing with a form of its own. */
import { type ReactNode, useMemo } from 'react';
import { Drawing, Framed, useWidth } from './Drawing.tsx';
import type { Frame, Layer } from './layers.ts';
import { linearScale, logScale } from './scale.ts';

export interface Extent {
  domain: readonly [number, number];
  log?: boolean | undefined;
}

export interface Margins {
  start: number;
  end: number;
  top: number;
  bottom: number;
}

export interface PlotProps {
  /** What it shows, in words. */
  label: string;
  height: number;
  x: Extent;
  y: Extent;
  margins: Margins;
  /** From the back to the front. A function where the layers depend on the width. */
  layers: readonly Layer[] | ((frame: Frame) => readonly Layer[]);
  /** Laid over the drawing, such as what can be chosen in it. */
  over?: (frame: Frame) => ReactNode;
  anchor?: string | undefined;
}

export function frameOf(
  width: number,
  { height, x, y, margins }: Pick<PlotProps, 'height' | 'x' | 'y' | 'margins'>,
): Frame {
  const left = margins.start;
  const right = Math.max(width - margins.end, left + 1);
  const top = margins.top;
  const bottom = height - margins.bottom;
  const scale = ({ log }: Extent) => (log ? logScale : linearScale);
  return {
    left,
    right,
    top,
    bottom,
    x: scale(x)(x.domain, [left, right]),
    y: scale(y)(y.domain, [bottom, top]),
  };
}

export function Plot({ label, height, x, y, margins, layers, over, anchor }: PlotProps) {
  const [width, onLayout] = useWidth(720);
  const frame = useMemo(() => frameOf(width, { height, x, y, margins }), [width, height, x, y, margins]);
  const shapes = useMemo(
    () => (typeof layers === 'function' ? layers(frame) : layers).flatMap((layer) => layer(frame)),
    [layers, frame],
  );
  return (
    <Framed anchor={anchor} label={label} gap={0} onLayout={onLayout}>
      <Drawing shapes={shapes} width={width} height={height} label={label} />
      {over?.(frame)}
    </Framed>
  );
}
