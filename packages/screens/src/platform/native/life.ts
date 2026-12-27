import { AppState } from 'react-native';
import type { Life } from '../types.ts';

export const life: Life = {
  isOnline: () => null,
  onBack(back) {
    const listening = AppState.addEventListener('change', (state) => {
      if (state === 'active') back();
    });
    return () => listening.remove();
  },
  onChange: () => () => {},
  isSeen: () => AppState.currentState === 'active',
};
