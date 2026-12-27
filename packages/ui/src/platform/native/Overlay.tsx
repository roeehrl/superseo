import { type RefObject, useEffect } from 'react';
import {
  type HostInstance,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import type { OverlayProps } from '../web/Overlay.tsx';

let open = 0;
export const overlaysOpen = (): number => open;

/** The system's layer holds everything by itself. An agent's bar is over the web app alone (18b section 4.6). */
export function useStaysFree(_box: RefObject<HostInstance | null>): void {}

/** The system's own layer over the app. It holds what reads the screen aloud, and Back closes it. */
export function Overlay({ open: shown, onClose, role, label, scrim, loose, children }: OverlayProps) {
  useEffect(() => {
    if (!shown) return;
    open += 1;
    return () => {
      open -= 1;
    };
  }, [shown]);
  return (
    <Modal visible={shown} transparent statusBarTranslucent animationType="none" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        {...(Platform.OS === 'ios' ? { behavior: 'padding' as const } : {})}
      >
        <Pressable
          aria-hidden
          accessible={false}
          onPress={loose ? onClose : undefined}
          style={[StyleSheet.absoluteFill, { backgroundColor: scrim }]}
        />
        <View
          role={role === 'menu' ? 'dialog' : role}
          aria-label={label}
          aria-modal
          onAccessibilityEscape={onClose}
          style={[StyleSheet.absoluteFill, { pointerEvents: 'box-none' }]}
        >
          {children}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
