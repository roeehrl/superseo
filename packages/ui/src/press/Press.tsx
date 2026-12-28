import type { ReactNode, Ref } from 'react';
import {
  type HostInstance,
  Pressable,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { InControl, useAnchor } from '../anchor/context.tsx';
import type { AnchorKind, FieldReading, ShownCall } from '../anchor/registry.ts';
import { type WebProps, web } from '../web.ts';
import { linkProps, useFollow } from './navigate.tsx';

/** What every control that is pressed takes. */
export interface PressProps {
  onPress?: (() => void) | undefined;
  /** A link of the app, or one that leaves it. The control is then a real link. */
  href?: string | undefined;
  disabled?: boolean | undefined;
  /** The test id that a mark can be anchored to. */
  anchor?: string | undefined;
  /** The call that a coding agent would make for this (18b section 4.7). ⌥ and a click shows it. */
  call?: ShownCall | undefined;
}

/** How it is drawn at the moment. `hovered` is of the web alone, and nothing depends on it. */
export interface PressState {
  readonly pressed: boolean;
  readonly hovered: boolean;
}

export interface BarePressProps extends PressProps {
  /** What it is called. A screen reader and an agent's mark use the same words. */
  label: string;
  role?: PressableProps['role'];
  /** What it is for whoever reads the page. Worked out from the role. */
  kind?: AnchorKind;
  style: (state: PressState) => StyleProp<ViewStyle>;
  children: (state: PressState) => ReactNode;
  checked?: boolean | 'mixed' | undefined;
  selected?: boolean | undefined;
  expanded?: boolean | undefined;
  busy?: boolean | undefined;
  hint?: string | undefined;
  field?: (() => FieldReading | null) | undefined;
  more?: WebProps | undefined;
  tabIndex?: 0 | -1 | undefined;
  /** The element, for what is placed beside it. */
  drawn?: Ref<HostInstance> | undefined;
  /** What the pointer shows, for an icon that stands alone. */
  tip?: string | undefined;
  /** Whether what is drawn says the label. When it does not, the label is given to screen readers. */
  says?: boolean;
}

const some = (name: string, value: unknown): object => (value === undefined ? {} : { [name]: value });

/** For the pieces of this package alone: one way to be pressed, to be a link and to be pointed at. */
export function BarePress({ label, href, onPress, disabled, children, style, ...rest }: BarePressProps) {
  const role = href !== undefined && (rest.role ?? 'button') === 'button' ? 'link' : (rest.role ?? 'button');
  const kind: AnchorKind =
    rest.kind ?? (role === 'link' ? 'link' : role === 'tab' ? 'tab' : rest.field ? 'field' : 'button');
  const { ref } = useAnchor({ anchor: rest.anchor, label, kind, call: rest.call, field: rest.field });
  const follow = useFollow(href, onPress);
  // A link that cannot be followed is no link.
  const link = href !== undefined && !disabled ? linkProps(href) : {};
  return (
    <Pressable
      ref={(node) => {
        ref.current = node;
        // react-native-web passes no `title` on.
        if (rest.tip !== undefined && node !== null && 'title' in node) node.title = rest.tip;
        if (typeof rest.drawn === 'function') rest.drawn(node);
        else if (rest.drawn) rest.drawn.current = node;
      }}
      role={role}
      testID={rest.anchor}
      onPress={follow}
      style={(state) =>
        style({ pressed: state.pressed, hovered: 'hovered' in state && state.hovered === true })
      }
      {...(disabled ? { disabled: true, 'aria-disabled': true } : {})}
      {...(rest.says ? {} : { 'aria-label': label })}
      {...some('aria-checked', rest.checked)}
      {...some('aria-selected', rest.selected)}
      {...some('aria-expanded', rest.expanded)}
      {...some('aria-busy', rest.busy)}
      {...some('accessibilityHint', rest.hint)}
      {...some('tabIndex', rest.tabIndex)}
      {...web({ ...rest.more, ...link })}
    >
      {(state) => (
        <InControl>
          {children({ pressed: state.pressed, hovered: 'hovered' in state && state.hovered === true })}
        </InControl>
      )}
    </Pressable>
  );
}
