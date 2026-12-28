import { useEffect, useState } from 'react';
import { TextInput, View } from 'react-native';
import { isMoment, type MomentProps, typedMoment } from '../../field/choice.ts';

const pattern = { date: 'YYYY-MM-DD', time: 'HH:MM' } as const;

/**
 * Typed as digits, with the marks between them put in. The value is told when it is a day or a time that exists,
 * and an unfinished one is told as nothing, so that a form never holds half a date.
 */
export function Moment({ id, box, text, label, kind, value, onChange, min, max, disabled }: MomentProps) {
  const [typed, setTyped] = useState(value);
  // A value from outside takes the place of what was typed, unless it is only what the typing said.
  useEffect(() => {
    if (value !== '') setTyped(value);
  }, [value]);
  return (
    <View style={box}>
      <TextInput
        nativeID={id}
        aria-label={label}
        value={typed}
        editable={!disabled}
        inputMode="numeric"
        maxLength={pattern[kind].length}
        placeholder={pattern[kind]}
        style={[{ minHeight: 44, paddingHorizontal: 12 }, text]}
        onChangeText={(now) => {
          const shown = typedMoment(kind, now);
          setTyped(shown);
          onChange(isMoment(kind, shown, min, max) ? shown : '');
        }}
      />
    </View>
  );
}
