import { type ReactNode, type RefObject, useLayoutEffect, useState } from 'react';
import { type HostInstance, ScrollView, useWindowDimensions, View } from 'react-native';
import { Overlay } from '#platform/Overlay.tsx';
import type { Box } from '../anchor/registry.ts';
import { InColumn } from '../layout/across.tsx';
import { ThemeAgain, useDirection, useTheme } from '../theme/ThemeProvider.tsx';
import { useOverlayInset } from './inset.tsx';

export interface Size {
  readonly width: number;
  readonly height: number;
}

const margin = 8;

/**
 * Where a thing that floats beside its button stands: under it, over it where there is more room, and always
 * inside the window. Physical points, because a window has a left and a right.
 */
export function placeBeside(
  button: Box,
  size: Size,
  window: Size,
  { side, turned, top = 0 }: { side: 'start' | 'end'; turned: boolean; top?: number },
): { x: number; y: number; maxHeight: number } {
  const atStart = (side === 'start') !== turned;
  const wanted = atStart ? button.x : button.x + button.width - size.width;
  const x = Math.max(margin, Math.min(wanted, window.width - size.width - margin));
  const below = window.height - (button.y + button.height) - 4 - margin;
  const above = button.y - top - 4 - margin;
  const under = size.height <= below || below >= above;
  const maxHeight = Math.max(80, under ? below : above);
  const height = Math.min(size.height, maxHeight);
  return { x, y: under ? button.y + button.height + 4 : button.y - 4 - height, maxHeight };
}

export interface PopoverProps {
  open: boolean;
  onClose: () => void;
  /** The button that opened it: `<View ref={ref}><Button … /></View>`. */
  beside: RefObject<HostInstance | null>;
  label: string;
  /** With which of the button's sides it stands in line. */
  side?: 'start' | 'end';
  width?: number;
  role?: 'dialog' | 'menu';
  children: ReactNode;
  anchor?: string;
}

/** A small card beside the button that opened it. */
export function Popover({
  open,
  onClose,
  beside,
  label,
  side = 'start',
  width = 280,
  role = 'dialog',
  children,
  anchor,
}: PopoverProps) {
  const { colors, radius, shadow } = useTheme();
  const window = useWindowDimensions();
  const top = useOverlayInset();
  const turned = useDirection() === 'rtl';
  const [button, setButton] = useState<Box | null>(null);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    if (!open) return;
    beside.current?.measureInWindow((x, y, wide, high) => setButton({ x, y, width: wide, height: high }));
  }, [open, beside]);
  const wide = Math.min(width, window.width - 2 * margin);
  const place = placeBeside(
    button ?? { x: margin, y: top, width: 0, height: 0 },
    { width: wide, height },
    window,
    { side, turned, top },
  );
  return (
    <Overlay open={open} onClose={onClose} role={role} label={label} scrim="transparent" top={top} loose>
      <ThemeAgain>
        <View
          testID={anchor}
          onLayout={(event) => setHeight(event.nativeEvent.layout.height)}
          style={{
            position: 'absolute',
            // The layer begins under the bar of an agent, and the window at its own top.
            top: place.y - top,
            start: turned ? window.width - place.x - wide : place.x,
            width: wide,
            maxHeight: place.maxHeight,
            pointerEvents: 'auto',
            overflow: 'hidden',
            backgroundColor: colors.card,
            borderWidth: 1,
            borderColor: colors.line2,
            borderRadius: radius.control,
            boxShadow: shadow.float,
            // Until it is known where the button is, nothing jumps.
            opacity: button === null || height === 0 ? 0 : 1,
          }}
        >
          <ScrollView style={{ flexGrow: 0 }} keyboardShouldPersistTaps="handled">
            <InColumn>{children}</InColumn>
          </ScrollView>
        </View>
      </ThemeAgain>
    </Overlay>
  );
}
