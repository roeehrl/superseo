import type { CSSProperties } from 'react';
import { Text, View } from 'react-native';
import type { ChoiceProps } from '../../field/choice.ts';
import { Icon } from '../../icons/Icon.tsx';
import { web } from '../../web.ts';

/**
 * The browser's own list overlaid transparently on a custom face so every keyboard and screen reader
 * keeps native select behavior while no native dropdown arrow can paint next to our icon.
 */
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
  const chosen = options.find((option) => option.value === value);
  const shown = chosen?.label ?? empty;
  const css = {
    appearance: 'none',
    WebkitAppearance: 'none',
    MozAppearance: 'none',
    position: 'absolute',
    inset: 0,
    border: 0,
    margin: 0,
    padding: 0,
    background: 'transparent',
    width: '100%',
    height: '100%',
    boxSizing: 'border-box',
    fontFamily: text.fontFamily,
    fontSize: text.fontSize,
    color: String(text.color),
    borderRadius: 'inherit',
    cursor: disabled ? 'default' : 'pointer',
    opacity: 0,
  } as CSSProperties;
  return (
    <View
      style={[
        box,
        {
          position: 'relative',
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingInlineStart: 12,
          paddingInlineEnd: 12,
          gap: 8,
        },
      ]}
      {...web({ dataSet: { superseoChoice: '' } })}
    >
      <Text
        numberOfLines={1}
        aria-hidden
        style={[
          text,
          {
            flex: 1,
            minWidth: 0,
            pointerEvents: 'none',
          },
        ]}
      >
        {shown}
      </Text>
      <View aria-hidden style={{ flexShrink: 0, justifyContent: 'center', pointerEvents: 'none' }}>
        <Icon name="down" size={14} tone="faint" />
      </View>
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
    </View>
  );
}
