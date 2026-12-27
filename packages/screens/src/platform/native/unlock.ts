import { authenticateAsync, getEnrolledLevelAsync, SecurityLevel } from 'expo-local-authentication';
import type { Unlocker } from '../types.ts';

export const unlocker: Unlocker = {
  needed: true,
  async unlock(reason) {
    if ((await getEnrolledLevelAsync()) === SecurityLevel.NONE) return 'none';
    const { success } = await authenticateAsync({ promptMessage: reason });
    return success ? 'yes' : 'no';
  },
};
