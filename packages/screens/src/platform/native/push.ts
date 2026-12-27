import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import type { Push } from '../types.ts';
import { device } from './device.ts';

/** A notice that comes while the app is open is shown too: the person may be on another screen. */
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

const linkOf = (response: Notifications.NotificationResponse): string | null => {
  const url: unknown = response.notification.request.content.data?.url;
  return typeof url === 'string' ? url : null;
};

export const push: Push = {
  async permission() {
    const { granted, canAskAgain } = await Notifications.getPermissionsAsync();
    if (granted) return 'yes';
    return canAskAgain ? 'not_asked' : 'no';
  },

  async register(_config, words) {
    // Android asks the person only once a channel is there. The worker names these two in every push.
    if (Platform.OS === 'android') {
      for (const channel of ['stop', 'needs_you'] as const) {
        await Notifications.setNotificationChannelAsync(channel, {
          name: words[channel],
          importance:
            channel === 'stop'
              ? Notifications.AndroidImportance.MAX
              : Notifications.AndroidImportance.DEFAULT,
        });
      }
    }
    const { granted } = await Notifications.requestPermissionsAsync();
    if (!granted) return null;
    const projectId: unknown = Constants.expoConfig?.extra?.eas?.projectId;
    // Expo gives no address without it. scripts/dev-web.sh exports no phone build that has none.
    if (typeof projectId !== 'string') throw new Error('This build names no project of Expo');
    const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
    return { kind: Platform.OS === 'ios' ? 'ios' : 'android', name: device.name, push_address: data };
  },

  onOpened(opened) {
    const last = Notifications.getLastNotificationResponse();
    const first = last === null ? null : linkOf(last);
    if (first !== null) {
      Notifications.clearLastNotificationResponse();
      opened(first);
    }
    const listening = Notifications.addNotificationResponseReceivedListener((response) => {
      const link = linkOf(response);
      Notifications.clearLastNotificationResponse();
      if (link !== null) opened(link);
    });
    return () => listening.remove();
  },

  forget: () => Notifications.unregisterForNotificationsAsync(),
};
