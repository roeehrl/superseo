/** Choices that are all on the page: a segmented choice, a switch, a box, and one of several. */
import { type ReactNode, useId } from 'react';
import { View } from 'react-native';
import { movingKeys } from '#platform/keys.ts';
import { Icon } from '../icons/Icon.tsx';
import type { IconName } from '../icons/paths.ts';
import { useOwnWidth } from '../layout/across.tsx';
import { BarePress, type PressProps } from '../press/Press.tsx';
import { BareText } from '../text/Text.tsx';
import { useTheme } from '../theme/ThemeProvider.tsx';
import { touchTarget } from '../tokens/space.ts';
import { focusRing, web } from '../web.ts';
import { type Named, useField } from './Field.tsx';

export interface Segment<Value extends string> {
  readonly value: Value;
  readonly label: string;
  /** A count beside the word. */
  readonly count?: string | undefined;
  readonly icon?: IconName;
  readonly lead?: ReactNode;
  readonly disabled?: boolean;
  readonly anchor?: string;
  /** What choosing it calls, for "show the call". */
  readonly call?: PressProps['call'];
}

export interface SegmentsProps<Value extends string> extends Named {
  options: readonly Segment<Value>[];
  value: Value;
  onChange: (value: Value) => void;
  anchor?: string;
}

/** Two to five words side by side, of which one holds: a filter, a view, a mode. */
export function Segments<Value extends string>({ options, value, onChange, ...named }: SegmentsProps<Value>) {
  const { colors, radius, control, width } = useTheme();
  const phone = width === 'phone';
  const own = useOwnWidth();
  const field = useField(named);
  return (
    <View
      role="group"
      testID={named.anchor}
      {...(field.labelledBy === undefined
        ? { 'aria-label': field.label }
        : { accessibilityLabel: field.label })}
      {...web({ 'aria-labelledby': field.labelledBy, 'aria-describedby': field.describedBy })}
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        ...own,
        maxWidth: '100%',
        borderWidth: 1,
        borderColor: colors.line2,
        borderRadius: radius.control,
        backgroundColor: colors.card,
        overflow: 'hidden',
      }}
    >
      {options.map((option, place) => {
        const on = option.value === value;
        const off = field.disabled || option.disabled;
        return (
          <BarePress
            key={option.value}
            label={option.label}
            says
            anchor={option.anchor}
            {...(option.call === undefined ? {} : { call: option.call })}
            disabled={off}
            onPress={() => onChange(option.value)}
            more={{ 'aria-pressed': on }}
            style={({ hovered }) => [
              {
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                // With a pointer the line round the group is part of its height.
                minHeight: phone ? touchTarget : control.medium - 2,
                minWidth: phone ? touchTarget : 0,
                paddingHorizontal: 12,
                backgroundColor: on ? colors.ink : hovered ? colors.wash : 'transparent',
                borderEndWidth: place === options.length - 1 ? 0 : 1,
                borderColor: colors.line,
                // The ring of focus would be cut by the corners of the group, so it is on the segment itself.
                outlineOffset: -3,
              },
              on ? focusRing(colors.paper) : {},
            ]}
          >
            {() => (
              <>
                {option.lead}
                {option.icon ? <Icon name={option.icon} size={14} tone={on ? 'onInk' : 'dim'} /> : null}
                <BareText
                  size="control"
                  weight={on ? 500 : 400}
                  tone={on ? 'onInk' : off ? 'faint' : 'dim'}
                  lines={1}
                >
                  {option.label}
                </BareText>
                {option.count === undefined ? null : (
                  <BareText size="tiny" face="mono" tone={on ? 'onInk' : 'faint'}>
                    {option.count}
                  </BareText>
                )}
              </>
            )}
          </BarePress>
        );
      })}
    </View>
  );
}

interface Marked extends Pick<PressProps, 'anchor' | 'call' | 'disabled'> {
  label: string;
  /** A second line under the label. */
  detail?: string | undefined;
  /** Why it cannot be changed: "Needs an admin". */
  reason?: string | undefined;
}

export interface SwitchProps extends Marked {
  on: boolean;
  onChange: (on: boolean) => void;
  /** The words stand elsewhere, as in the row of a table. */
  bare?: boolean;
}

interface WordsProps {
  label: string;
  detail?: string | undefined;
  reason?: string | undefined;
  off: boolean;
  /** Of the lines under the label, which describe the control. */
  id: string;
}

function Words({ label, detail, reason, off, id }: WordsProps) {
  const under = [detail, reason].filter((line) => line !== undefined && line !== '');
  return (
    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
      <BareText size="control" tone={off ? 'faint' : 'ink'}>
        {label}
      </BareText>
      {under.length === 0 ? null : (
        <BareText size="small" tone="faint" id={id}>
          {under.join('\n')}
        </BareText>
      )}
    </View>
  );
}

/** What describes a control beside its name. A browser reads the lines themselves, and a phone takes a hint. */
function described({ detail, reason }: Marked, id: string, drawn: boolean) {
  const hint = [detail, reason].filter((one) => one !== undefined && one !== '').join('. ');
  return hint === '' ? {} : { hint, ...(drawn ? { more: { 'aria-describedby': id } } : {}) };
}

