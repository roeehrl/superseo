/** A drawing as the text of an SVG file, made in the page from the drawing on screen (18b section 2.6). */
import type { Theme } from '../theme/index.ts';
import { painterFor } from './paint.ts';
import { type Look, mirror, pathData, type Run, type Shape, type Shapes } from './shapes.ts';

const entities: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const plain = (text: string) => text.replace(/[&<>"]/g, (letter) => entities[letter] ?? letter);
const attributes = (values: Record<string, string | number | undefined>) =>
  Object.entries(values)
    .flatMap(([name, value]) => (value === undefined ? [] : [` ${name}="${plain(String(value))}"`]))
    .join('');

export interface PictureOptions {
  width: number;
  height: number;
  theme: Theme;
  /** What the drawing shows. It goes into the file as its title. */
  label: string;
  mirrored?: boolean;
  /** Text under the drawing: its source and date, so that the picture still says where it is from. */
  caption?: string;
}

export function pictureOf(
  shapes: Shapes,
  { width, height, theme, label, mirrored = false, caption }: PictureOptions,
): string {
  const { paint, font } = painterFor(theme);
  const look = ({ fill, stroke, width: thick, dash, round, opacity }: Look) =>
    attributes({
      fill: fill === undefined ? 'none' : paint(fill),
      stroke: stroke === undefined ? undefined : paint(stroke),
      'stroke-width': stroke === undefined ? undefined : (thick ?? 1),
      'stroke-dasharray': dash?.join(' '),
      'stroke-linecap': round ? 'round' : undefined,
      'stroke-linejoin': round ? 'round' : undefined,
      opacity,
    });
  const type = (face: NonNullable<Run['face']>, strong: boolean, size: number) => {
    const { fontFamily, fontWeight, fontStyle } = font(face, strong);
    return attributes({
      'font-family': fontFamily,
      'font-weight': fontWeight === undefined ? undefined : String(fontWeight),
      'font-style': fontStyle,
      'font-size': size,
    });
  };
  const draw = (shape: Shape): string => {
    switch (shape.kind) {
      case 'path':
        return shape.steps.length === 0 ? '' : `<path d="${pathData(shape.steps)}"${look(shape)}/>`;
      case 'rect':
        return `<rect${attributes({ x: shape.x, y: shape.y, width: Math.max(shape.w, 0), height: Math.max(shape.h, 0), rx: shape.r })}${look(shape)}/>`;
      case 'circle':
        return `<circle${attributes({ cx: shape.x, cy: shape.y, r: shape.r })}${look(shape)}/>`;
      case 'group':
        return `<g${attributes({ id: shape.id, opacity: shape.opacity })}>${shape.shapes.map(draw).join('')}</g>`;
      case 'text': {
        const { face = 'text', strong = false, size, fill = 'ink' } = shape;
        const runs: readonly Run[] = typeof shape.text === 'string' ? [{ text: shape.text }] : shape.text;
        const halo =
          shape.halo === undefined
            ? {}
            : { stroke: paint(shape.halo), 'stroke-width': 4, 'paint-order': 'stroke' };
        const place = attributes({
          x: shape.x,
          y: shape.y,
          'text-anchor': shape.anchor,
          'letter-spacing': shape.spacing,
          fill: paint(fill),
          ...halo,
        });
        const words = runs
          .map((run) => {
            const own = type(run.face ?? face, run.strong ?? strong, run.size ?? size);
            return `<tspan${attributes({ dx: run.before, fill: paint(run.fill ?? fill) })}${own}>${plain(run.text)}</tspan>`;
          })
          .join('');
        return `<text${place}${type(face, strong, size)}>${words}</text>`;
      }
    }
  };
  const tall = height + (caption === undefined ? 0 : 28);
  const drawn = (mirrored ? mirror(shapes, width) : shapes).map(draw).join('');
  const ground = `<rect width="${width}" height="${tall}" fill="${paint('chart')}"/>`;
  const under =
    caption === undefined
      ? ''
      : draw({ kind: 'text', x: 8, y: height + 18, text: caption, size: 11, face: 'mono', fill: 'ink3' });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${tall}" viewBox="0 0 ${width} ${tall}" direction="ltr"><title>${plain(label)}</title>${ground}${drawn}${under}</svg>`;
}
