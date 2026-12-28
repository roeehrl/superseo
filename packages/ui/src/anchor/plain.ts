import { Children, Fragment, isValidElement, type ReactNode } from 'react';

const ours = new WeakSet<object>();

/** Says that the children of a piece are our own words, so that the text around it may be read through it. */
export function readThrough<Piece extends object>(piece: Piece): Piece {
  ours.add(piece);
  return piece;
}

/**
 * The words among children, as plain text. It goes only through pieces that are marked for it: what any other
 * component draws may be text from outside, which must never be read as ours.
 */
export function plainText(children: ReactNode): string {
  return Children.toArray(children)
    .map((child): string => {
      if (typeof child === 'string' || typeof child === 'number') return String(child);
      if (!isValidElement<{ children?: ReactNode }>(child)) return '';
      const { type, props } = child;
      const through = type === Fragment || (typeof type !== 'string' && ours.has(type));
      return through ? plainText(props.children) : '';
    })
    .join('');
}
