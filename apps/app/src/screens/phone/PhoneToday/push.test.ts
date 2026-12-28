/** Which screen a notice opens when it is pressed on a phone, by the table of chapter 18b section 6.0. */
import { expect, it, vi } from 'vitest';

const listeners = vi.hoisted(() => new Set<(response: unknown) => void>());

vi.mock('expo-notifications', () => ({
  setNotificationHandler: () => undefined,
  getLastNotificationResponse: () => null,
  clearLastNotificationResponse: () => undefined,
  addNotificationResponseReceivedListener: (listen: (response: unknown) => void) => {
    listeners.add(listen);
    return { remove: () => listeners.delete(listen) };
  },
}));
vi.mock('expo-constants', () => ({ default: {} }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('../../../../../../packages/screens/src/platform/native/device.ts', () => ({
  device: { name: 'A phone' },
}));

const { push } = await import('../../../../../../packages/screens/src/platform/native/push.ts');

const notice = '7c1b2a52-6a51-4a8e-9f0e-7cbb1f6f4b11';
const app = 'https://app.superseo.test';

it.each([
  ['a mailbox', `/mailboxes?mailbox=${notice}`, `/notifications?notice=${notice}`],
  ['a connection', `/connections?connection=${notice}`, `/notifications?notice=${notice}`],
  ['a sign-in', `/accounts?account=${notice}`, `/notifications?notice=${notice}`],
  ['the pause of all outbound work', '/agents/control', `/notifications?notice=${notice}`],
  ['a standing approval', `/standing/${notice}`, `/standing/${notice}`],
  ['a request', `/approvals/${notice}`, `/approvals/${notice}`],
  ['a hand-off', `/sessions/${notice}`, `/sessions/${notice}`],
])('opens %s where a phone can show it', (_what, sent, opens) => {
  const opened = vi.fn();
  const end = push.onOpened(opened);
  for (const listen of listeners)
    listen({
      notification: { request: { content: { data: { url: `${app}${sent}`, notification_id: notice } } } },
    });
  end();
  expect(opened.mock.calls).toEqual([[`${app}${opens}`]]);
});

it('leaves a link as it is where it names no one notice', () => {
  const opened = vi.fn();
  const end = push.onOpened(opened);
  for (const listen of listeners)
    listen({
      notification: { request: { content: { data: { url: `${app}/connections`, notification_id: null } } } },
    });
  end();
  expect(opened.mock.calls).toEqual([[`${app}/connections`]]);
});
