import type { CSSProperties } from 'react';
import { View } from 'react-native';
import type { ChoiceProps } from '../../field/choice.ts';
import { Icon } from '../../icons/Icon.tsx';

/** The browser's own list, which every keyboard and every screen reader knows. */
export function Choice({
  id,
  label,
  labelledBy,
  describedBy,
  invalid,
  options,
  value,
  onChange,
  disabled,
  box,
  text,
  empty,
}: ChoiceProps) {
  const css = {
    appearance: 'none',
    WebkitAppearance: 'none',
    MozAppearance: 'none',
    border: 0,
    background: 'transparent',
    width: '100%',
    boxSizing: 'border-box',
    flex: 1,
    minHeight: 0,
    paddingInlineStart: 12,
    paddingInlineEnd: 32,
    fontFamily: text.fontFamily,
    fontSize: text.fontSize,
    color: String(text.color),
    borderRadius: 'inherit',
    cursor: disabled ? 'default' : 'pointer',
    opacity: 1,
  } as CSSProperties;
  return (
    <View style={box}>
      <select
        id={id}
        style={css}
        value={value ?? ''}
        disabled={disabled}
        aria-label={labelledBy === undefined ? label : undefined}
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        onChange={(event) => onChange(event.currentTarget.value)}
      >
        {value === null || !options.some((option) => option.value === value) ? (
          <option value="" disabled>
            {empty}
          </option>
        ) : null}
        {options.map((option) => (
          <option key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </option>
        ))}
      </select>
      <View
        aria-hidden
        style={{
          position: 'absolute',
          end: 12,
          top: 0,
          bottom: 0,
          justifyContent: 'center',
          pointerEvents: 'none',
        }}
      >
        <Icon name="down" size={14} tone="faint" />
      </View>
    </View>
  );
}
