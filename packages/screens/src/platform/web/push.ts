import type { Push } from '../types.ts';
import { device } from './device.ts';

const possible = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

/** The key of the subscription, from the text form that the server holds it in. */
function keyBytes(text: string): Uint8Array<ArrayBuffer> {
  const plain = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
  return Uint8Array.from(plain, (letter) => letter.charCodeAt(0));
}

/** `public/sw.js` shows the notice and, when it is pressed, posts `{ type: 'open', url }` to the page. */
export const push: Push = {
  async permission() {
    if (!possible()) return 'impossible';
    if (Notification.permission === 'denied') return 'no';
    return Notification.permission === 'granted' ? 'yes' : 'not_asked';
  },

  async register({ webPushKey }) {
    if (!possible() || webPushKey === null) return null;
    if ((await Notification.requestPermission()) !== 'granted') return null;
    await navigator.serviceWorker.register('/sw.js');
    const worker = await navigator.serviceWorker.ready;
    const subscription = await worker.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(webPushKey),
    });
    const { endpoint, keys } = subscription.toJSON();
    if (endpoint === undefined || keys?.p256dh === undefined || keys.auth === undefined) return null;
    return {
      kind: 'web',
      name: device.name,
      push_address: endpoint,
      web_push_keys: { p256dh: keys.p256dh, auth: keys.auth },
    };
  },

  onOpened(opened) {
    if (!possible()) return () => {};
    const listen = ({ data }: MessageEvent<unknown>) => {
      if (typeof data !== 'object' || data === null) return;
      const { type, url } = data as { type?: unknown; url?: unknown };
      if (type === 'open' && typeof url === 'string') opened(url);
    };
    navigator.serviceWorker.addEventListener('message', listen);
    return () => navigator.serviceWorker.removeEventListener('message', listen);
  },

  async forget() {
    if (!possible()) return;
    const worker = await navigator.serviceWorker.getRegistration('/');
    const subscription = await worker?.pushManager.getSubscription();
    await subscription?.unsubscribe();
  },
};
