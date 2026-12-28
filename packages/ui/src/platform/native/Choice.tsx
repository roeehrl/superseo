import { useState } from 'react';
import { Pressable, Text } from 'react-native';
import type { ChoiceProps } from '../../field/choice.ts';
import { Icon } from '../../icons/Icon.tsx';
import { Menu } from '../../overlay/Menu.tsx';

/** A list that comes up from the bottom of the screen. */
export function Choice({ label, options, value, onChange, disabled, box, text, empty, close }: ChoiceProps) {
  const [open, setOpen] = useState(false);
  const chosen = options.find((option) => option.value === value);
  return (
    <>
      <Pressable
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-disabled={disabled}
        accessibilityValue={{ text: chosen?.label ?? empty }}
        disabled={disabled}
        onPress={() => setOpen(true)}
        style={[box, { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 8 }]}
      >
        <Text style={[text, { flex: 1 }]} numberOfLines={1}>
          {chosen?.label ?? empty}
        </Text>
        <Icon name="down" size={14} tone="faint" />
      </Pressable>
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        label={label}
        closeLabel={close}
        items={options.map((option) => ({
          key: option.value,
          label: option.label,
          chosen: option.value === value,
          ...(option.disabled ? { disabled: true } : {}),
          onPress: () => onChange(option.value),
        }))}
      />
    </>
  );
}
