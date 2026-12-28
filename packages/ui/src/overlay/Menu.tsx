import type { RefObject } from 'react';
import { type HostInstance, ScrollView, View } from 'react-native';
import { movingKeys } from '#platform/keys.ts';
import { Overlay } from '#platform/Overlay.tsx';
import { Icon } from '../icons/Icon.tsx';
import type { IconName } from '../icons/paths.ts';
import { useInsets } from '../phone/insets.ts';
import { BarePress, type PressProps } from '../press/Press.tsx';
import { BareText, Eyebrow } from '../text/Text.tsx';
import { ThemeAgain, useTheme } from '../theme/ThemeProvider.tsx';
import { useOverlayInset } from './inset.tsx';
import { Popover } from './Popover.tsx';

export interface MenuItem extends PressProps {
  readonly key: string;
  readonly label: string;
  readonly detail?: string | undefined;
  readonly icon?: IconName;
  /** The one that holds now. */
  readonly chosen?: boolean;
  readonly danger?: boolean;
  /** Why it cannot be chosen. */
  readonly reason?: string | undefined;
  /** A line over it: a new group begins. */
  readonly divided?: boolean;
}

export interface MenuProps {
  open: boolean;
  onClose: () => void;
  label: string;
  items: readonly MenuItem[];
  /** The button that opened it. Without one, and on a phone, it comes up from the bottom. */
  beside?: RefObject<HostInstance | null>;
  side?: 'start' | 'end';
  width?: number;
  /** The word that closes the list of a phone. */
  closeLabel: string;
}

function Items({ items, label, onClose }: Pick<MenuProps, 'items' | 'label' | 'onClose'>) {
  const theme = useTheme();
  const { colors, control } = theme;
  return (
    <View role="menu" aria-label={label} {...movingKeys('menuitem')} style={{ padding: 4 }}>
      {items.map(({ key, detail, icon, chosen, danger, reason, divided, onPress, ...item }) => (
        <View
          key={key}
          role="none"
          style={divided ? { borderTopWidth: 1, borderColor: colors.line, marginTop: 4, paddingTop: 4 } : {}}
        >
          <BarePress
            {...item}
            role="menuitem"
            says
            onPress={() => {
              onClose();
              onPress?.();
            }}
            {...(chosen === undefined
              ? {}
              : { more: { 'aria-current': chosen ? ('true' as const) : undefined } })}
            style={({ hovered, pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              minHeight: control.medium,
              paddingHorizontal: 8,
              paddingVertical: 4,
              borderRadius: 4,
              backgroundColor: hovered || pressed ? colors.wash : 'transparent',
            })}
          >
            {() => (
              <>
                {icon ? <Icon name={icon} size={14} tone={danger ? 'foul' : 'faint'} /> : null}
                <View style={{ flex: 1, minWidth: 0 }}>
                  <BareText
                    size={theme.width === 'phone' ? 'prose' : 'control'}
                    tone={item.disabled ? 'faint' : danger ? 'foul' : 'ink'}
                  >
                    {item.label}
                  </BareText>
                  {(reason ?? detail) ? (
                    <BareText size="small" tone="faint">
                      {reason ?? detail}
                    </BareText>
                  ) : null}
                </View>
                {chosen ? <Icon name="check" size={14} /> : null}
              </>
            )}
          </BarePress>
        </View>
      ))}
    </View>
  );
}

/** What a button offers. */
export function Menu({ beside, side = 'end', width = 240, ...props }: MenuProps) {
  const { colors, radius, shadow, width: wide } = useTheme();
  const top = useOverlayInset();
  const insets = useInsets();
  const { open, onClose, label } = props;
  if (beside !== undefined && wide !== 'phone') {
    return (
      <Popover
        open={open}
        onClose={onClose}
        beside={beside}
        side={side}
        width={width}
        label={label}
        role="menu"
      >
        <Items {...props} />
      </Popover>
    );
  }
  return (
    <Overlay open={open} onClose={onClose} role="menu" label={label} scrim={colors.scrim} top={top} loose>
      <ThemeAgain>
        <View style={{ flex: 1, justifyContent: 'flex-end', pointerEvents: 'box-none', paddingTop: 48 }}>
          <View
            style={{
              pointerEvents: 'auto',
              maxHeight: '100%',
              width: '100%',
              maxWidth: 560,
              alignSelf: 'center',
              backgroundColor: colors.card,
              borderTopStartRadius: radius.dialog,
              borderTopEndRadius: radius.dialog,
              boxShadow: shadow.dialog,
              paddingTop: 12,
              paddingBottom: insets.bottom + 8,
            }}
          >
            <View style={{ paddingHorizontal: 12, paddingBottom: 4 }}>
              <Eyebrow>{label}</Eyebrow>
            </View>
            <ScrollView style={{ flexGrow: 0 }}>
              <Items {...props} />
              <View style={{ paddingHorizontal: 4, borderTopWidth: 1, borderColor: colors.line }}>
                <BarePress
                  label={props.closeLabel}
                  says
                  onPress={onClose}
                  style={() => ({ minHeight: 48, alignItems: 'center', justifyContent: 'center' })}
                >
                  {() => (
                    <BareText size="prose" weight={500} tone="dim">
                      {props.closeLabel}
                    </BareText>
                  )}
                </BarePress>
              </View>
            </ScrollView>
          </View>
        </View>
      </ThemeAgain>
    </Overlay>
  );
}
