import { useId } from 'react';
import { type StyleProp, View, type ViewStyle } from 'react-native';
import { Icon } from '../icons/Icon.tsx';
import type { IconName } from '../icons/paths.ts';
import { useOwnWidth } from '../layout/across.tsx';
import { BarePress, type PressProps, type PressState } from '../press/Press.tsx';
import { Spinner } from '../state/Spinner.tsx';
import { BareText, Text } from '../text/Text.tsx';
import { useTheme } from '../theme/ThemeProvider.tsx';
import type { Theme } from '../theme/theme.ts';
import { touchTarget } from '../tokens/space.ts';

/**
 * `primary` is magenta, the one thing on a screen that only a person may do. `ink` is black, for a main act that
 * is none of those. `sea` is for what concerns an agent. `danger` ends or removes something.
 */
export type ButtonKind = 'plain' | 'primary' | 'ink' | 'sea' | 'ghost' | 'danger';
export type ButtonSize = 'small' | 'medium' | 'large';

interface Shared extends PressProps {
  /** What it does, in words: "Approve and send", and never "OK". */
  label: string;
  kind?: ButtonKind;
  size?: ButtonSize;
  /** An act is on its way. It cannot be pressed again until that has ended. */
  busy?: boolean;
  /** Of a button that opens something. */
  expanded?: boolean;
  /** Of a button that stays pressed. */
  pressed?: boolean;
  hint?: string;
}

export interface ButtonProps extends Shared {
  icon?: IconName;
  /** After the words, such as an arrow. */
  iconEnd?: IconName;
  /**
   * What a screen reader says in place of `label`, in a row whose words say which one is meant: "Manage LinkedIn"
   * for "Manage". It begins with the label, so a person who says what they see reaches it.
   */
  name?: string | undefined;
  /** As wide as its place. */
  block?: boolean;
  /** Why it cannot be pressed: "Needs an admin". It stands beside the button (18a section 5). */
  reason?: string | undefined;
}

export interface IconButtonProps extends Shared {
  icon: IconName;
}

function look(theme: Theme, kind: ButtonKind, disabled: boolean, busy: boolean, state: PressState) {
  const { colors } = theme;
  if (disabled && !busy)
    return {
      ground: colors.wash,
      border: colors.line,
      ink: colors.ink3,
    };
  const lit = busy ? undefined : state.pressed ? colors.wash2 : state.hovered ? colors.wash : undefined;
  switch (kind) {
    case 'primary':
      return { ground: colors.magenta, border: colors.magenta, ink: colors.onMagenta };
    case 'ink':
      return { ground: colors.ink, border: colors.ink, ink: colors.paper };
    case 'sea':
      return { ground: colors.sea, border: colors.sea, ink: colors.onSea };
    case 'ghost':
      return { ground: lit ?? 'transparent', border: 'transparent', ink: colors.ink2 };
    case 'danger':
      return { ground: lit ?? colors.card, border: colors.foul, ink: colors.foul };
    case 'plain':
      return { ground: lit ?? colors.card, border: colors.line2, ink: colors.ink };
  }
}

const filled = (kind: ButtonKind) => kind === 'primary' || kind === 'ink' || kind === 'sea';

function box(theme: Theme, props: Shared, off: boolean, busy: boolean, state: PressState): ViewStyle {
  const { ground, border } = look(theme, props.kind ?? 'plain', off, busy, state);
  return {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: theme.control[props.size ?? 'medium'],
    // A short word on a phone is still as wide as a finger.
    ...(theme.width === 'phone' ? { minWidth: touchTarget } : {}),
    borderRadius: theme.radius.control,
    borderWidth: 1,
    borderColor: border,
    backgroundColor: ground,
    // A filled button has no other ground to change to.
    ...(filled(props.kind ?? 'plain') && !off && (state.pressed || state.hovered)
      ? { opacity: state.pressed ? 0.85 : 0.92 }
      : {}),
  };
}

const pads = { small: 8, medium: 12, large: 16 } as const;

function shared({ kind: _kind, size: _size, busy, disabled, pressed, ...rest }: Shared) {
  return {
    ...rest,
    disabled: disabled || busy,
    ...(busy ? { busy: true } : {}),
    ...(pressed === undefined ? {} : { more: { 'aria-pressed': pressed }, selected: undefined }),
  };
}

export function Button({ icon, iconEnd, block = false, name, reason, ...props }: ButtonProps) {
  const theme = useTheme();
  const own = useOwnWidth();
  const why = useId();
  const size = props.size ?? 'medium';
  const busy = props.busy === true;
  const off = props.disabled === true || busy;
  const phone = theme.width === 'phone';
  const given = shared(props);
  const button = (
    <BarePress
      {...given}
      label={name ?? props.label}
      says={name === undefined}
      more={{ ...given.more, ...(reason === undefined ? {} : { 'aria-describedby': why }) }}
      style={(state): StyleProp<ViewStyle> => [
        box(theme, props, off, busy, state),
        { paddingHorizontal: phone ? (size === 'small' ? 12 : 16) : pads[size] },
        block ? { alignSelf: 'stretch' } : reason === undefined ? own : {},
      ]}
    >
      {(state) => {
        const { ink } = look(theme, props.kind ?? 'plain', off, busy, state);
        const side = size === 'small' ? 12 : 14;
        return (
          <>
            {busy ? (
              <Spinner size={side} color={ink} />
            ) : icon ? (
              <Icon name={icon} size={side} color={ink} />
            ) : null}
            <BareText
              size={
                phone
                  ? size === 'small'
                    ? 'control'
                    : 'prose'
                  : size === 'small'
                    ? 'small'
                    : size === 'large'
                      ? 'body'
                      : 'control'
              }
              weight={500}
              lines={phone ? 2 : 1}
              style={{ color: ink }}
            >
              {props.label}
            </BareText>
            {iconEnd ? <Icon name={iconEnd} size={side} color={ink} /> : null}
          </>
        );
      }}
    </BarePress>
  );
  if (reason === undefined) return button;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, flexShrink: 1 }}>
      {button}
      <Text size="small" tone="faint" id={why}>
        {reason}
      </Text>
    </View>
  );
}

/** An icon alone. Its label is what a screen reader says and what the pointer shows. */
export function IconButton({ icon, ...props }: IconButtonProps) {
  const theme = useTheme();
  const own = useOwnWidth();
  const busy = props.busy === true;
  const off = props.disabled === true || busy;
  const side = theme.control[props.size ?? 'medium'];
  const given = shared(props);
  return (
    <BarePress
      {...given}
      tip={props.label}
      style={(state) => [box(theme, props, off, busy, state), own, { width: side, minHeight: side }]}
    >
      {(state) => {
        const iconSize = props.size === 'small' && theme.width !== 'phone' ? 14 : 16;
        const { ink } = look(theme, props.kind ?? 'plain', off, busy, state);
        return busy ? (
          <Spinner size={iconSize} color={ink} />
        ) : (
          <Icon name={icon} size={iconSize} color={ink} />
        );
      }}
    </BarePress>
  );
}
