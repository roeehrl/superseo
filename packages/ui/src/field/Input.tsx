import {
  type KeyboardTypeOptions,
  Platform,
  TextInput,
  type TextInputProps,
  type TextStyle,
  View,
  type ViewStyle,
} from 'react-native';
import { Choice } from '#platform/Choice.tsx';
import { Moment } from '#platform/Moment.tsx';
import { InControl, useAnchor } from '../anchor/context.tsx';
import type { FieldReading } from '../anchor/registry.ts';
import { Icon } from '../icons/Icon.tsx';
import type { IconName } from '../icons/paths.ts';
import { BareText } from '../text/Text.tsx';
import { face } from '../theme/fonts.ts';
import { useTheme } from '../theme/ThemeProvider.tsx';
import { valueSizes } from '../tokens/type.ts';
import { web } from '../web.ts';
import type { Option } from './choice.ts';
import { type Named, useField } from './Field.tsx';

/** The box of every control that holds a value, and the face of the value. */
function useBox({ invalid, disabled, mono }: { invalid: boolean; disabled: boolean; mono: boolean }) {
  const theme = useTheme();
  const { colors } = theme;
  const phone = theme.width === 'phone';
  const box: ViewStyle = {
    // What is pressed is inside the line: on a phone that is as high as a finger needs.
    minHeight: theme.control.medium + (phone ? 2 : 0),
    borderWidth: 1,
    borderRadius: theme.radius.control,
    borderColor: invalid ? colors.foul : colors.line2,
    backgroundColor: disabled ? colors.wash : colors.card,
    minWidth: 0,
  };
  const text: TextStyle = {
    ...face(mono ? 'mono' : 'text'),
    // Under 16 points a phone's browser comes nearer whenever a field is touched.
    fontSize: phone ? valueSizes.phone : mono ? valueSizes.mono : valueSizes.text,
    color: disabled ? colors.ink3 : colors.ink,
  };
  return { box, text, colors, steps: theme.steps };
}

export interface InputProps extends Named {
  value: string;
  onChange: (value: string) => void;
  /** What it takes. It chooses the keyboard of a phone. */
  type?: 'text' | 'number' | 'email' | 'url' | 'search' | 'code';
  /** A password or a key. It is not shown, and is never read or published. */
  secret?: boolean;
  placeholder?: string;
  mono?: boolean;
  icon?: IconName;
  /** After the value, such as "a day" or "%". */
  unit?: string;
  autoFocus?: boolean;
  autoComplete?: TextInputProps['autoComplete'];
  maxLength?: number;
  /** On Enter. It does nothing that needs a confirmation. */
  onSubmit?: () => void;
  onBlur?: () => void;
  anchor?: string;
}

const keyboards = {
  text: 'default',
  number: 'decimal-pad',
  email: 'email-address',
  url: 'url',
  search: 'default',
  code: 'number-pad',
} as const satisfies Record<string, KeyboardTypeOptions>;
const modes = {
  text: 'text',
  number: 'decimal',
  email: 'email',
  url: 'url',
  search: 'search',
  code: 'numeric',
} as const;

interface BareInputProps extends InputProps {
  rows?: number;
}

