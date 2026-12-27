import { openURL } from 'expo-linking';
import type { Outside } from '../types.ts';

export const outside: Outside = {
  async open(address) {
    await openURL(address);
  },
  async go(address) {
    await openURL(address);
  },
  // The system does not ask an app before it ends it.
  beforeLeaving: () => () => {},
  setTitle: () => {},
  // The header of a phone is read out by the system when a page opens.
  focusTitle: () => {},
  reload: () => {},
};
