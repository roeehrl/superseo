import type { Push } from '../types.ts';
import { device } from './device.ts';

const possible = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
/** A worker that was installed and is not at work by now will not be: `ready` alone would wait for ever. */
const isInstalled = (worker: ServiceWorkerRegistration) =>
  new Promise<void>((resolve, reject) => {
    const coming = worker.installing ?? worker.waiting;
    if (worker.active !== null || coming === null) return resolve();
    coming.addEventListener('statechange', () => {
      if (coming.state === 'activated') resolve();
      if (coming.state === 'redundant') reject(new Error('The service worker was not installed'));
    });
  });

/** The key of the subscription, from the text form that the server holds it in. */
function keyBytes(text: string): Uint8Array<ArrayBuffer> {
  const plain = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
  return Uint8Array.from(plain, (letter) => letter.charCodeAt(0));
}

/** `apps/app/public/sw.js` shows the notice and, when it is pressed, posts `{ type: 'open', url }` to the page. */
export const push: Push = {
  async permission({ webPushKey }) {
    if (!possible() || webPushKey === null) return 'impossible';
    if (Notification.permission === 'denied') return 'no';
    return Notification.permission === 'granted' ? 'yes' : 'not_asked';
  },

  async register({ webPushKey }) {
    if (!possible() || webPushKey === null) return null;
    if ((await Notification.requestPermission()) !== 'granted') return null;
    // An answer that is not a script is thrown here: a build without the worker cannot take a push.
    const worker = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    await isInstalled(worker);
    const subscription = await worker.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(webPushKey),
    });
    const { endpoint, keys } = subscription.toJSON();
    if (endpoint === undefined || keys?.p256dh === undefined || keys.auth === undefined) {
      throw new Error('The browser gave a subscription without an address');
    }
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
