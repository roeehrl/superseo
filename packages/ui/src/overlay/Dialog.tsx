import { type ReactNode, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Overlay } from '#platform/Overlay.tsx';
import { IconButton } from '../button/Button.tsx';
import { InColumn, InRow } from '../layout/across.tsx';
import { useInsets } from '../phone/insets.ts';
import { Eyebrow, Heading, Text } from '../text/Text.tsx';
import { ThemeAgain, useTheme } from '../theme/ThemeProvider.tsx';
import { web } from '../web.ts';
import { useOverlayInset } from './inset.tsx';

interface Shared {
  open: boolean;
  /** Escape, the cross, a press beside it, or the Back of a phone. */
  onClose: () => void;
  title: string;
  /** The word on the cross. */
  closeLabel: string;
  eyebrow?: string | undefined;
  /** Under the title: what this is about. */
  lead?: string | undefined;
  children?: ReactNode;
  /** The buttons. The one that acts says what it does. */
  footer?: ReactNode;
  anchor?: string;
}

export interface ModalProps extends Shared {
  size?: 'small' | 'medium' | 'large';
  /** It asks something that must be answered: a press beside it does not close it. */
  strict?: boolean;
}

export interface DrawerProps extends Shared {
  width?: 'medium' | 'wide';
}

const widths = { small: 440, medium: 640, large: 880 } as const;

/**
 * Focus begins at the title and not at a button, so Enter confirms nothing by accident, and a person has
 * to go to the button.
 */
function Inside({ title, onClose, closeLabel, eyebrow, lead, children, footer }: Shared) {
  const { colors } = useTheme();
  return (
    <>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'flex-start',
          gap: 12,
          paddingVertical: 12,
          paddingStart: 20,
          paddingEnd: 12,
          borderBottomWidth: 1,
          borderColor: colors.line,
        }}
      >
        <View
          {...web({ dataSet: { first: '', quiet: '' } })}
          tabIndex={-1}
          style={{ flex: 1, minWidth: 0, gap: 2, paddingVertical: 2 }}
        >
          {eyebrow ? <Eyebrow>{eyebrow}</Eyebrow> : null}
          <Heading level={2}>{title}</Heading>
          {lead ? <Text tone="dim">{lead}</Text> : null}
        </View>
        <IconButton icon="x" kind="ghost" label={closeLabel} onPress={onClose} />
      </View>
      {children === undefined ? null : <Scrolled>{children}</Scrolled>}
      {footer === undefined ? null : (
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'flex-end',
            gap: 8,
            paddingVertical: 12,
            paddingHorizontal: 20,
            borderTopWidth: 1,
            borderColor: colors.line,
            backgroundColor: colors.chart,
          }}
        >
          <InRow>{footer}</InRow>
        </View>
      )}
    </>
  );
}

/** What is longer than its place is reached with the keyboard too, and is no stop of its own where it all fits. */
function Scrolled({ children }: { children: ReactNode }) {
  const [place, setPlace] = useState(0);
  const [content, setContent] = useState(0);
  return (
    <ScrollView
      style={{ flexGrow: 0, flexShrink: 1 }}
      contentContainerStyle={{ padding: 20, gap: 16 }}
      keyboardShouldPersistTaps="handled"
      onLayout={(event) => setPlace(event.nativeEvent.layout.height)}
      onContentSizeChange={(_, height) => setContent(height)}
      {...(content > place + 1 ? { tabIndex: 0 as const } : {})}
    >
      <InColumn>{children}</InColumn>
    </ScrollView>
  );
}

/** A dialog. On a phone it stands at the bottom of the screen, where a thumb is. */
export function Modal({ size = 'medium', strict = false, ...props }: ModalProps) {
  const { colors, radius, shadow, space, width } = useTheme();
  const top = useOverlayInset();
  const insets = useInsets();
  const phone = width === 'phone';
  return (
    <Overlay
      open={props.open}
      onClose={props.onClose}
      role={strict ? 'alertdialog' : 'dialog'}
      label={props.title}
      scrim={colors.scrim}
      top={top}
      loose={!strict}
    >
      <ThemeAgain>
        <View
          style={{
            flex: 1,
            pointerEvents: 'box-none',
            alignItems: 'center',
            justifyContent: phone ? 'flex-end' : 'flex-start',
            paddingTop: phone ? space[48] : 2 * space[48],
            paddingHorizontal: phone ? 0 : 24,
            paddingBottom: phone ? 0 : 24,
          }}
        >
          <View
            testID={props.anchor}
            style={{
              width: '100%',
              maxWidth: phone ? '100%' : widths[size],
              maxHeight: '100%',
              overflow: 'hidden',
              pointerEvents: 'auto',
              backgroundColor: colors.card,
              borderWidth: 1,
              borderColor: colors.line2,
              borderRadius: radius.dialog,
              boxShadow: shadow.dialog,
              ...(phone
                ? {
                    borderBottomStartRadius: 0,
                    borderBottomEndRadius: 0,
                    borderBottomWidth: 0,
                    paddingBottom: insets.bottom,
                  }
                : {}),
            }}
          >
            <Inside {...props} />
          </View>
        </View>
      </ThemeAgain>
    </Overlay>
  );
}

/** Beside the page, as high as the window: a record next to its list. On a phone it is the whole screen. */
export function Drawer({ width = 'medium', ...props }: DrawerProps) {
  const theme = useTheme();
  const { colors, shadow } = theme;
  const top = useOverlayInset();
  const insets = useInsets();
  const phone = theme.width === 'phone';
  return (
    <Overlay
      open={props.open}
      onClose={props.onClose}
      role="dialog"
      label={props.title}
      scrim={colors.scrim}
      top={top}
      loose
    >
      <ThemeAgain>
        <View
          style={{ flex: 1, pointerEvents: 'box-none', flexDirection: 'row', justifyContent: 'flex-end' }}
        >
          <View
            testID={props.anchor}
            style={{
              width: '100%',
              maxWidth: phone ? '100%' : width === 'wide' ? 720 : 480,
              height: '100%',
              pointerEvents: 'auto',
              backgroundColor: colors.card,
              borderStartWidth: phone ? 0 : 1,
              borderColor: colors.line2,
              boxShadow: shadow.dialog,
              paddingTop: insets.top,
              paddingBottom: insets.bottom,
            }}
          >
            <Inside {...props} />
          </View>
        </View>
      </ThemeAgain>
    </Overlay>
  );
}
