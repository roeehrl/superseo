import type { TextStyle } from 'react-native';

export interface LabelProps {
  id: string;
  /** The field it names. A group of choices has none. */
  field: string | undefined;
  style: TextStyle;
  children: string;
}

/** A real label: a click on it goes to the field. */
export function Label({ id, field, style, children }: LabelProps) {
  const { fontFamily, fontWeight, fontSize, lineHeight, color } = style;
  const css = {
    fontFamily,
    fontWeight,
    fontSize,
    lineHeight: `${lineHeight}px`,
    color: String(color),
  } as const;
  if (field === undefined) {
    return (
      <div id={id} style={css}>
        {children}
      </div>
    );
  }
  return (
    <label id={id} htmlFor={field} style={css}>
      {children}
    </label>
  );
}