function BareInput({ type = 'text', secret = false, mono = false, rows, value, ...props }: BareInputProps) {
  const field = useField(props);
  const { box, text, colors, steps } = useBox({ ...field, mono });
  const reading = (): FieldReading | null =>
    secret ? null : { kind: type === 'number' ? 'number' : 'text', value };
  const { ref, testID } = useAnchor({
    anchor: props.anchor,
    label: field.label,
    kind: 'field',
    field: reading,
  });
  const plain = type !== 'text' || secret || mono;
  const tall = rows !== undefined;
  const line = steps.body.lineHeight;
  return (
    <View style={[box, { flexDirection: 'row', alignItems: tall ? 'stretch' : 'center' }]}>
      {props.icon ? (
        <View style={{ paddingStart: 12 }}>
          <Icon name={props.icon} size={14} tone="faint" />
        </View>
      ) : null}
      <TextInput
        ref={(node) => {
          ref.current = node;
        }}
        testID={testID}
        nativeID={field.id}
        value={value}
        onChangeText={props.onChange}
        editable={!field.disabled}
        secureTextEntry={secret && !tall}
        multiline={tall}
        keyboardType={keyboards[type]}
        inputMode={modes[type]}
        placeholderTextColor={colors.ink3}
        autoCapitalize={plain ? 'none' : 'sentences'}
        autoCorrect={!plain}
        spellCheck={!plain}
        style={[
          text,
          {
            flex: 1,
            minWidth: 0,
            paddingHorizontal: 12,
            paddingVertical: tall ? 8 : 4,
            borderRadius: box.borderRadius,
            alignSelf: 'stretch',
          },
          tall ? { lineHeight: line, minHeight: rows * line + 16, textAlignVertical: 'top' } : {},
          tall && secret && Platform.OS === 'web'
            ? ({ WebkitTextSecurity: 'disc' } as unknown as TextStyle)
            : {},
        ]}
        {...(field.labelledBy === undefined
          ? { 'aria-label': field.label }
          : { accessibilityLabel: field.label })}
        {...(props.placeholder === undefined ? {} : { placeholder: props.placeholder })}
        {...(props.autoFocus ? { autoFocus: true } : {})}
        {...(props.maxLength === undefined ? {} : { maxLength: props.maxLength })}
        {...(props.onBlur === undefined ? {} : { onBlur: props.onBlur })}
        {...(props.onSubmit === undefined || tall ? {} : { onSubmitEditing: props.onSubmit })}
        autoComplete={props.autoComplete ?? (secret ? 'off' : undefined)}
        {...web({
          'aria-labelledby': field.labelledBy,
          'aria-describedby': field.describedBy,
          'aria-invalid': field.invalid || undefined,
        })}
      />
      {props.unit ? (
        <View style={{ paddingEnd: 12 }}>
          <BareText size="small" tone="faint">
            {props.unit}
          </BareText>
        </View>
      ) : null}
    </View>
  );
}

/** One line. */
export const Input = (props: InputProps) => <BareInput {...props} />;

export interface TextareaProps extends Omit<InputProps, 'type' | 'icon' | 'unit' | 'onSubmit'> {
  rows?: number;
}

/** Several lines. */
export const Textarea = ({ rows = 4, ...props }: TextareaProps) => <BareInput {...props} rows={rows} />;

export interface SelectProps<Value extends string> extends Named {
  options: readonly Option<Value>[];
  /** Null: nothing is chosen. */
  value: Value | null;
  onChange: (value: Value) => void;
  /** What stands there while nothing is chosen. */
  empty?: string;
  /** The word on the button that closes the list of a phone. */
  closeLabel: string;
  anchor?: string;
}

/** One of a list. For two to five that fit, a `Segments` shows them all. */
export function Select<Value extends string>({
  options,
  value,
  onChange,
  empty = '',
  closeLabel,
  anchor,
  ...named
}: SelectProps<Value>) {
  const field = useField(named);
  const { box, text } = useBox({ ...field, mono: false });
  const reading = (): FieldReading => ({
    kind: 'choice',
    value: options.find((option) => option.value === value)?.label ?? '',
  });
  const { ref, testID } = useAnchor({ anchor, label: field.label, kind: 'field', field: reading });
  return (
    <View ref={ref} testID={testID}>
      <InControl>
        <Choice
          {...field}
          options={options}
          value={value}
          onChange={(chosen) => {
            const option = options.find((one) => one.value === chosen);
            if (option !== undefined) onChange(option.value);
          }}
          box={box}
          text={text}
          empty={empty}
          close={closeLabel}
        />
      </InControl>
    </View>
  );
}

export interface DateInputProps extends Named {
  kind?: 'date' | 'time';
  /** `2027-01-14` or `09:30`. Nothing while it is not one. */
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  anchor?: string;
}

/** A day, or a time of day. In no time zone: whoever stores it says in which. */
export function DateInput({ kind = 'date', value, onChange, min, max, anchor, ...named }: DateInputProps) {
  const field = useField(named);
  const { box, text } = useBox({ ...field, mono: false });
  const { ref, testID } = useAnchor({
    anchor,
    label: field.label,
    kind: 'field',
    field: () => ({ kind: 'date', value }),
  });
  return (
    <View ref={ref} testID={testID}>
      <Moment
        {...field}
        kind={kind}
        value={value}
        onChange={onChange}
        min={min}
        max={max}
        box={box}
        text={text}
      />
    </View>
  );
}
