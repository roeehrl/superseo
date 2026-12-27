import type { CSSProperties } from 'react';
import { View } from 'react-native';
import type { MomentProps } from '../../field/choice.ts';

/** The browser's own day and time, in the person's language. */
export function Moment({
  box,
  text,
  labelledBy,
  describedBy,
  invalid,
  kind,
  onChange,
  label,
  ...rest
}: MomentProps) {
  const css = {
    border: 0,
    background: 'transparent',
    width: '100%',
    boxSizing: 'border-box',
    flex: 1,
    minHeight: 0,
    padding: '0 12px',
    fontFamily: text.fontFamily,
    fontSize: text.fontSize,
    color: String(text.color),
    borderRadius: 'inherit',
  } as CSSProperties;
  return (
    <View style={box}>
      <input
        {...rest}
        type={kind}
        style={css}
        aria-label={labelledBy === undefined ? label : undefined}
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
    </View>
  );
}