/** On or off, at once. Where a change waits for a button, it is a `Checkbox`. */
export function Switch({ on, onChange, bare = false, ...rest }: SwitchProps) {
  const theme = useTheme();
  const { colors } = theme;
  const off = rest.disabled === true;
  const id = useId();
  return (
    <BarePress
      label={rest.label}
      anchor={rest.anchor}
      call={rest.call}
      disabled={off}
      role="switch"
      kind="field"
      checked={on}
      field={() => ({ kind: 'checkbox', value: String(on) })}
      onPress={() => onChange(!on)}
      {...described(rest, id, !bare)}
      style={() => ({
        flexDirection: 'row',
        alignItems: rest.detail || rest.reason ? 'flex-start' : 'center',
        gap: 8,
        minHeight: theme.width === 'phone' ? touchTarget : 24,
        minWidth: theme.width === 'phone' ? touchTarget : 0,
        ...(bare ? { alignSelf: 'flex-start', justifyContent: 'center' } : {}),
      })}
    >
      {() => (
        <>
          <View
            style={{
              width: 32,
              height: 18,
              borderRadius: 9,
              padding: 2,
              alignItems: on ? 'flex-end' : 'flex-start',
              backgroundColor: on ? colors.fair : colors.ink3,
              opacity: off ? 0.5 : 1,
              flexShrink: 0,
            }}
          >
            <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: colors.card }} />
          </View>
          {bare ? null : <Words {...rest} off={off} id={id} />}
        </>
      )}
    </BarePress>
  );
}

export interface CheckboxProps extends Marked {
  /** `mixed`: some of what it stands for. */
  checked: boolean | 'mixed';
  onChange: (checked: boolean) => void;
  bare?: boolean;
}

export function Checkbox({ checked, onChange, bare = false, ...rest }: CheckboxProps) {
  const theme = useTheme();
  const { colors } = theme;
  const off = rest.disabled === true;
  const on = checked !== false;
  const id = useId();
  return (
    <BarePress
      label={rest.label}
      anchor={rest.anchor}
      call={rest.call}
      disabled={off}
      role="checkbox"
      kind="field"
      checked={checked}
      field={() => ({ kind: 'checkbox', value: String(checked) })}
      onPress={() => onChange(checked !== true)}
      {...described(rest, id, !bare)}
      style={() => ({
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 8,
        minHeight: theme.width === 'phone' ? touchTarget : 24,
        minWidth: theme.width === 'phone' ? touchTarget : 0,
        paddingVertical: theme.width === 'phone' ? 12 : 4,
        ...(bare ? { alignSelf: 'flex-start', justifyContent: 'center' } : {}),
      })}
    >
      {() => (
        <>
          <View
            style={{
              width: 16,
              height: 16,
              borderRadius: 4,
              borderWidth: 1.5,
              alignItems: 'center',
              justifyContent: 'center',
              borderColor: off ? colors.line2 : on ? colors.ink : colors.ink3,
              backgroundColor: on ? (off ? colors.line2 : colors.ink) : colors.card,
              flexShrink: 0,
            }}
          >
            {checked === true ? <Icon name="check" size={12} tone="onInk" /> : null}
            {checked === 'mixed' ? (
              <View style={{ width: 8, height: 2, backgroundColor: colors.paper }} />
            ) : null}
          </View>
          {bare ? null : <Words {...rest} off={off} id={id} />}
        </>
      )}
    </BarePress>
  );
}

export interface RadioOption<Value extends string> extends Marked {
  readonly value: Value;
}

export interface RadiosProps<Value extends string> extends Named {
  options: readonly RadioOption<Value>[];
  value: Value | null;
  onChange: (value: Value) => void;
  anchor?: string;
}

/** One of several, each with room for a line that explains it. */
export function Radios<Value extends string>({
  options,
  value,
  onChange,
  anchor,
  ...named
}: RadiosProps<Value>) {
  const theme = useTheme();
  const { colors } = theme;
  const field = useField(named);
  const reachable =
    options.find((option) => option.value === value && !option.disabled) ??
    options.find((option) => !option.disabled);
  return (
    <View
      role="radiogroup"
      testID={anchor}
      {...(field.labelledBy === undefined
        ? { 'aria-label': field.label }
        : { accessibilityLabel: field.label })}
      {...web({ 'aria-labelledby': field.labelledBy, 'aria-describedby': field.describedBy })}
      {...movingKeys('radio')}
      style={{ gap: 4 }}
    >
      {options.map((option) => {
        const on = option.value === value;
        const off = field.disabled || option.disabled === true;
        return (
          <BarePress
            key={option.value}
            label={option.label}
            anchor={option.anchor}
            call={option.call}
            role="radio"
            kind="field"
            checked={on}
            disabled={off}
            tabIndex={option === reachable ? 0 : -1}
            field={() => (on ? { kind: 'choice', value: option.label } : null)}
            onPress={() => onChange(option.value)}
            {...described(option, `${field.id}-${option.value}`, true)}
            style={() => ({
              flexDirection: 'row',
              alignItems: 'flex-start',
              gap: 8,
              minHeight: theme.width === 'phone' ? touchTarget : 24,
              paddingVertical: theme.width === 'phone' ? 12 : 4,
            })}
          >
            {() => (
              <>
                <View
                  style={{
                    width: 16,
                    height: 16,
                    borderRadius: 8,
                    borderWidth: on ? 5 : 1.5,
                    borderColor: off ? colors.line2 : on ? colors.magenta : colors.ink3,
                    backgroundColor: colors.card,
                    flexShrink: 0,
                  }}
                />
                <Words {...option} off={off} id={`${field.id}-${option.value}`} />
              </>
            )}
          </BarePress>
        );
      })}
    </View>
  );
}
