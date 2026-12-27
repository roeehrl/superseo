import Constants from 'expo-constants';
import { type RunConfig, readOrigin } from '../types.ts';

export async function readConfig(): Promise<RunConfig> {
  const extra: { api_origin?: unknown } = Constants.expoConfig?.extra ?? {};
  return { apiOrigin: readOrigin(extra.api_origin), webPushKey: null, cancelUrl: null };
}
