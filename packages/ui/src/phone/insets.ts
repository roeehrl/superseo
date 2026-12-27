import { useContext } from 'react';
import { type EdgeInsets, SafeAreaInsetsContext } from 'react-native-safe-area-context';

const none: EdgeInsets = { top: 0, right: 0, bottom: 0, left: 0 };

/** What the corners, the camera and the bar of a phone take from the screen. Nothing where there is none. */
export const useInsets = (): EdgeInsets => useContext(SafeAreaInsetsContext) ?? none;
