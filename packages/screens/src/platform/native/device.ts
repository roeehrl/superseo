import { deviceName, modelName } from 'expo-device';
import { getCalendars, getLocales } from 'expo-localization';
import type { Device } from '../types.ts';

export const device: Device = {
  get name() {
    return (deviceName ?? modelName ?? 'Phone').slice(0, 80);
  },
  get locales() {
    return getLocales().map(({ languageTag }) => languageTag);
  },
  get timeZone() {
    return getCalendars()[0]?.timeZone ?? 'UTC';
  },
};
