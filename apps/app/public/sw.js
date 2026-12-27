/**
 * The service worker of the main app: it shows a push and opens what a pressed notice names (chapter 05 section 6).
 * It answers no request and keeps no file, so a page is never older than the build that is served.
 *
 * What comes is what the worker of the platform sends: { title, body, url, tag, notification_id, event }.
 * The browser asks for this file by its name, so it is served as it is, and is no part of the build.
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

const messageOf = (data) => {
  try {
    const message = data?.json();
    return typeof message === 'object' && message !== null ? message : {};
  } catch {
    return {};
  }
};
const textOf = (value) => (typeof value === 'string' ? value : '');

self.addEventListener('push', (event) => {
  const { title, body, url, tag } = messageOf(event.data);
  // A browser takes the permission away from a site that is sent a push and shows nothing.
  const shown = self.registration.showNotification(textOf(title) || 'SuperSEO', {
    body: textOf(body),
    // The second notice about one thing takes the place of the first, and is told again.
    ...(textOf(tag) === '' ? {} : { tag, renotify: true }),
    data: { url: textOf(url) },
  });
  event.waitUntil(shown);
});

/** An address of ours, or the start of the app: a notice opens no other site. */
const inside = (url) => {
  const { origin } = self.location;
  if (typeof url !== 'string' || url === '') return `${origin}/`;
  try {
    const parsed = new URL(url, origin);
    return parsed.origin === origin ? parsed.href : `${origin}/`;
  } catch {
    return `${origin}/`;
  }
};

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = inside(event.notification.data?.url);
  const open = async () => {
    const pages = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const page = pages.find((one) => one.focused) ?? pages[0];
    if (page === undefined) return self.clients.openWindow(url);
    // The page goes there itself: a reload would lose what a person has typed.
    page.postMessage({ type: 'open', url });
    return page.focus().catch(() => self.clients.openWindow(url));
  };
  event.waitUntil(open());
});
